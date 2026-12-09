# OS Dependencies

The OpenCode config and the firstmate distro rely on a set of host tools. All paths portable (`$HOME`/`~`/`%h`); never hardcode `/home/<user>`.

## Core CLI tools

| Tool | Role | Location |
|---|---|---|
| opencode | the runtime itself; the `oc` shell function with no args is a viewer of this node's herdr supervisor pane (the one `opencode attach` running the local serve), and falls through to a direct attach — the local serve endpoint with credentials scoped to that command, then a plain `opencode` run — when the node can't host a pane or args are passed | system |
| chezmoi | dotfiles source-of-truth (`~/.local/share/chezmoi`); configs are chezmoi-tracked, machine diffs via `.tmpl` | system |
| gh | GitHub (issues/PRs/checks/releases); `gh-axi` skill wraps it; identity router at `~/.local/bin/gh` (shipped via chezmoi) wraps the mise-managed gh | mise-managed (`mise` shim → `~/.local/share/mise/installs/gh/*`) |
| bw | Bitwarden CLI (`@bitwarden/cli`); `bws-axi` skill wraps BWS | mise-managed (`npm:@bitwarden/cli`) |
| wrangler | Cloudflare Workers CLI (deploy/dev) | mise-managed (`npm:wrangler`) |
| sqlite3 | local DB reads + opencode.db session queries (commit identity resolution) | /usr/bin/sqlite3 |
| no-mistakes | delivery-pipeline gate (PR/review/CI; dotfiles runs `no_ci: true` — empty forge checks pass) | ~/.local/bin/no-mistakes |
| node | JSONC validation, scripts (d1-registry-refresh.mjs, dynamic-audit.mjs) | system |
| jq | JSON parsing (Zen model catalog checks) | system |
| **mise** | declarative manifest (global manifest owns gh, bw, wrangler + npm-global CLI fleet; per-project pins activated in zshrc) | ~/.config/mise/config.toml · binary ~/.local/bin/mise |

### PATH precedence contract

Non-interactive: `dot_zshenv` exports `$HOME/.local/bin` before mise shims (`$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH`), so bare `gh` reaches the shipped `~/.local/bin/gh` identity router first; the router's own PATH-resolution self-skip then finds the mise-managed gh shim for passthrough and within routed gh-ms identities. This order also keeps manifest tools (bw, wrangler) and shim-only runtimes (pi/node) resolvable headless. Interactive: `.zshrc` activates mise for versioned runtimes; `scripts/setup.sh` Phase 1 bootstraps mise before the manifest apply, pins gh/bw/wrangler inline (idempotent, guarded by manifest grep), then Phase 7's chezmoi apply makes `dot_config/mise/config.toml` the sole owner of `~/.config/mise/config.toml`. `bws` (Bitwarden Secrets CLI) is manifest-managed too — pinned as `bitwarden-secrets-manager` in `dot_config/mise/config.toml` (see README Quick Start).

## API keys (`~/.config/opencode/.*-key` files, chezmoi age-encrypted)

`.command-code.key` (COMMANDCODE_API_KEY / GOAT) · `.nvidia-key` (NVIDIA_API_KEY) · `.baseten-key` (BASETEN_API_KEY) · `.zen-key` (Zen) · `.groq-key` (dormant, survived) · `.google-client-id`/`.google-client-secret` · `.composio-key`.

Documented but NOT created: `.cheapestinference-key`, `.cheaperinference-key`, `.hetzner-key`, `.pokee-key` (POKEE_API_KEY — pokee provider dormant until a key exists).

`oc` alias loads all `.*-key` files into the environment at shell start. Shell profiles export the matching `{env:VAR}` references used by opencode.json provider `options`.

## Firstmate runtime

- **tmux** — verified default spawn backend (herdr/zellij/orca/cmux experimental); codex-app not accepted.
- **tasks-axi** — backlog backend (`.tasks.toml`; "manual" override available).
- **quota-axi** — local quota reads for dispatch profile selection.
- **lavish-axi** — structured decision/report surface.
- **chrome-devtools-axi** — browser work.
- **mem / axi-memory** — durable cross-session memory (mise shim over npm `@masculinecache/mem-axi`).
- **systemd** — `d1-registry-refresh`/`dynamic-audit` units+timer, `selfimprove-drain` unit (catalog-drift units retired 2026-09-28).
- **age** — chezmoi secret encryption (age-key.txt.age).
- **SQLite** — `~/.local/share/opencode/opencode.db` (session records; commit identity via `sqlite3 ... SELECT model FROM session ORDER BY time_updated DESC LIMIT 1`).

## MCP servers (global)

context7 (mcp.context7.com/mcp) · grep_app (mcp.grep.app) · websearch (mcp.exa.ai, x-api-key `{env:EXA_API_KEY}`) · mcp_everything (npx @modelcontextprotocol/server-everything). Optional (in opencode.json directly): netdata-bylocalhost, chrome-devtools, google-workspace, google-tasks-calendar.
