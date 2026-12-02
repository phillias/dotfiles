---
name: chezmoi-axi
description: >
  Agent-ergonomic chezmoi wrapper with TOON output for token-efficient dotfiles management.
  Use when managing chezmoi dotfiles from an agent — list managed files, check status,
  review diffs, add/re-add files, and apply changes with structured, minimal output.
  Load when working with dotfiles, chezmoi, or config management in agent context.
---

# chezmoi-axi

Agent-ergonomic wrapper around chezmoi following the [AXI 10 principles](https://axi.md).
Wraps chezmoi commands with TOON output for ~40% token savings over plain text.

## Installation

Installed via mise as `npm:@masculinecache/chezmoi-axi` (pinned in `dot_config/mise/config.toml`); the `chezmoi-axi` binary resolves through the mise shims on PATH.

## Commands

### `chezmoi-axi status`

Home view — shows current state at a glance. No arguments = live content (Principle 8).

```
chezmoi-axi status
```

Output: managed count, pending diffs count, last sync time, encrypted count.

### `chezmoi-axi list`

List managed files with minimal schema (Principle 2). Default: path + type + encrypted flag.

```
chezmoi-axi list              # all managed files
chezmoi-axi list --changed    # only files with pending diffs
chezmoi-axi list --encrypted  # only encrypted files
```

### `chezmoi-axi diff`

Show differences between source state and installed files.

```
chezmoi-axi diff              # all diffs
chezmoi-axi diff <file>       # diff for specific file
```

Output: TOON-formatted diff summary with file path, change type, line counts.

### `chezmoi-axi add <file>`

Add a file to chezmoi source state. Idempotent — no error if already tracked (Principle 6).

```
chezmoi-axi add ~/.config/app/config.json
chezmoi-axi add --encrypt ~/.config/app/secret.key
```

### `chezmoi-axi re-add <file>`

Capture on-disk changes back to source state. Runs `chezmoi re-add --dry-run --verbose` first and branches on the tool's feedback (Principles 5, 8):

- dry-run non-empty → real re-add → `re-added: <file>`
- dry-run empty + source is a `.tmpl` → `skipped: template-managed` — re-add cannot merge live-file edits into a template (chezmoi docs: "will not overwrite templates"; exits 0 silently). Edit the template directly; verify with `chezmoi execute-template < src | diff - <target>`
- dry-run empty + not a template → `in sync: <file>` (nothing to capture)

```
chezmoi-axi re-add ~/.bashrc
chezmoi-axi re-add --all      # re-add all changed files
```

Example verdict:
```
skipped: ~/.ssh/config is template-managed (source dot_ssh/private_config.tmpl)
  re-add cannot merge live-file edits into a template - edit the template directly
  verify: chezmoi execute-template < dot_ssh/private_config.tmpl | diff - ~/.ssh/config
```

### `chezmoi-axi apply`

Apply source state to installed files. Structured errors on failure (Principle 6).

```
chezmoi-axi apply
chezmoi-axi apply --preview   # dry run — shows what would change
```

### `chezmoi-axi verify`

Check that installed files match source state (via `chezmoi status`, so pending installs and queued scripts count as drift). Exits 0 if clean, 1 if drifted (Principle 5).

```
chezmoi-axi verify
```

### `chezmoi-axi sync`

Pull remote changes and apply. Combines `git pull` + `chezmoi apply`.

Every sync stamps ISO-8601 `start` and `end` lines (the `end` line carries the exit code)
so the periodic crontab log is auditable. Before running, it rotates the canonical cron log
`~/.local/share/chezmoi/.chezmoi-sync.log` to `.old` once it exceeds 512 KiB
(override with `CHEZMOI_SYNC_LOG_MAX` bytes); other redirections are untouched.

```
chezmoi-axi sync
chezmoi-axi sync --preview    # fetch + diff, no apply
chezmoi-axi sync --force       # apply without prompting (resolves local drift, for cron)
```

### `chezmoi-axi commit [message]`

Stage all chezmoi changes, commit, push, and open a PR. Uses conventional commits.

```
chezmoi-axi commit                    # auto-generated message
chezmoi-axi commit "feat(app): add new config"
```

## Output Format

All output uses TOON (Token-Oriented Object Notation) per AXI Principle 1.

**Status example:**
```
chezmoi:
  bin: ~/.local/share/mise/installs/npm-masculinecache-chezmoi-axi/<version>/...
  description: Agent-ergonomic chezmoi wrapper
  managed: 47
  changed: 2
  encrypted: 8
  last_sync: 2h ago
help[2]:
  Run `chezmoi-axi list --changed` to see pending changes
  Run `chezmoi-axi diff` to review diffs
```

**List example:**
```
files[5]{path,type,encrypted}:
  ~/.bashrc,shell,no
  ~/.config/opencode/opencode.json,json,no
  ~/.config/opencode/.groq-key,key,yes
  ~/.ssh/config,ssh,no
  ~/.tmux.conf,config,no
count: 5 of 47 total
help[2]:
  Run `chezmoi-axi add <file>` to track a new file
  Run `chezmoi-axi diff` to review changes
```

**Empty state example (Principle 5):**
```
files: 0 changed files found
help[1]:
  Run `chezmoi-axi list` to see all managed files
```

## Error Format

Errors go to stdout in the same structured format (Principle 6):

```
error: file not managed by chezmoi: ~/.config/missing/file
help: Run `chezmoi-axi add ~/.config/missing/file` to start tracking it
```

## Contextual Disclosure

Every command includes 1-3 next-step suggestions (Principle 9) relevant to the current output.
Suggestions omit when the output is self-contained (detail views, confirmations).

## Token Budget

This skill is static — no per-session live state. For ambient context at session start,
use the dotfiles skill's health check procedures instead.
