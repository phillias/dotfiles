---
name: ci-tooling-setup
description: >
  Configure no-mistakes, Greptile, and CodeRabbit CI review tooling in a repository.
  Use when setting up automated code review for a new or existing repo, when the user
  asks to "add CI tooling," "set up code review," or mentions any of these tools by name,
  even if they don't say "CI tooling."
license: MIT
metadata:
  author: firstmate
  version: "1.0"
---

# CI Tooling Setup — no-mistakes, Greptile, CodeRabbit

Configures three complementary CI review tools: no-mistakes (agent-driven pipeline),
Greptile (AI code review GitHub app), and CodeRabbit (assertive security-focused review).

**Failure pattern:** CI tooling not configured → review findings not caught before merge.
**Verified by:** PRs 308 and 310 in phillias/dotfiles CI checks passing after trailing whitespace fix and config alignment.

## When to use this

- Adding automated code review to a new repository
- Onboarding no-mistakes, Greptile, or CodeRabbit to an existing repo
- User says "add CI tooling," "set up code review," or names any of these tools

## Procedure

### 1. no-mistakes

- [ ] Create `.no-mistakes.yaml` at repo root
- [ ] Configure `agent_config` section:
  - `model`: primary model pin (e.g., `claude-sonnet-4-20250514`)
  - `fallback_model`: secondary model for quota overflow
  - `review_agents`: list of agent configs for review phases
  - `auto_fix`: whether to auto-apply fixes on review findings
- [ ] Configure `delivery` section for merge posture (`direct-PR`, `no-mistakes`, `local-only`)
- [ ] Run `no-mistakes axi run --dry-run` to validate config before committing
- [ ] Commit and push — CI will pick up the config on next PR

### 2. Greptile

- [ ] Install Greptile GitHub app from marketplace to the repo or org
- [ ] In repo Settings → Secrets and variables → Actions, set `GREPTILE_API_KEY` (from Greptile dashboard)
- [ ] Optionally set credit limits in Greptile dashboard (web UI)
- [ ] No repo config file required — Greptile reviews on PR open/sync automatically

### 3. CodeRabbit

- [ ] Create `.coderabbit.yaml` at repo root
- [ ] Configure `reviews` section:
  - `profile`: `"assertive"` for thorough review, `"chill"` for light touch
  - `path_filters`: exclude generated files, vendored deps, etc.
  - `review_instructions`: focus areas (security, performance, testing)
- [ ] Configure `chat` section if auto-reply behavior is needed
- [ ] Commit and push — CodeRabbit will review on PR open/sync
- [ ] If review comments appear: address locally, push fix, then resolve threads via GraphQL API or UI

### Verification

- [ ] Open a test PR with a trivial change
- [ ] Confirm all three tools appear as check statuses on the PR
- [ ] Confirm no structural lint failures (YAML must be clean)
- [ ] Merge the test PR only after all checks pass

## Gotchas

- **YAML trailing whitespace causes structural lint failures.** Run `yamllint` or ensure your editor strips trailing whitespace before committing `.no-mistakes.yaml` or `.coderabbit.yaml`.
- **environment.d cannot execute commands.** It only supports static `KEY=value` pairs — no `$()` subshells, no command substitution. If you need dynamic token loading, use a shell profile or a wrapper script that exports before invoking the tool.
- **Greptile requires GitHub app installation.** The API key alone is insufficient; the app must be installed to the repo or org for PRs to trigger reviews.
- **CodeRabbit thread resolution.** After pushing a fix, resolve conversation threads via the GitHub GraphQL API or the PR UI — the bot doesn't auto-resolve on push.
- **Model pins matter.** If the pinned model in `agent_config` is unavailable or quota-exceeded, the pipeline falls back to `fallback_model`. Ensure both are valid provider models.

## What didn't work

- **systemd drop-ins for token injection.** Attempted to use systemd unit drop-ins to inject `GREPTILE_API_KEY` dynamically. Rejected due to policy conflict documented in captain.md — the host policy forbids systemd overrides for credential injection. Use environment files or secret managers instead.
- **environment.d command execution.** Tried `GREPTILE_API_KEY=$(cat /path/to/token)` in `environment.d`. Failed because `environment.d` only processes static assignments, not shell commands. Moved token export to a shell profile that sources before invoking the tools.
- **Assuming default branch is `main`.** In some repos the default is `master`. Always check with `git remote show origin` or `gh repo view` before configuring delivery posture.
