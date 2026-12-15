#!/usr/bin/env bash
# Regression test for the Codex fm-hooks plugin enrollment done by
# run_after_seed-harness-trust.sh.tmpl. Exercised fully in an isolated
# throwaway HOME with the real codex CLI; the live HOME is never touched.
set -euo pipefail
export MISE_YES=1

repo=$(git rev-parse --show-toplevel)

fail=0
tmp_root=""
cleanup() {
  if [ -n "$tmp_root" ]; then
    rm -rf -- "$tmp_root"
  fi
}
trap cleanup EXIT
tmp_root=$(mktemp -d "${TMPDIR:-/tmp}/codex-fm-hooks-enrollment.XXXXXXXXXX")

echo "== codex fm-hooks enrollment (isolated HOME)"
if ! command -v codex >/dev/null 2>&1; then
  echo "SKIP: codex not on PATH; enrollment behavior not exercisable on this host"
  exit 0
fi
for tool in chezmoi jq; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "FAIL: required tool missing: $tool" >&2
    exit 1
  fi
done

identity_file="$tmp_root/identity"
chezmoi age-keygen --output "$identity_file" >/dev/null
identity=$(grep -o 'AGE-SECRET-KEY-[A-Z0-9]*' "$identity_file" | head -n 1 || true)
recipient=$(chezmoi age-keygen --convert "$identity_file" | head -n 1 || true)
if [ -z "$identity" ] || [ -z "$recipient" ]; then
  echo "FAIL: could not generate throwaway age fixture keys" >&2
  exit 1
fi
cat >"$tmp_root/chezmoi.toml" <<CONFIG
encryption = "age"
[age]
    identity = "$identity"
    recipient = "$recipient"
CONFIG

cd "$repo"

# Fresh-machine state under isolation: template-owned fm-worker profile, the
# locally-owned (unmanaged) base config.toml, .agents marketplace plugin,
# and the rendered seed script. No seed script has run.
build_fixture() {
  local home="$1"
  mkdir -p "$home/.codex" "$home/.agents/plugins"
  cp -r dot_agents/plugins/* "$home/.agents/plugins/"
  HOME="$home" chezmoi \
    --source "$repo" \
    --destination "$home" \
    --config "$tmp_root/chezmoi.toml" \
    --persistent-state "$tmp_root/state.boltdb" \
    --no-tty \
    execute-template --file private_dot_codex/fm-worker.config.toml.tmpl >"$home/.codex/fm-worker.config.toml"
  # Base config.toml is intentionally unmanaged by chezmoi; simulate the
  # locally-owned file the seed script appends trust entries to.
  printf '# Locally owned codex base config (not chezmoi-managed)\n' >"$home/.codex/config.toml"
  chmod 700 "$home/.codex" "$home/.agents/plugins"
  chmod 600 "$home/.codex/fm-worker.config.toml" "$home/.codex/config.toml"
}

render_seed() {
  HOME="$1" chezmoi \
    --source "$repo" \
    --destination "$1" \
    --config "$tmp_root/chezmoi.toml" \
    --persistent-state "$tmp_root/state.boltdb" \
    --no-tty \
    execute-template --file run_after_seed-harness-trust.sh.tmpl
}

# Consumer runs force codex to materialize the runtime plugin cache lazily.
run_consumer() {
  local n
  for n in 1 2 3 4 5; do
    env HOME="$1" codex sandbox -- true >/dev/null 2>&1 || true
    if compgen -G "$1/.codex/plugins/cache/personal/fm-hooks/*/hooks.json" >/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

cache_has_artifacts() {
  local cache_dir="$1/.codex/plugins/cache/personal/fm-hooks"
  compgen -G "$cache_dir/*/plugin.json" >/dev/null && compgen -G "$cache_dir/*/hooks.json" >/dev/null
}

expect_header_once() {
  local n
  n=$(grep -cF -- "$2" "$1/.codex/config.toml" 2>/dev/null || true)
  if [ "$n" -ne 1 ]; then
    echo "FAIL: expected exactly one occurrence of '$2' in config.toml, got $n"
    fail=1
  fi
}

expect_trust_entry() {
  if ! grep -qF "[projects.\"$2\"]" "$1/.codex/config.toml"; then
    echo "FAIL: projects trust entry missing in config.toml: $2"
    fail=1
  fi
}

verify_state() {
  local home="$1"
  if ! cache_has_artifacts "$home"; then
    echo "FAIL: plugin cache missing plugin.json/hooks.json in isolated HOME: $home"
    fail=1
  elif [ ! -f "$(ls "$home"/.codex/plugins/cache/personal/fm-hooks/*/hooks.json 2>/dev/null)" ]; then
    echo "FAIL: plugin cache missing hooks.json in isolated HOME: $home"
    fail=1
  elif ! cmp -s dot_agents/plugins/fm-hooks/hooks.json \
      "$(ls "$home"/.codex/plugins/cache/personal/fm-hooks/*/hooks.json)"; then
    echo "FAIL: cached hooks.json does not match the shipped fm-* hooks"
    fail=1
  fi
  expect_header_once "$home" '[marketplaces.personal]'
  expect_header_once "$home" '[plugins."fm-hooks@personal"]'
  expect_trust_entry "$home" "$home/firstmate"
  expect_trust_entry "$home" "$home/.local/share/chezmoi"
}

# Negative control: config declaration plus the same consumer runs never
# populate the runtime cache on their own; enrollment is load-bearing.
neg_home="$tmp_root/negative"
build_fixture "$neg_home"
if single=$(ls "$neg_home"/.codex/plugins/cache/personal/fm-hooks/*/"plugin.json" 2>/dev/null); then
  echo "FAIL: config-only fixture already carries cache artifacts ($single)"
  fail=1
fi
if run_consumer "$neg_home" && cache_has_artifacts "$neg_home"; then
  echo "FAIL: consumer runs alone populated the plugin cache; enrollment block is not load-bearing"
  fail=1
else
  echo "negative control: no cache without the enrollment"
fi

# Positive: the seed script enrolls the plugin with the real CLI.
home="$tmp_root/home"
build_fixture "$home"
render_seed "$home" >"$tmp_root/seed.sh"
chmod 700 "$tmp_root/seed.sh"

run_seed() {
  # The seed script assigns HOME without exporting it; child processes ride
  # the ambient HOME, so feed the script the throwaway home explicitly.
  env HOME="$home" "$tmp_root/seed.sh" >/dev/null
}

# First apply populates a cold runtime cache.
run_seed
if ! run_consumer "$home"; then
  echo "FAIL: consumer runs never materialized the enrolled plugin cache"
  fail=1
fi
verify_state "$home"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrolled into runtime cache on first apply"

# Second apply is idempotent: no duplicate config blocks, cache still intact.
run_seed
verify_state "$home"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrollment idempotent across repeat applies"
