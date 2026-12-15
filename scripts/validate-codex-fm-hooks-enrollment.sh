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
if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'import tomllib' >/dev/null 2>&1; then
  echo "SKIP: python3 with tomllib not available; TOML config verification not exercisable on this host"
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

# Fresh-machine state under isolation: template-owned fm-worker profile,
# .agents marketplace plugin, and no pre-existing unmanaged config.toml.
# No seed script has run.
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
  chmod 700 "$home/.codex" "$home/.agents/plugins"
  chmod 600 "$home/.codex/fm-worker.config.toml"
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

verify_config() {
  local home="$1"
  local expected_hooks="$2"
  local check_fresh_boundary="${3:-0}"
  local expected_other_flag="${4:-}"
  if ! python3 - "$home" "$expected_hooks" "$check_fresh_boundary" "$expected_other_flag" <<'PYEOF'
import os, sys, tomllib

home, expected_hooks_raw, check_fresh_raw, expected_other = sys.argv[1:5]
cfg_path = os.path.join(home, ".codex", "config.toml")
if not os.path.isfile(cfg_path):
    print(f"FAIL: missing seeded config.toml: {cfg_path}")
    sys.exit(1)

mode = os.stat(cfg_path).st_mode & 0o777
if mode != 0o600:
    print(f"FAIL: expected config.toml mode 0600, got {oct(mode)}")
    sys.exit(1)

with open(cfg_path, "rb") as f:
    data = tomllib.load(f)

expected_hooks = expected_hooks_raw == "true"
features = data.get("features")
if not isinstance(features, dict) or features.get("hooks") is not expected_hooks:
    print(f"FAIL: expected features.hooks={expected_hooks}, got {features!r}")
    sys.exit(1)

if expected_other and features.get(expected_other) is not True:
    print(f"FAIL: expected existing features.{expected_other}=True to be preserved, got {features!r}")
    sys.exit(1)

marketplace = (data.get("marketplaces") or {}).get("personal")
if not isinstance(marketplace, dict) or marketplace.get("source_type") != "local" or marketplace.get("source") != home:
    print(f"FAIL: unexpected marketplaces.personal: {marketplace!r}")
    sys.exit(1)

plugin = (data.get("plugins") or {}).get("fm-hooks@personal")
if not isinstance(plugin, dict) or plugin.get("enabled") is not True:
    print(f"FAIL: expected plugins.'fm-hooks@personal'.enabled=True, got {plugin!r}")
    sys.exit(1)

projects = data.get("projects") or {}
for rel in ("firstmate", ".local/share/chezmoi"):
    p = os.path.join(home, rel)
    entry = projects.get(p)
    if not isinstance(entry, dict) or entry.get("trust_level") != "trusted":
        print(f"FAIL: projects trust entry missing or invalid for {p}: {entry!r}")
        sys.exit(1)

if check_fresh_raw == "1":
    for forbidden in ("model", "shell_environment_policy"):
        if forbidden in data:
            print(f"FAIL: fresh base config.toml must not seed {forbidden!r}")
            sys.exit(1)
PYEOF
  then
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
  verify_config "$home" "true" "1"
}

run_seed_for() {
  local target_home="$1"
  local script="$tmp_root/seed-${target_home##*/}.sh"
  render_seed "$target_home" >"$script"
  chmod 700 "$script"
  # The seed script assigns HOME without exporting it; child processes ride
  # the ambient HOME, so feed the script the throwaway home explicitly.
  env HOME="$target_home" "$script" >/dev/null
}

# Negative control: config declaration plus the same consumer runs never
# populate the runtime cache on their own; enrollment is load-bearing.
neg_home="$tmp_root/negative"
build_fixture "$neg_home"
cat >"$neg_home/.codex/config.toml" <<EOF
[features]
hooks = true

[marketplaces.personal]
source_type = "local"
source = "$neg_home"

[plugins."fm-hooks@personal"]
enabled = true
EOF
chmod 600 "$neg_home/.codex/config.toml"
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

# Positive (fresh machine): no pre-existing config.toml; the seed script
# creates it (mode 0600), seeds features.hooks = true + fm-hooks enabled +
# trust entries, and enrolls the plugin with the real CLI.
home="$tmp_root/home"
build_fixture "$home"
if [ -e "$home/.codex/config.toml" ]; then
  echo "FAIL: fresh-machine fixture must start without config.toml"
  fail=1
fi

# First apply creates config.toml and populates a cold runtime cache.
run_seed_for "$home"
if ! run_consumer "$home"; then
  echo "FAIL: consumer runs never materialized the enrolled plugin cache"
  fail=1
fi
verify_state "$home"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrolled into runtime cache on first apply (fresh machine)"

# Second apply is idempotent: valid TOML with no duplicate blocks, cache intact.
run_seed_for "$home"
verify_state "$home"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex fm-hooks enrollment idempotent across repeat applies"

# Non-clobbering: existing features.hooks = false must not be overwritten.
optout_home="$tmp_root/optout"
build_fixture "$optout_home"
cat >"$optout_home/.codex/config.toml" <<'EOF'
[features]
hooks = false
other_flag = true
EOF
chmod 600 "$optout_home/.codex/config.toml"
run_seed_for "$optout_home"
verify_config "$optout_home" "false" "0" "other_flag"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex features.hooks = false preserved (non-clobbering)"

# Non-clobbering: existing [features] table without hooks gets hooks = true
# merged without duplicating [features] or losing sibling keys.
merge_home="$tmp_root/merge"
build_fixture "$merge_home"
cat >"$merge_home/.codex/config.toml" <<'EOF'
[features]
other_flag = true
EOF
chmod 600 "$merge_home/.codex/config.toml"
run_seed_for "$merge_home"
verify_config "$merge_home" "true" "0" "other_flag"
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex features.hooks merged into existing [features] table"

# Fail-soft: an unparseable config.toml must warn and skip features.hooks
# without aborting the seed script or blocking Kimi trust seeding below it.
malformed_home="$tmp_root/malformed"
build_fixture "$malformed_home"
printf '[features\n' >"$malformed_home/.codex/config.toml"
chmod 600 "$malformed_home/.codex/config.toml"
if ! run_seed_for "$malformed_home" 2>"$tmp_root/malformed.err"; then
  echo "FAIL: malformed config.toml aborted seed script"
  fail=1
elif ! grep -q 'WARNING:' "$tmp_root/malformed.err"; then
  echo "FAIL: malformed config.toml did not emit a warning"
  fail=1
elif ! compgen -G "$malformed_home/.kimi-code/workspace-trust/wd_*" >/dev/null; then
  echo "FAIL: malformed config.toml prevented Kimi trust seeding from running"
  fail=1
fi
[ "$fail" -eq 0 ] || exit "$fail"
echo "codex features.hooks fails soft on malformed config.toml"
