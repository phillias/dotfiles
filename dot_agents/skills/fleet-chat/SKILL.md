---
name: fleet-chat
description: Send prompts to and read responses from standalone opencode TUI nodes across the fleet via the fleet-chat CLI. Use when messaging another fleet node's TUI session, checking a remote session's latest reply, listing mesh nodes, or troubleshooting empty replies from remote nodes.
---

# fleet-chat

`fleet-chat` (~/.local/bin/fleet-chat) is the adapter for agent-to-agent prompts across the
standalone opencode TUI API mesh. Every node's `oc` launcher exposes port 4096 on the WARP
mesh at `<node>.mesh:4096` (see dotfiles `dot_agents/skills/dotfiles/refs/FLEET-TUNNELS.md`).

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

Nodes resolve from `$FLEET_CHAT_NODES` (space-separated `name=url` pairs), then the
`$FLEET_CHAT_NODES_FILE` file (default `~/.config/opencode/fleet-chat.nodes`), then the built-in map
(`local=http://<this-node-mesh-ip>:4096`, `primary`/`kali`/`kalione`/`oci1` =
`http://<node>.mesh:4096`).
The mesh API is unauthenticated; WARP mesh membership and the host firewall provide the
transport boundary.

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
The standalone `oc` launcher reads `~/.config/opencode/opencode.json` and pins
`opencode-go/glm-5.3-flash`, so
chezmoi renders provider `apiKey` literals directly from Bitwarden Secrets
Manager (`bitwardenSecrets`). `auth.json` is not the operative credential here.
If a remote reply fails, start a fresh `oc` session so the current subscription
configuration is loaded.
