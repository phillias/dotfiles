#!/bin/sh
# fm-supervisor-pane-ensure.sh - own the herdr pane firstmate's away daemon
# types into on an opencode home (design record: phillias/dotfiles#742).
#
# On an opencode home a systemd opencode-serve.service runs agent work over
# HTTP and the only live TUI is one `opencode attach` pane. Away supervision
# (fm-afk-launch.sh -> fm-supervise-daemon.sh) injects escalations by typing
# into that pane, so it needs a recorded target, not an ad-hoc discovery.
#
# One attach per node, four roles, no double ownership:
#   herdr server  owns the pane lifecycle; panes survive client detach.
#   ensure        creator-and-recorder (this script): when the recorded pane no
#                 longer runs `opencode attach <serve-url>`, adopt one from the
#                 labeled supervisor workspace or create it, then record
#                 FM_SUPERVISOR_TARGET=<session>:<pane> and
#                 FM_SUPERVISOR_BACKEND=herdr. It never kills a live attach.
#   oc (view)     viewer: ensure, then `herdr session attach` focused on the
#                 recorded pane - never a second `opencode attach`.
#   away daemon   consumer only: reads the record and types into the pane.
#
# Usage:
#   fm-supervisor-pane-ensure.sh [ensure]   idempotent ensure + record; run at
#                                           boot and every 5 minutes by
#                                           fm-supervisor-pane.timer
#   fm-supervisor-pane-ensure.sh view       ensure, then attach to (or, inside
#                                           the same herdr session, focus) the
#                                           pane; exits 3 before attaching when
#                                           the node has no usable serve or
#                                           herdr, so `oc` falls back
#   fm-supervisor-pane-ensure.sh attach-exec <url>
#                                           pane entrypoint: exec opencode
#                                           attach with the serve basic auth
#
# ensure skips with exit 0 - no pane, no record - when the node has no active
# opencode-serve.service user unit, herdr or jq is missing, or the herdr
# session is not running. ensure never starts a herdr server; view starts one
# from the captain's shell, as a bare `herdr` launch would.
#
# The record is plain `export KEY=value` lines so any shell can source it;
# ~/.zshenv does. It is rewritten only when a value changes.
#
# Env:
#   FM_SUPERVISOR_HERDR_SESSION  herdr session hosting the pane (default: default)
#   FM_SUPERVISOR_ENV_FILE       record path (default:
#                                ${XDG_STATE_HOME:-$HOME/.local/state}/fm-supervisor/target.env)
set -u

prog=fm-supervisor-pane
session=${FM_SUPERVISOR_HERDR_SESSION:-default}
env_file=${FM_SUPERVISOR_ENV_FILE:-${XDG_STATE_HOME:-$HOME/.local/state}/fm-supervisor/target.env}
serve_unit=opencode-serve.service
serve_auth_file=$HOME/.config/opencode/opencode-serve.env
label=fm-supervisor
# Exit status of `view` when the node cannot host a supervisor pane; oc falls
# back to its direct attach on exactly this status.
view_fallback=3

log() { printf '%s: %s\n' "$prog" "$*" >&2; }

# h: every herdr API call is scoped to the supervisor session explicitly.
h() { herdr "$@" --session "$session"; }

sh_quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

self_path() {
  ( cd "$(dirname "$0")" && printf '%s/%s' "$(pwd -P)" "$(basename "$0")" )
}

# serve_exec_args: the serve unit's ExecStart argv. Prefer systemd's view
# (includes drop-ins) and require the unit to be loaded and active; read the
# unit file only when systemd cannot answer at all.
serve_exec_args() {
  load=
  if command -v systemctl >/dev/null 2>&1; then
    load=$(systemctl --user show -p LoadState --value "$serve_unit" 2>/dev/null)
  fi
  if [ -n "$load" ]; then
    [ "$load" = loaded ] || return 1
    [ "$(systemctl --user show -p ActiveState --value "$serve_unit" 2>/dev/null)" = active ] || return 1
    systemctl --user show -p ExecStart --value "$serve_unit" 2>/dev/null \
      | sed -n 's/.*argv\[\]=\([^;]*\);.*/\1/p' | head -n 1
    return 0
  fi
  unit_file=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$serve_unit
  [ -r "$unit_file" ] || return 1
  sed -n 's/^ExecStart=[-@+!:]*//p' "$unit_file" | tail -n 1
}

# serve_url: the local URL of this node's opencode serve, from its unit.
serve_url() {
  args=$(serve_exec_args) || return 1
  [ -n "$args" ] || return 1
  port=''
  host=''
  set -f
  # shellcheck disable=SC2086  # deliberate word split of the unit's argv
  set -- $args
  set +f
  while [ "$#" -gt 0 ]; do
    case $1 in
      --port) [ "$#" -ge 2 ] && { port=$2; shift; } ;;
      --port=*) port=${1#--port=} ;;
      --hostname) [ "$#" -ge 2 ] && { host=$2; shift; } ;;
      --hostname=*) host=${1#--hostname=} ;;
    esac
    shift
  done
  case $port in ''|*[!0-9]*) return 1 ;; esac
  case $host in
    ''|0.0.0.0|::|'[::]') host=127.0.0.1 ;;
    \[*) ;;
    *:*) host="[$host]" ;;
  esac
  printf 'http://%s:%s' "$host" "$port"
}

session_json() {
  herdr session list --json 2>/dev/null
}

session_running() {
  session_json | jq -e --arg s "$session" \
    '.sessions[]? | select(.name == $s and .running == true)' >/dev/null 2>&1
}

# pane_runs_attach <pane> <url>: the pane's foreground process is
# `opencode attach <url>`.
pane_runs_attach() {
  h pane process-info --pane "$1" 2>/dev/null | jq -e --arg url "$2" '
    [.result.process_info.foreground_processes[]?
      | (.argv // []) as $a
      | select(($a | length) >= 3)
      | select(($a[0] | split("/") | last) == "opencode")
      | select(any($a[]; . == "attach") and any($a[]; . == $url))]
    | length > 0' >/dev/null 2>&1
}

recorded_target() {
  [ -r "$env_file" ] || return 0
  sed -n 's/^export FM_SUPERVISOR_TARGET=//p' "$env_file" | head -n 1
}

# write_record <target>: atomic, and only when the content changes.
write_record() {
  case $1 in ''|*[!A-Za-z0-9_:-]*) log "refusing to record malformed target '$1'"; return 1 ;; esac
  new=$(printf 'export FM_SUPERVISOR_TARGET=%s\nexport FM_SUPERVISOR_BACKEND=herdr' "$1")
  if [ -r "$env_file" ] && [ "$(cat "$env_file")" = "$new" ]; then
    return 0
  fi
  mkdir -p "$(dirname "$env_file")" || return 1
  tmp="$env_file.tmp.$$"
  if ! { printf '%s\n' "$new" >"$tmp" && mv -f "$tmp" "$env_file"; }; then
    rm -f "$tmp"
    return 1
  fi
  log "recorded FM_SUPERVISOR_TARGET=$1 in $env_file"
}

# adopt_pane <url>: a pane in the labeled supervisor workspace already running
# the attach (the record was lost or never written).
adopt_pane() {
  for ws in $(h workspace list 2>/dev/null | jq -r --arg l "$label" \
      '.result.workspaces[]? | select(.label == $l) | .workspace_id'); do
    for pane in $(h pane list --workspace "$ws" 2>/dev/null | jq -r '.result.panes[]?.pane_id'); do
      if pane_runs_attach "$pane" "$1"; then
        printf '%s' "$pane"
        return 0
      fi
    done
  done
  return 1
}

# create_pane <url>: a new labeled workspace whose root pane execs this
# script's attach-exec. Closes only the workspace it just created when the
# attach never comes up.
create_pane() {
  cwd=${FM_HOME:-$HOME/firstmate}
  [ -d "$cwd" ] || cwd=$HOME
  out=$(h workspace create --cwd "$cwd" --label "$label" --no-focus) || {
    log "herdr workspace create failed in session '$session'"
    return 1
  }
  ws=$(printf '%s' "$out" | jq -r '.result.workspace.workspace_id // empty')
  pane=$(printf '%s' "$out" | jq -r '.result.root_pane.pane_id // empty')
  if [ -z "$ws" ] || [ -z "$pane" ]; then
    log "herdr workspace create returned no workspace/pane id"
    return 1
  fi
  if h pane run "$pane" "exec $(sh_quote "$(self_path)") attach-exec $(sh_quote "$1")" >/dev/null; then
    i=0
    while [ "$i" -lt 20 ]; do
      if pane_runs_attach "$pane" "$1"; then
        log "created supervisor pane $session:$pane running opencode attach $1"
        printf '%s' "$pane"
        return 0
      fi
      sleep 1
      i=$((i + 1))
    done
  fi
  log "pane $session:$pane never ran opencode attach $1; closing workspace $ws it created"
  h workspace close "$ws" >/dev/null 2>&1
  return 1
}

# ensure_pane <url>: print the verified target, recording it when it changed.
ensure_pane() {
  url=$1
  lock_fd_open=
  if command -v flock >/dev/null 2>&1; then
    mkdir -p "$(dirname "$env_file")" || return 1
    exec 9>"$env_file.lock"
    lock_fd_open=1
    flock -w 60 9 || { log "timed out waiting for $env_file.lock"; exec 9>&-; return 1; }
  fi
  rc=0
  rec=$(recorded_target)
  pane=
  case $rec in
    "$session":*)
      pane_runs_attach "${rec#"$session":}" "$url" && pane=${rec#"$session":}
      ;;
  esac
  if [ -z "$pane" ]; then
    [ -z "$rec" ] || log "recorded target $rec no longer runs opencode attach $url"
    pane=$(adopt_pane "$url") || pane=$(create_pane "$url") || rc=1
  fi
  if [ "$rc" -eq 0 ]; then
    write_record "$session:$pane" || rc=1
  fi
  [ -z "$lock_fd_open" ] || exec 9>&-
  [ "$rc" -eq 0 ] || return 1
  printf '%s:%s' "$session" "$pane"
}

# preflight: prints the serve URL when this node can host a supervisor pane.
preflight() {
  command -v herdr >/dev/null 2>&1 || { log "skip: herdr not installed"; return 1; }
  command -v jq >/dev/null 2>&1 || { log "skip: jq not installed"; return 1; }
  serve_url || { log "skip: no active $serve_unit with a --port on this node"; return 1; }
}

cmd_ensure() {
  url=$(preflight) || exit 0
  session_running || { log "skip: herdr session '$session' is not running"; exit 0; }
  ensure_pane "$url" >/dev/null || exit 1
}

start_server() {
  if command -v setsid >/dev/null 2>&1; then
    setsid herdr server --session "$session" </dev/null >/dev/null 2>&1 &
  else
    nohup herdr server --session "$session" </dev/null >/dev/null 2>&1 &
  fi
  i=0
  while [ "$i" -lt 15 ]; do
    session_running && return 0
    sleep 1
    i=$((i + 1))
  done
  log "herdr session '$session' did not start"
  return 1
}

cmd_view() {
  url=$(preflight 2>/dev/null) || exit "$view_fallback"
  session_running || start_server || exit "$view_fallback"
  target=$(ensure_pane "$url") || exit "$view_fallback"
  pane=${target#"$session":}
  h workspace focus "${pane%%:*}" >/dev/null 2>&1
  tab=$(h pane get "$pane" 2>/dev/null | jq -r '.result.pane.tab_id // empty')
  [ -z "$tab" ] || h tab focus "$tab" >/dev/null 2>&1
  if [ "${HERDR_ENV:-}" = 1 ]; then
    socket=$(session_json | jq -r --arg s "$session" \
      '.sessions[]? | select(.name == $s) | .socket_path // empty')
    if [ -n "$socket" ] && [ "${HERDR_SOCKET_PATH:-}" = "$socket" ]; then
      log "focused supervisor pane $target"
      exit 0
    fi
    log "inside another herdr session; supervisor pane is $target (detach, then run oc)"
    exit 1
  fi
  exec herdr session attach "$session"
}

cmd_attach_exec() {
  [ "$#" -eq 1 ] || { log "usage: $0 attach-exec <url>"; exit 2; }
  if [ -r "$serve_auth_file" ]; then
    user=$(sed -n 's/^OPENCODE_SERVER_USERNAME=//p' "$serve_auth_file" | head -n 1)
    pass=$(sed -n 's/^OPENCODE_SERVER_PASSWORD=//p' "$serve_auth_file" | head -n 1)
    if [ -n "$user" ] && [ -n "$pass" ]; then
      # Env, never -u/-p: argv is world-readable via ps.
      OPENCODE_SERVER_USERNAME=$user OPENCODE_SERVER_PASSWORD=$pass
      export OPENCODE_SERVER_USERNAME OPENCODE_SERVER_PASSWORD
    fi
  fi
  exec opencode attach "$1"
}

case ${1:-ensure} in
  ensure) cmd_ensure ;;
  view) cmd_view ;;
  attach-exec) shift; cmd_attach_exec "$@" ;;
  *) log "usage: $0 [ensure|view|attach-exec <url>]"; exit 2 ;;
esac
