#!/bin/sh
# fm-supervisor-pane-ensure.sh - keep one opencode attach in tmux for
# firstmate's away daemon (design record: phillias/dotfiles#742).
#
# The opencode-serve.service unit owns the HTTP server. This script owns one
# detached tmux session containing the live `opencode attach` client, records
# its target for firstmate, and never creates a second attach when the target
# is already healthy.
#
# Usage:
#   fm-supervisor-pane-ensure.sh [ensure]       ensure + record, silently
#                                              skipping unavailable nodes
#   fm-supervisor-pane-ensure.sh view           ensure, then attach/switch to
#                                              the supervisor tmux session
#   fm-supervisor-pane-ensure.sh attach-exec <url>
#                                              tmux pane entrypoint
#
# Environment:
#   FM_SUPERVISOR_TMUX_SESSION  tmux session name (default: fm-supervisor)
#   FM_SUPERVISOR_SESSION       compatibility alias for the session name
#   FM_SUPERVISOR_ENV_FILE      record path (default:
#                               ${XDG_STATE_HOME:-$HOME/.local/state}/fm-supervisor/target.env)
set -u

prog=fm-supervisor-pane
session=${FM_SUPERVISOR_TMUX_SESSION:-${FM_SUPERVISOR_SESSION:-fm-supervisor}}
env_file=${FM_SUPERVISOR_ENV_FILE:-${XDG_STATE_HOME:-$HOME/.local/state}/fm-supervisor/target.env}
serve_unit=opencode-serve.service
serve_auth_file=$HOME/.config/opencode/opencode-serve.env
view_fallback=3

log() { printf '%s: %s\n' "$prog" "$*" >&2; }

self_path() {
  ( cd "$(dirname "$0")" && printf '%s/%s' "$(pwd -P)" "$(basename "$0")" )
}

sh_quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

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

load_auth() {
  [ -r "$serve_auth_file" ] || return 1
  auth_user=$(sed -n 's/^OPENCODE_SERVER_USERNAME=//p' "$serve_auth_file" | head -n 1)
  auth_pass=$(sed -n 's/^OPENCODE_SERVER_PASSWORD=//p' "$serve_auth_file" | head -n 1)
  [ -n "$auth_user" ] && [ -n "$auth_pass" ]
}

serve_reachable() {
  command -v curl >/dev/null 2>&1 || return 0
  if load_auth; then
    curl -fsS --max-time 2 -u "$auth_user:$auth_pass" "$1/global/health" >/dev/null 2>&1
  else
    curl -fsS --max-time 2 "$1/global/health" >/dev/null 2>&1
  fi
}

tmux_session_running() {
  tmux has-session -t "$session" 2>/dev/null
}

recorded_target() {
  [ -r "$env_file" ] || return 0
  sed -n 's/^export FM_SUPERVISOR_TARGET=//p' "$env_file" | head -n 1
}

write_record() {
  case $1 in ''|*[!A-Za-z0-9_.:-]*) log "refusing to record malformed target '$1'"; return 1 ;; esac
  new=$(printf 'export FM_SUPERVISOR_TARGET=%s\nexport FM_SUPERVISOR_BACKEND=tmux' "$1")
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

# pane_runs_attach <pane> <url>: the pane's foreground process is the attach
# client started by attach-exec. The pane PID is used instead of capture-pane,
# so ANSI styling or a stale screen cannot make a healthy target look dead.
pane_runs_attach() {
  pane_pid=$(tmux display-message -p -t "$session:$1" '#{pane_pid}' 2>/dev/null) || return 1
  [ -n "$pane_pid" ] || return 1
  args=$(ps -o args= -p "$pane_pid" 2>/dev/null) || return 1
  case $args in
    *opencode*attach*"$2"*) return 0 ;;
  esac
  return 1
}

find_attach_pane() {
  for pane in $(tmux list-panes -s -t "$session" -F '#{pane_id}' 2>/dev/null); do
    if pane_runs_attach "$pane" "$1"; then
      printf '%s' "$pane"
      return 0
    fi
  done
  return 1
}

create_session() {
  cwd=${FM_HOME:-$HOME/firstmate}
  [ -d "$cwd" ] || cwd=$HOME
  command tmux new-session -d -P -F '#{pane_id}' -s "$session" -n supervisor -c "$cwd" \
    "exec $(sh_quote "$(self_path)") attach-exec $(sh_quote "$1")" >"$env_file.pane.$$" || {
      log "tmux session '$session' could not be created"
      rm -f "$env_file.pane.$$"
      return 1
    }
  pane=$(cat "$env_file.pane.$$")
  rm -f "$env_file.pane.$$"
  i=0
  while [ "$i" -lt 20 ]; do
    if pane_runs_attach "$pane" "$1"; then
      printf '%s' "$pane"
      return 0
    fi
    sleep 1
    i=$((i + 1))
  done
  log "tmux session '$session' never ran opencode attach $1"
  tmux kill-pane -t "$session:$pane" >/dev/null 2>&1 || true
  return 1
}

create_attach_pane() {
  cwd=${FM_HOME:-$HOME/firstmate}
  [ -d "$cwd" ] || cwd=$HOME
  pane=$(command tmux new-window -d -P -F '#{pane_id}' -t "$session:" -n supervisor -c "$cwd" \
    "exec $(sh_quote "$(self_path)") attach-exec $(sh_quote "$1")") || return 1
  i=0
  while [ "$i" -lt 20 ]; do
    if pane_runs_attach "$pane" "$1"; then
      printf '%s' "$pane"
      return 0
    fi
    sleep 1
    i=$((i + 1))
  done
  log "tmux session '$session' never ran opencode attach $1"
  tmux kill-pane -t "$session:$pane" >/dev/null 2>&1 || true
  return 1
}

ensure_session() {
  url=$1
  mkdir -p "$(dirname "$env_file")" || return 1
  lock_fd_open=
  if command -v flock >/dev/null 2>&1; then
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
  if [ -z "$pane" ] && tmux_session_running; then
    pane=$(find_attach_pane "$url") || pane=
  fi
  if [ "$rc" -eq 0 ] && [ -z "$pane" ]; then
    if tmux_session_running; then
      pane=$(create_attach_pane "$url") || rc=1
    else
      pane=$(create_session "$url") || rc=1
    fi
  fi
  if [ "$rc" -eq 0 ]; then
    location=$(tmux display-message -p -t "$session:$pane" '#{window_index}.#{pane_index}' 2>/dev/null)
    [ -n "$location" ] || rc=1
    target=$session:$location
    [ "$rc" -eq 0 ] && write_record "$target" || rc=1
  fi
  [ -z "$lock_fd_open" ] || exec 9>&-
  [ "$rc" -eq 0 ] || return 1
  printf '%s' "$target"
}

preflight() {
  command -v tmux >/dev/null 2>&1 || return 1
  url=$(serve_url) || return 1
  serve_reachable "$url" || return 1
  printf '%s' "$url"
}

cmd_ensure() {
  url=$(preflight) || exit 0
  ensure_session "$url" >/dev/null || exit 1
}

cmd_view() {
  url=$(preflight) || exit "$view_fallback"
  target=$(ensure_session "$url") || exit "$view_fallback"
  tmux select-window -t "$target" || exit "$view_fallback"
  if [ -n "${TMUX:-}" ]; then
    exec tmux switch-client -t "$session"
  fi
  exec tmux attach-session -t "$session"
}

cmd_attach_exec() {
  [ "$#" -eq 1 ] || { log "usage: $0 attach-exec <url>"; exit 2; }
  if load_auth; then
    # Env, never -u/-p: argv is world-readable via ps/procps.
    export OPENCODE_SERVER_USERNAME="$auth_user"
    export OPENCODE_SERVER_PASSWORD="$auth_pass"
  fi
  exec opencode attach "$1"
}

case ${1:-ensure} in
  ensure) cmd_ensure ;;
  view) cmd_view ;;
  attach-exec) shift; cmd_attach_exec "$@" ;;
  *) log "usage: $0 [ensure|view|attach-exec <url>]"; exit 2 ;;
esac
