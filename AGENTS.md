# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

- Add durable project-specific notes here as they are discovered through real work.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.

## Sharp edges

This repo's apply target is the ENTIRE home directory of every fleet host that runs chezmoi against it, so a bad source change lands everywhere.
Never run `chezmoi apply` from any worktree.
`~/.local/share/chezmoi` is out of bounds for agents outside the guarded workflow: disable the chezmoi sync crontab, edit the source, ship a PR, then re-enable the crontab.
Every root file not listed in `.chezmoiignore` deploys to `~/` on every host, so check `chezmoi managed --source .` after adding one.

Secrets must never be committed plaintext; chef-encrypted keys live under
`dot_agents/private_keys/` as ASCII-armored `age` files (header
`-----BEGIN AGE ENCRYPTED FILE-----`), with the identity configured in
`~/.config/chezmoi/chezmoi.toml`. Env templates (e.g.
`dot_config/private_fleet-backup/private_restic-env.tmpl` →
`~/.config/fleet-backup/restic-env`) are tracked unencrypted with template
placeholders only; their secrets come from separate age-encrypted files.
Provider loaders in `dot_zshrc` and `dot_bashrc` must stay in parity — update
both when adding a key.

## Git commit identity

Committing agents set `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` to `<model>@<hostname -s>` at commit time (the static `dot_gitconfig.tmpl` default cannot know the model).

## GitHub account identity (masculinecache repos)

Every GitHub operation on a `masculinecache/*` repository (push, PR, release, API call) must authenticate as the **masculinecache** account, never the ambient phillias account; `kunchenguid/axi` follows the same rule. Three deployed layers cooperate — know which one covers your call:

1. **`~/.local/bin/gh` identity router** (`dot_local/bin/executable_gh`): wraps gh for PATH-based callers. Routes two ways — (a) repo arguments (`-R masc/*`, `--repo=…`), and (b) the **cwd git context**: when no repo argument names the target, gh infers it from `git remote get-url origin`, so the router also checks the origin URL of the current directory (covers `gh pr create` without `-R` and the no-mistakes daemon's carved run worktrees). Matched calls get `GH_CONFIG_DIR=~/.config/gh-masculinecache`; an explicit caller `GH_CONFIG_DIR` always wins; everything else passes through.
2. **`~/.config/gh-masculinecache/hosts.yml`**: the identity source the router points at — masculinecache is the active account there. Ambient `~/.config/gh/hosts.yml` also holds masculinecache as a second (inactive) account, which layer 3 uses directly.
3. **`~/.no-mistakes/config.yaml` `forge_profiles.github.com/masculinecache`** (`dot_no-mistakes/config.yaml`): the authoritative layer for no-mistakes pipeline runs. `profileForRemote` resolves the owner-scoped `host/owner` profile from the run worktree's origin URL and selects `gh_user: masculinecache` from the ambient gh configuration (`gh_user` and `gh_config_dir` are mutually exclusive in the schema — the ambient multi-account login is the mechanism, not a second config dir). The profile is authenticated by `no-mistakes doctor`; a run whose identity cannot be guaranteed is refused, never silently routed.

Also deployed: `.zshenv`/`.zprofile`/`.profile` keep `~/.local/bin` **ahead of** the mise shims in every login shell, so the router wins over the raw mise gh shim — the no-mistakes daemon probes a login shell for step PATHs, and `dot_zprofile` re-asserts the order idempotently after `/etc/profile` and `.profile` overwrite PATH. Do not "simplify" that ordering away.

**Sharp edge (the 2026-12-25 drift incident):** these files were hand-edited on disk and never re-added to the chezmoi source, so the next `chezmoi update` silently reverted all of them; a masc-clone `gh api /user` then resolved to phillias. Rule: any change to `~/.local/bin/gh`, `~/.no-mistakes/config.yaml`, or the PATH-ordering files must go through `chezmoi-axi re-add` in the same session, then ship as a PR. Verify after restoring: `git credential fill` inside a masc clone must return `username=masculinecache`, and a git-context `gh api /user` in a masc worktree must resolve masculinecache.

## Keeping this repo aligned with AGENTS.md

Verify with `bash -n dot_bashrc && zsh -n dot_zshrc` and
`chezmoi managed --source .` when touching chezmoi sources.
