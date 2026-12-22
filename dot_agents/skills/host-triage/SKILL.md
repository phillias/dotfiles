---
description: Triage mystery processes and wedged TUIs on fleet hosts — attribute unknown processes via /proc cgroup + docker top before touching them, recover wedged opencode TUIs under etterminal, and reap orphan crewmate sessions. Use when an unknown process appears on a host, an opencode TUI is stuck, or zombie agent sessions consume memory.
---

# Host process triage (primary host)

- Orphan crewmate sessions: zombie opencode processes with no state/<id>.meta still consume RSS (~1.5 GiB each); kill PID after confirming no live state files. <!--a:2026-10-23-->
- Unknown root `/data/node_modules/tsx ... worker.ts` + headless chromium on the host = linkwarden container's own bookmark-metadata worker, NOT a fleet agent. Attribute any mystery process via `/proc/<pid>/cgroup` docker id + `docker top` before touching it. <!--a:2026-10-26-->
- ET sessions: multiple `etterminal` daemons coexist (each hosts one `zsh -l`; herdr under two of them — one IS the active backend, never kill etterminal before checking children). Wedged opencode TUI under etterminal: verify idle via 4s CPU delta + read-only sqlite on ~/.local/share/opencode/opencode.db session table (transcripts persist; only an unsubmitted composer is lost), then kill TUI + shell, then the now-empty etterminal. <!--a:2026-10-26-->
