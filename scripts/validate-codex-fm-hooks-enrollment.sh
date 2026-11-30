#!/usr/bin/env bash
# Regression test for the Codex fm-hooks plugin enrollment done by
# run_after_seed-harness-trust.sh.tmpl. Exercised fully in an isolated
# throwaway HOME with the real codex CLI; the live HOME is never touched.
set -euo pipefail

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
home="$tmp_root/home"
state="$tmp_root/state.boltdb"
mkdir -p "$home/.codex"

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

config="$tmp_root/chezmoi.toml"
identity_file="$tmp_root/identity"
chezmoi age-keygen --output "$identity_file" >/dev/null
identity=$(grep -o 'AGE-SECRET-KEY-[A-Z0-9]*' "$identity_file" | head -n 1)
recipient=$(chezmoi age-keygen --convert "$identity_file" | head -n 1)
if [ -z "$identity" ] || [ -z "$recipient" ]; then
  echo "FAIL: could not generate throwaway age fixture keys" >&2
  exit 1
fi
cat >"$config" <<CONFIG
encryption = "age"
[age]
    identity = "$identity"
    recipient = "$recipient"
CONFIG

cd "$repo"

render() {
  HOME="$home" chezmoi \
    --source "$repo" \
    --destination "$home" \
    --config "$config" \
    --persistent-state "$state" \
    --no-tty \
    execute-template --file "$1"
}

# Fixture: the fresh-machine state this enrollment must populate on first
# apply — the template-owned config.toml and the .agents marketplace plugin.
mkdir -p "$home/.agents/plugins"
cp -r dot_agents/plugins/* "$home/.agents/plugins/"
render private_dot_codex/config.toml.tmpl >"$home/.codex/config.toml"
chmod 700 "$home/.codex" "$home/.agents/plugins"
chmod 600 "$home/.codex/config.toml"

render run_after_seed-harness-trust.sh.tmpl >"$tmp_root/seed.sh"
chmod 700 "$tmp_root/seed.sh"

codex_config="$home/.codex/config.toml"
cache_dir="$home/.codex/plugins/cache/personal/fm-hooks"

expect_header_once() {
  n=$(grep -cF -- "$1" "$codex_config" 2>/dev/null || true)
  if [ "$n" -ne 1 ]; then
    echo "FAIL: expected exactly one occurrence of '$1' in config.toml, got $n"
    fail=1
  fi
}

expect_trust_entry() {
  if ! grep -qF "[projects.\"$1\"]" "$codex_config"; then
    echo "FAIL: projects trust entry missing in config.toml: $1"
    fail=1
  fi
}

await_cache_artifacts() {
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    compgen -G "$cache_dir/*/hooks.json" >/dev/null && return 0
    sleep 0.5
  done
  return 1
}

verify_state() {
  if ! await_cache_artifacts; then
    echo "FAIL: plugin cache missing hooks.json in isolated HOME: $home"
    fail=1
  fi
  plugin_json=$(ls "$cache_dir"/*/plugin.json)
  if [ ! -f "$plugin_json" ]; then
    echo "FAIL: plugin cache missing plugin.json in isolated HOME: $home"
    fail=1
  fi
  cached_hooks=$(ls "$cache_dir"/*/hooks.json)
  if cmp -s dot_agents/plugins/fm-hooks/hooks.json "$cached_hooks"; then
    true # fm-* hooks arrive in the runtime cache unchanged
  else
    echo "FAIL: cached hooks.json does not match the shipped fm-* hooks"
    fail=1
  fi
  expect_header_once '[marketplaces.personal]'
  expect_header_once '[plugins."fm-hooks@personal"]'
  expect_trust_entry "$home/firstmate"
  expect_trust_entry "$home/.local/share/chezmoi"
}

run_seed() {
  # The seed script assigns HOME without exporting it; child processes ride
  # the ambient HOME, so feed the script the throwaway home explicitly.
  env HOME="$home" "$tmp_root/seed.sh" >/dev/null
}

# First apply populates a cold runtime cache. Codex copies the plugin files
# into the cache lazily on later consumer runs, so run sandbox commands
# (auth-free) until the artifacts materialize or the bounded retries lapse.
run_seed
for _ in 1 2 3 4 5; do
  env HOME="$home" codex sandbox -- true >/dev/null || true
  compgen -G "$cache_dir/*/hooks.json" >/dev/null && break
  sleep 1
done
verify_state
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrolled into runtime cache on first apply"

# Second apply is idempotent: no duplicate config blocks, cache still intact.
run_seed
verify_state
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrollment idempotent across repeat applies"
