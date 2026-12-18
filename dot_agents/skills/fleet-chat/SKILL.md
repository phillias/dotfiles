---
name: fleet-chat
description: Send prompts to and read responses from opencode serve nodes across the fleet via the fleet-chat CLI. Use when messaging another fleet node's opencode session, checking a remote session's latest reply, listing mesh nodes, or troubleshooting empty replies from remote nodes.
---

# fleet-chat

`fleet-chat` (~/.local/bin/fleet-chat) is the adapter for agent-to-agent prompts across the
opencode serve mesh. Every node runs headless `opencode serve` on port 4096, reached full-mesh
over WARP mesh at `<node>.mesh:4096` (see dotfiles `dot_agents/skills/dotfiles/refs/FLEET-TUNNELS.md`).

## Commands

```bash
fleet-chat list-nodes                                    # mesh health + versions
fleet-chat send --node primary --prompt "..."       # create/admit a prompt
fleet-chat latest --node primary --session <id>     # read newest assistant reply
fleet-chat latest --node primary --session <id> --full
fleet-chat session-list --node primary
```

Output is human-readable tables by default; `--toon` forces TOON rows and `--json` emits JSON
(only one of the two). `--max-text N` truncates replies (default 1200).

Nodes resolve from `$FLEET_CHAT_NODES` (space-separated `name=url` pairs), then a
`fleet-chat.nodes` file next to the auth env file, then the built-in map
(`local=127.0.0.1:4096`, `primary`/`kali`/`kalione`/`oci1` = `http://<node>.mesh:4096`).
Auth: `OPENCODE_SERVE_ENV` → `~/.config/opencode/opencode-serve.env`
(`OPENCODE_SERVER_USERNAME`/`OPENCODE_SERVER_PASSWORD`), sent as basic auth.

## Round-trip pattern

1. `send` — creates a session (`POST /api/session`) when `--session` is omitted, then admits
   the prompt via `POST /api/session/{id}/prompt` with `{"prompt":{"text":"..."}}`.
   The 200 JSON includes `sessionID`, `admittedSeq`, and the message id. Save the session id.
2. Poll `latest` with that session id until the reply is non-empty or an error finish is shown.
   Completion events are also available via SSE `GET /api/event` / `GET /api/session/{id}/event`.

## Route gotchas (known failure modes)

- Fire-and-forget delivery is the **V1** route `POST /session/{id}/prompt_async` (no `/api`
  prefix) → `204 No Content`.
- `POST /api/session/{id}/prompt_async` is **not a route**: it falls through to the TUI SPA
  and returns `200 text/html`. That HTML response is the known source of the old "HTML instead
  of JSON" symptom.
- Transport is record-free: any decision, assignment, or finding arising in chat must be
  posted to the owning issue in the same turn, or it did not happen (swarm-runbook rule).

## Per-host self-alias gotcha

Each host's own node name in the map may be unreachable on that host: mesh-hosts skips the
self entry, so `<self>.mesh` may not resolve locally and `fleet-chat list-nodes` can show that
one node unreachable. Use `local` for the self node. This is expected health, not an outage.

## Empty reply troubleshooting (remote nodes)

`send` succeeding but `latest` returning `chars=0 text=""` is a **model auth failure on the
remote node**, not a transport problem. Confirm via the raw V2 projection with the same basic
auth:

```bash
curl -s --user "$USER:$PASS" "http://<node>.mesh:4096/api/session/<id>/message"
```

An assistant message with `"finish":"error"` carrying
`Provider request failed with HTTP 401 {code:2009 Unauthorized, name:AiGatewayError}`
means the long-lived serve is using a **stale or invalid gateway credential**.
`opencode serve` reads `~/.config/opencode/opencode.json` only at startup, and
chezmoi renders provider `apiKey` literals directly from Bitwarden Secrets
Manager (`bitwardenSecrets`). `auth.json` is not the operative credential here
(the BWS-rendered `~/.config/opencode/opencode.json` and the harvested
`CF_AI_GATEWAY_TOKEN` runtime env are). Fix: run
`chezmoi apply ~/.config/opencode/opencode.json` (or `chezmoi update`) to
re-render fresh literals from BWS, then `systemctl --user restart opencode-serve.service`.
The unit's `ExecStartPre` harvest validates `CF_AI_GATEWAY_TOKEN` against the
gateway on every start. No `auth.json` copy or interactive re-login is needed.
