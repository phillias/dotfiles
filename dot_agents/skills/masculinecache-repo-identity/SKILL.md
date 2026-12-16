---
name: masculinecache-repo-identity
description: How GitHub and npm operations on masculinecache/* repos route to the masculinecache account, never ambient phillias credentials. Load whenever pushing, PRing, releasing, or calling gh/gh-axi on a masculinecache/* repo, on a 403 or auth error there, or before wiring a new masc repo into the fleet.
---

# masculinecache repo identity

How every GitHub and npm operation on `masculinecache/*` repositories routes to the **masculinecache** account and never the global phillias personal credentials. Load this skill whenever touching a `masculinecache/*` repo (push, PR, release, gh/gh-axi API calls), when a gh call fails with a 403/auth error there, or before wiring a new masc repo into the fleet.

## The five layers (work together; source of truth named per layer)

1. **Repo-local mise env guard** — the repo's committed `.mise.toml` sets
   `[env] GH_REPO = "masculinecache/<repo>"` and
   `GH_CONFIG_DIR = "$HOME/.config/gh-masculinecache"`.
   Any mise-driven shell in the repo (crew workers' tool calls included) routes gh automatically.
   If mise is not active, export both by hand before any gh/gh-axi call.
   Source of truth: `<repo>/.mise.toml`.
2. **git identity (not credentials)** — global `dot_gitconfig.tmpl` uses
   `includeIf "hasconfig:remote.*.url:…masculinecache/*"` for both `https://` and `git@` URL
   forms, returning `~/.config/git/masculinecache.gitconfig`, which sets **only** the
   masculinecache `[user]` identity. Source of truth: `dot_config/git/masculinecache.gitconfig`.
   Never add a credential helper there — it cannot win (see layer 3).
3. **Repo-local credential helper** — every masc repo pins its GitHub credential helper in its
   own `.git/config`, with an HTTPS `origin`:

   ```sh
   git config --local credential.https://github.com.helper ""
   git config --local --add credential.https://github.com.helper \
     '!GH_CONFIG_DIR="$HOME/.config/gh-masculinecache" /usr/local/bin/gh auth git-credential'
   ```

   The empty value resets the inherited global (phillias) helpers; the inline command pins gh to
   the masculinecache config dir. Verified with successful pushes on bws-axi, quota-axi, and
   godoxy-axi (2026-12-15). Check it with
   `printf 'protocol=https\nhost=github.com\n\n' | git credential fill` inside the repo —
   it must print `username=masculinecache`.

   Why includeIf credential routing cannot work: included files are appended after the global
   `[credential]` entries, so the first-match phillias helper in `~/.gitconfig` still answers;
   and git drops the `path` attribute from credential requests unless `useHttpPath` is in effect,
   so a path-routing helper (such as `gh-credential-dispatch`) never sees the repo path.

   SSH note: `~/.ssh/masculinecache-axi-key` is a **deploy key** scoped to the single repo
   `masculinecache/axi`. It is not an account key and cannot push any other masc repo.
4. **Host PATH gh identity router** — `~/.local/bin/gh` wraps the system gh for callers that
   pass a repo by argument (the no-mistakes daemon, harness-level gh invocations): args matching
   `masculinecache/*` or `kunchenguid/axi` get `GH_CONFIG_DIR` set to the masc dir; an explicit
   `GH_CONFIG_DIR` from the caller always wins; anything else passes through unchanged.
   gh-axi inherits this by shelling to the wrapped gh.
5. **npm publishing with zero credentials** — masc repos publish via npm **Trusted Publishing
   with OIDC** (workflow `id-token: write`, no PAT/gh token in the publish path).
   Source of truth: the repo's `publish.yml`.
   npm identity facts (captain ruling 2026-12-16): there is **no npm org named
   `masculinecache`** — `@masculinecache` is an npm *user* scope, and the npm user
   `masculinecache` owns no publish token. All `@masculinecache/*` packages are published
   by the **darrens** account (its token is env `NPMJS_PUBLISH_TOKEN`; only for initial
   package provisioning — releases go through OIDC). Whose *token* (darrens) and whose
   *package scope* (`@masculinecache`) are independent axes: darrens is the owner of the
   scope's packages, so its token publishing them is correct, never a mistake. FORBIDDEN:
   publishing under any other scope, creating an npm org, changing package owners, logging
   in as the npm user `masculinecache`, or using BWS secret `masculinecache/.npmjs-key`
   (dead, 401).

## Hard rules

- One account per repo family: GitHub operations on masc repos use masculinecache only — never
  ambient/phillias credentials.
- On a 403 / wrong-account auth failure: **stop and report blocked**. Never retry with different
  credentials, never switch accounts.
- Labels in commits, PRs, and issues must read as masculinecache, not phillias.
- An explicit `GH_CONFIG_DIR` from a caller intentionally wins over both routers — do not add
  code that unsets it.

## Completing a new masc repo (checklist)

- [ ] committed `.mise.toml` with the `GH_REPO` + `GH_CONFIG_DIR` guard
- [ ] HTTPS `origin` plus the layer-3 repo-local credential helper; `git credential fill`
      returns `username=masculinecache`
- [ ] repo `AGENTS.md` identity rule paragraph (never ambient; fail loud; the five-layer pointer)
- [ ] registry check: repo name is `masculinecache/*`, publish workflow uses OIDC (no PAT secret)
- [ ] one-line remote config check: a test `gh api /user --jq .login` inside the mise env returns
      `masculinecache`

## Coverage register (2026-09-13)

| Repo | mise guard | AGENTS.md rules | publishing |
|---|---|---|---|
| axi-memory | yes (`f853a00`) | yes | OIDC trusted |
| chezmoi-axi | yes (`20da62d`) | yes | OIDC trusted |
| quota-axi | yes (`9e24fc7`) | yes | OIDC trusted |
| wrangler-axi | yes (`a37c265`) | yes | OIDC trusted |
| bws-axi | pending batch | pending batch | OIDC trusted |
