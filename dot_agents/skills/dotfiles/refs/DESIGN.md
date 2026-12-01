---
# dotfiles design reference

Deep reference behind the `dotfiles` skill. Day-to-day operations live in `SKILL.md`;
this file owns machine setup, run scripts, and setup/recovery detail.

## Setup

### Initial machine setup

One-liner (installs chezmoi, tools, decrypts secrets, applies dotfiles):

```
curl -fsSL https://raw.githubusercontent.com/phillias/dotfiles/master/scripts/setup.sh | bash
```

What the script does:

steps[12]{n,action}:
  1,"Install chezmoi (latest, updates if outdated)"
  2,Install GitHub CLI (gh)
  3,Install Bitwarden CLI (bw)
  4,Install cloudflared
  5,Install opencode (user-local ~/.opencode via npm/bun)
  6,Set up PATH in .bashrc and .zshrc
  7,Generate SSH deploy key and register on GitHub
  8,Prompt for profile branch (master/personal/work)
  9,Clone dotfiles repo
  10,Authenticate Bitwarden and decrypt age key
  11,Apply dotfiles
  12,Set up cron auto-sync every 30 min

Interactive prompts you'll answer:

prompts[4]{item}:
  GitHub token (if gh not authenticated)
  Profile branch choice
  Bitwarden master password + 2FA
  Age key passphrase (auto-fetched from Bitwarden if available)

Prerequisites: curl, python3, ssh-keygen, Node.js or Bun, sudo (optional)

Fresh-install bootstrap troubleshooting (first-time setup failing) → load `dotfiles-chezmoi`.
The `scripts/` directory also holds standalone one-off installers (setup.sh, setup-omp.sh,
install-fleet-networking.sh) — they are NOT chezmoi run scripts. Fleet iptables rules are the
exception: they live in the chezmoi hook run_onchange_fleet-firewall.sh.tmpl (ports from
.chezmoidata/fleet.toml .fleet.ports and optional .fleet.dns_ports).

### Kimi harness bootstrap

The kimi-code CLI is fleet-standard and fully mise-managed (legacy bootstrap retired):

kimi-facts[4]{layer,mechanism}:
  "binary","`npm:@moonshot-ai/kimi-code` pinned in dot_config/mise/config.toml — the official
    npm package (v2.1.1 at time of writing), native on aarch64; mise-sync installs/reconciles
    it like every other manifest tool and the mise shim at ~/.local/share/mise/shims/kimi owns
    PATH. The
    legacy install.sh bootstrap (run_install-kimi.sh: x86-64-only ELF into ~/.kimi-code/bin +
    a ~/.local/bin/kimi symlink guard that shadowed the mise shim, self-update in place) was
    removed — the lane duplicated the shim and was dead on aarch64 hosts"
  "config","`private_dot_kimi-code/config.toml.tmpl` (gateway routes + custom headers in
    dot_zshenv.tmpl) and `private_dot_kimi-code/tui.toml` (client prefs) — tracked means the
    PRISTINE non-worker state; firstmate's fm-kimi-turnend-hook.sh and herdr's agent-state hook
    each install their own marker-delimited regions at spawn time and remove them at teardown.
    The npm package still consumes both files: it resolves its data dir via $KIMI_CODE_HOME
    falling back to ~/.kimi-code (verified by kimi doctor + strace against 2.1.1)"
  "credentials","NEVER shipped — kimi rotates its OAuth access/refresh tokens in
    ~/.kimi-code/credentials/ on refresh, so a chezmoi-managed copy would clobber live tokens
    with stale ones; fresh nodes run one interactive `kimi` login, same posture as claude/codex"
  "upgrades","owned by the mise pin — bump the version in dot_config/mise/config.toml and
    mise-sync reconciles; kimi's install.sh self-update-in-place lane retired with the bootstrap"

### Muse launcher bootstrap

Meta's `muse` is the deliberate counter-example to the mise standard above: it is not
npm/mise-published — Meta ships the launcher as a self-updating script from
`https://api.meta.ai/muse-launcher.sh` — so it cannot be pinned in `dot_config/mise/config.toml`
like kimi. setup.sh section 19 provisions it install-if-absent (only when the executable is
missing) into `~/.local/bin/muse` with chmod 0755 and never overwrites it afterwards. Keep it
outside mise on purpose: its in-tool self-updater would fight the mise shim layout.

---

## Run scripts

Chezmoi can run scripts automatically during `chezmoi apply`. Scripts use special name prefixes:

script-types[2]{prefix,runs,use-case}:
  run_once_,Once per machine (tracked in .run_once),"One-time migrations, cleanup"
  run_onchange_,When file content changes (hash tracked),"Installs, updates, rebuilds"

Scripts can have a .tmpl suffix for templating. Template expressions re-evaluate on every apply,
so a template that embeds live state (e.g. a `find | sha256sum` fingerprint) re-triggers the
script when that state changes — this is how cleanup self-maintains across machines.

### Current inventory (source state root)

run_onchange_cleanup-and-sync.sh.tmpl — consolidated housekeeping, runs whenever its rendered
content changes (and on every machine):
  responsibilities: remove stale files, prune session-generated + deprecated skills, report
    source-repo branch/drift health, print `chezmoi add` suggestions for unmanaged files
  managed dirs: ~/.agents → dot_agents/, ~/.config/opencode → dot_config/opencode/,
    ~/.config/systemd/user → dot_config/systemd/user/
  fingerprints: agents, opencode, systemd, cleanup — each embeds a live `find | sha256sum`;
    any drift re-triggers the script on the next apply
  constraint: can never call `chezmoi add` itself (runs while chezmoi holds the state lock) —
    it prints the add commands instead

run_onchange_mise-sync.sh.tmpl — declarative tool manifest reconciliation, triggered when any
mise manifest changes (fingerprint covers `dot_config/mise/config.toml`, `.mise.toml`, and
`dot_agents/skills/docker-axi/mise.toml`):
  responsibilities: drift-check (`mise install --dry-run-code`) then reconcile (`mise install`);
    a per-tool install failure is reported but does not fail the sync, so the periodic
    chezmoi-axi sync stays green while installable tools still reconcile
  constraint: additive only — does NOT prune; skips gracefully if mise is not installed;
    `npm.shell_out = true` in `dot_config/mise/config.toml` routes npm-backed tools
    through the real npm CLI to bypass aube's non-interactive trust-check abort for
    packages not in mise's tool registry (codemem, composio)

Legacy notes: an older SKILL.md listed `run_once_cleanup-stale.sh.tmpl`; that script no longer
exists — its cleanup job moved into the consolidated run_onchange above. `run_install-kimi.sh`
(kimi-code CLI bootstrap) was also removed — superseded by the `npm:@moonshot-ai/kimi-code`
mise pin; see "Kimi harness bootstrap" under Setup.

### Adding a new run script

1. Create in source state:
```
vim ~/.local/share/chezmoi/run_once_describe-what-it-does.sh
```

2. Make executable: `chmod +x`

3. Ship through no-mistakes (no-ci) per the SKILL.md Commit and PR Flow.

### Re-run mechanics

Re-run a run_once script:
```
rm ~/.local/share/chezmoi/.run_once/describe-what-it-does.sh
chezmoi-axi apply
```

Re-run a run_onchange script: just edit the file — chezmoi detects the content change.

---

## Setup & Recovery

Initial-setup concerns and the fixes when a machine's secrets or access break. Presented as
symptom → fix.

setup-recovery[4]{symptom,fix}:
  "encrypted, but age is not configured","Recreate ~/.config/chezmoi/chezmoi.toml with encryption = \"age\" + identity + recipient"
  "\"could not decrypt\" / \"passphrase is incorrect\"",Re-decrypt the age key from age-key.txt.age using the passphrase
  .tmpl files show template syntax instead of values,Export BW_SESSION then re-apply
  "\"Permission denied (publickey)\" on init/push",Verify the SSH deploy key against GitHub

### age not configured

Symptom: "chezmoi: <file>: encrypted, but age is not configured"

```
cat ~/.config/chezmoi/chezmoi.toml
```

If missing, recreate:
```
mkdir -p ~/.config/chezmoi
cat > ~/.config/chezmoi/chezmoi.toml << 'EOF'
encryption = "age"
[age]
    identity = "~/.config/chezmoi/key.txt"
    recipient = "<age-recipient>"
EOF
```

### passphrase incorrect

Symptom: "could not decrypt" / "passphrase is incorrect"

```
chezmoi age decrypt --passphrase \
  -o ~/.config/chezmoi/key.txt \
  ~/.local/share/chezmoi/age-key.txt.age
```

Find passphrase: search password manager for "Chezmoi Age Key". No leading/trailing whitespace.

Then re-apply: `chezmoi-axi apply`

### Bitwarden session

Symptom: .tmpl files show template syntax instead of values.

```
export BW_SESSION=$(bw unlock --raw)
BW_SESSION="$BW_SESSION" chezmoi-axi apply
```

### SSH deploy key

Symptom: "Permission denied (publickey)" on chezmoi init or git push.

```
ssh -T git@github.com -i ~/.ssh/chezmoi-deploy-key
gh repo deploy-key add ~/.ssh/chezmoi-deploy-key.pub \
  --repo <owner>/<repo> \
  --title "chezmoi@$(hostname)" \
  --allow-write
```
