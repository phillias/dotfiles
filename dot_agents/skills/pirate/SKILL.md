---
name: pirate
description: >
  Runbook for the Pirate media suite on host `primary55522`, at
  `$HOME/firstmate/projects/pirate/` — Stremio
  (AIostreams), ARR indexers (Prowlarr/Jackett/NZB Hydra2), VPN proxies
  (Proton/Warp), ebook/audiobook services (Shelfmark/Grimmory/Storyteller),
  and Decypharr. Covers stack health assessment, architecture, per-service
  triage, backup/restore, and a register of known-failed troubleshooting
  paths. Designed for AI consumption: teaches discovery over static
  reference to resist environment drift.
  Use when the captain asks about the Pirate media suite, its services, or its known-failed troubleshooting paths.
compatibility: opencode
metadata:
  stacks: pirate
  services: aios,decypharr,prowlarr,jackett,nzbhydra2,shelfmark,grimmory,storyteller,proton,warp
  tools: docker compose,sqlite3,restic
  profiles: all,stremio,arrs,proxy,books
  replaces: pirate-infra-mgmt, pirate-stack
---

# Pirate Stack Runbook

This is an ops runbook for AI agents. It does not hardcode live-discoverable
state (paths, volume names, IPs). Instead it teaches **how to discover** the
current environment using `docker` commands, and provides the
non-discoverable knowledge: topology relationships, failure archetypes,
triage roadmaps, and a register of known-failed troubleshooting paths.

Base path: `$HOME/firstmate/projects/pirate/` on host `primary55522`.
Run all `docker` / `docker compose` commands from that host.

For cross-stack patterns (Godoxy reverse proxy, socket-proxy, OCI Vault,
restic backup architecture), see the `docker` skill. For Godoxy-specific
routing, see the `selfhost` skill.

Deeper references in `references/`: [aios-rekey.md](references/aios-rekey.md)
(SECRET_KEY rotation re-key) and
[migration-bws.md](references/migration-bws.md) (BWS secrets-migration
runbook: render mechanics, nzbhydra2 overwrite hazard, rotation chains).

---

## 0. Stack Health Primer

Before diving into a specific service, assess overall stack health:

```bash
# What's supposed to be running? (profiles: all, stremio, arrs, proxy, books)
docker compose --profile all ps --all

# Spot unhealthy or exited containers
docker compose --profile all ps --all | grep -E "(unhealthy|exit)"

# Surface recent errors across all running services
docker compose --profile all logs --tail=10 2>/dev/null | \
  grep -E "(Error|ERROR|Fatal|WARN)"

# For services using journald driver (most pirate services):
# Fall back to journalctl when docker logs returns nothing
journalctl -u docker --grep "<service>" --since "5 min ago"

# Check expected named volumes exist
docker volume ls | grep pirate

# Verify which variables the env file defines (NAMES only, never values)
grep -v "^#" .env | grep -v "^$" | cut -d= -f1

# Check what ports are published (drift-resistant: always read from compose)
docker compose --profile all config | grep -A1 "ports:"
```

If nothing looks wrong at this level, the issue is likely application-level
(provider keys, DB state, upstream services) rather than infrastructure.

---

## 1. Stack Architecture

### 1.1 Compose Profiles

The stack uses profiles for targeted startup:

```bash
docker compose --profile all up -d        # everything
docker compose --profile stremio up -d    # aios
docker compose --profile arrs up -d       # prowlarr, jackett, nzbhydra2, decypharr
docker compose --profile proxy up -d      # proton (VPN), warp (Cloudflare)
docker compose --profile books up -d      # shelfmark, grimmory, storyteller
```

### 1.2 Proxy Topology

Services route through different proxy layers. This topology is not
obvious from compose config alone — it encodes which VPN/SOCKS5 layer
each service uses and which combination containers chain off the bases:

- **`proton`** — Gluetun VPN gateway. Base container for all `proton*` variants.
- **`warp`** — Cloudflare Warp SOCKS5 proxy. Base for all `warp*` variants.
- **`*flare`** variants (protonflare, warpflare) — add Flaresolverr for
  Cloudflare-bypass on top of the base proxy.
- **`*byparr`** variants (protonbyparr, warpbyparr) — add Flaresolverr +
  Byparr on top of the base proxy.

**To discover which proxy a service routes through:**
```bash
docker inspect <service> -f '{{json .HostConfig.NetworkMode}}'
```

The response shows either `container:<proxy>` (shares proxy's network stack)
or `service:<proxy>` (Docker DNS through the proxy service).

### 1.3 Secrets (vault-fed compose env)

Locket and the `*-init` containers are retired. Secrets flow via the
dotfiles-managed environment and the **phillias vault**: a fresh login
shell auto-loads the env, and docker compose passes the variables to
each service.

**Exception:** warp self-registers with Cloudflare on first start and
stores the registration in a named volume (`warp-secrets`). It has no
vault dependencies. Never reintroduce a warp secrets-init container: an
init-rendered secrets volume would overwrite the live registration and
break the container.

**Re-initialize / recover secrets for any service:**
1. Open a fresh login shell — the vault-fed env auto-loads.
2. From the project dir, recreate the service:
   ```bash
   docker compose up -d --force-recreate <service>
   ```
3. For proton, stop the proxy variant containers first, then recreate
   proton, then start the variants (see §2 proton failed paths).

**Cache-bust after provider-key rotation (dotfiles PR #435):** `load-keys.sh`
caches the vault fetch for 5 minutes at `~/.agents/keys/.bws-cache-<profile>.json`.
A fresh login shell opened right after a key rotation can reuse the stale
cached value, so a container recreated immediately after rotation may pick
up the old credential. After rotating a provider key, drop the cache before
opening the fresh login shell so the next shell does a live fetch:
```bash
rm -f ~/.agents/keys/.bws-cache-*.json
```

**To check which env variable NAMES a service actually received**
(never print values — they include provider credentials):
```bash
docker inspect <service> -f '{{range .Config.Env}}{{println .}}{{end}}' \
  | cut -d= -f1
```

**When a container fails with a missing or blank variable,** common
causes:
- The shell that started it predates the vault load → open a fresh
  login shell and recreate
- Variable genuinely missing → it belongs in `.env`, not in
  `compose.yaml`

Most compose environment variables live in `./.env`, fed from the
phillias vault. Secrets are never committed to git.

### 1.4 Data Storage Patterns

| Type | How to discover |
|------|----------------|
| Named volumes | `docker volume ls \| grep pirate` |
| Bind mounts | `docker inspect <service> -f '{{json .Mounts}}'` |
| SQLite DBs | Check mounts — if a `.db` file path appears, that's the DB |
| MariaDB (grimmory) | Host database via `host.docker.internal:3306` |

Config data lives in named volumes; secrets are not stored there —
they arrive via compose environment variables fed from the phillias
vault (see §1.3). App data may be on bind mounts (varies per service —
discover via inspect).

### 1.5 Startup Dependencies

Order matters during recovery:

1. **MariaDB** must be reachable before grimmory starts.
   Verify: `docker exec <mariadb-container> mariadb-admin ping`
2. **Proxy base containers** (proton, warp) must start before their chain
   variants (protonflare, protonbyparr, warpflare, warpbyparr).
3. **Secrets-bearing services** need the vault-fed env present in the
   shell that runs compose — a fresh login shell guarantees this
   (see §1.3).

After full-stack restart: wait for base containers (proton, warp, DB) to
report healthy before starting dependent services.

---

## 2. Per-Service Triage

Each service follows the same format:
- **Red flags:** Log patterns or symptoms that signal trouble
- **Health check:** Quick command to verify the service is working
- **Diagnosis roadmap:** Ordered steps to narrow down the root cause
- **Resolution paths:** Symptom → fix mappings
- **Failed paths:** What has been tried and didn't work, or known
  unsupported configurations

---

### aios (AIostreams)

**Red flags:**
- Provider key errors in logs (real-debrid, etc.)

**Health check:**
```bash
docker compose --profile stremio ps aios
# Also check: docker compose --profile stremio logs --tail=20 aios
```

**Diagnosis roadmap:**
1. Provider key errors → check which key NAMES the container received
   (never print values):
   `docker inspect aios -f '{{range .Config.Env}}{{println .}}{{end}}' | cut -d= -f1`
2. Missing/expired key → open a fresh login shell so the vault-fed env
   reloads (see §1.3), then verify again

**Resolution paths:**
- Expired/missing provider key → update it in the phillias vault, drop the
  load-keys.sh fetch cache (`rm -f ~/.agents/keys/.bws-cache-*.json`, see
  §1.3), open a fresh login shell, then
  `docker compose --profile stremio up -d --force-recreate aios`

**Failed paths:**
- (none documented yet)

---

### decypharr

**Red flags:**
- FUSE errors in logs ("Permission denied", "fusermount")
- Encrypted filesystem layer not available

**Health check:**
```bash
docker compose --profile arrs ps decypharr
# Container should show "Up" status
```

**Diagnosis roadmap:**
1. FUSE errors → verify `SYS_ADMIN` capability and `/dev/fuse` device in
   the compose service definition
2. Volume missing → `docker volume ls | grep decypharr` (expects 5 volumes)
3. Missing/blank secret at startup → fresh login shell + recreate (see §1.3)

**Resolution paths:**
- FUSE errors → ensure compose has `cap_add: SYS_ADMIN` and
  `devices: [/dev/fuse]`
- Missing/blank secret → fresh login shell, then
  `docker compose --profile arrs up -d --force-recreate decypharr`
- Missing volume → restore from backup (see §3.3)

**Failed paths:**
- Removing FUSE requirements is not possible — encrypted filesystem is
  core to decypharr's function.

---

### prowlarr

**Red flags:**
- DB corruption errors on startup ("SQL logic error", migration failures)
- Indexers not showing in UI

**Health check:**
```bash
docker compose --profile arrs ps prowlarr
# Check logs for DB errors on start
docker compose --profile arrs logs --tail=30 prowlarr
```

**Diagnosis roadmap:**
1. Startup crash → check logs for SQLite corruption messages
2. Indexer issues → check if prowlarr can reach indexers through its
   proxy layer

**Resolution paths:**
- **DB corruption:**
  1. `docker compose --profile arrs stop prowlarr`
  2. Copy latest hot backup from `prowlarr/prowlarr.db` back to the named
     volume mount path
  3. `docker compose --profile arrs start prowlarr`
  4. If that fails: restore from restic —
     `./restore.sh -a prowlarr -t "12h"`
- Missing/blank config value → fresh login shell (vault-fed env, see §1.3),
  then `docker compose --profile arrs up -d --force-recreate prowlarr`
- Downstream consumers (e.g. the AIOS Prowlarr addon) returning 401 after
  a Prowlarr API-key rotation: expected — update the stored API key in each
  consumer (AIOS dashboard → extensions) after rotating.

**Failed paths:**
- Do not attempt in-place SQLite repair on a corrupted DB. Always restore
  from hot backup or restic snapshot.

---

### jackett

**Red flags:**
- No indexers responding in UI
- Config errors in logs

**Health check:**
```bash
docker compose --profile arrs ps jackett
# Check for crash-loop (restarting status)
```

**Diagnosis roadmap:**
1. Runtime issues → verify proxy routing is correct
   (`docker inspect jackett -f '{{json .HostConfig.NetworkMode}}'`)
2. Config issues → inspect the named config volume contents

**Resolution paths:**
- Missing/blank config value → fresh login shell (see §1.3), then
  `docker compose --profile arrs up -d --force-recreate jackett`
- Proxy issues → check the base proxy container (proton or warp) is healthy

**Failed paths:**
- (none documented yet)

---

### nzbhydra2

**Red flags:**
- Not reachable via reverse proxy
- Proxy connectivity errors

**Health check:**
```bash
docker compose --profile arrs ps nzbhydra2
# Not directly exposed on a host port — verify through proxy
```

**Diagnosis roadmap:**
1. Not reachable → check service is running and Godoxy config routes to it
2. Proxy issues → verify network mode matches expected proxy chain

**Resolution paths:**
- Missing/blank config value → fresh login shell (see §1.3), then
  `docker compose --profile arrs up -d --force-recreate nzbhydra2`
- Proxy connectivity → check Godoxy routing (see `selfhost` skill)

**Failed paths:**
- Do NOT run `render_nzbhydra()` / setup.sh config write expecting a clean
  overwrite: `nzbhydra.yml` is app-managed (NZBHydra2 rewrites it in place on
  every UI change), so the static template drifts from live config. The
  2026-10 BWS migration overwrite broke live indexers and had to be restored
  from the premigration backup. Until `pirate-nzbhydra-template-complete`
  lands, restore the premigration backup after any setup.sh run, or inject
  only secret values into the live file instead of rewriting structure.

---

### shelfmark (Ebook Reader)

**Red flags:**
- Users/groups not loading

**Health check:**
```bash
docker compose --profile books ps shelfmark
```

**Diagnosis roadmap:**
1. Users not loading → check `users.db` inside the `shelfmark-secrets`
   named volume
2. Missing/blank config value → fresh login shell + recreate (see §1.3)

**Resolution paths:**
- Users/groups not loading → restore from hot backup:
  1. `docker compose --profile books stop shelfmark`
  2. Copy `shelfmark/users.db` back into the named volume mount path
  3. `docker compose --profile books start shelfmark`
- Missing/blank config value → fresh login shell, then
  `docker compose --profile books up -d --force-recreate shelfmark`

**Failed paths:**
- (none documented yet)

---

### grimmory (Comic Server)

**Red flags:**
- Healthcheck hangs (`wget` to `/api/v1/healthcheck` times out)
- Logs contain: "Connection is not available, request timed out"
- Logs contain: "DATABASE_PASSWORD variable is not set. Defaulting to blank string."
- Container shows "Up" but won't serve requests

**Health check:**
```bash
curl http://localhost:6760/api/v1/healthcheck
# Expected: {"data":{"status":"UP",...}}
```

**Diagnosis roadmap:**
1. Check `.env` has `DATABASE_PASSWORD` set — if missing, container
   recreate blanks the password (restart is fine, recreate is not)
2. Check MariaDB is reachable:
   ```bash
   docker exec <mariadb-container> mariadb-admin ping
   docker exec <mariadb-container> mariadb -u root -p -e "SHOW DATABASES;"
   ```
3. If MariaDB is reachable and password is set but healthcheck hangs →
   connection pool exhaustion

**Resolution paths:**
- **DATABASE_PASSWORD blank:** add to `.env`, then recreate:
  `docker compose --profile books up -d --force-recreate grimmory`
- **Connection pool exhaustion** (healthcheck hangs, "timed out" in logs):
  1. `docker compose --profile books restart grimmory` — clears stuck threads
  2. Verify: `curl http://localhost:6760/api/v1/healthcheck`
  3. After ~60-90s it should return UP
- **MariaDB not reachable:** check MariaDB container is running and
  `host.docker.internal:3306` resolves

**Failed paths:**
- Do NOT attempt to tune HikariCP connection pool via environment
  variables — this image does not support it.
- Do NOT set `DATABASE_PASSWORD` directly in `compose.yaml`. It MUST be
  in `.env` to survive container recreates.
- Root cause of pool exhaustion: MariaDB restart closes all HikariCP
  connections. HikariCP `maxLifetime` (1800s) > MariaDB `wait_timeout`
  (600s). The mismatch is not configurable in this image without a rebuild.

---

### storyteller (Audiobook Server)

**Red flags:**
- DB corruption or data loss
- Audiobooks not showing in UI

**Health check:**
```bash
docker compose --profile books ps storyteller
```

**Diagnosis roadmap:**
1. Data missing → check the bind mount at `./storyteller/`
2. DB issues → the SQLite DB (`storyteller.db`) is on the bind mount,
   not inside a named volume

**Resolution paths:**
- Missing/blank config value → fresh login shell, then
  `docker compose --profile books up -d --force-recreate storyteller`
- DB/data corruption → restore from restic snapshot (the data dir is on a
  bind mount, so restic captures it directly)
- DB-specific recovery → copy `storyteller.db` hot backup from backup dir

**Failed paths:**
- (none documented yet)

---

### proton (Gluetun VPN Gateway)

**Red flags:**
- gluetun status shows disconnected
- Auth errors in logs ("authentication failed")
- Dependent proxy variants (protonflare, protonbyparr) cannot reach network

**Health check:**
```bash
docker exec proton gluetun status
# Expected: running and connected
docker logs proton | tail -10
```

**Diagnosis roadmap:**
1. Check VPN connection: `docker exec proton gluetun status`
2. Check for auth errors: `docker logs proton | grep -i "auth\|error\|fail"`
3. Check Proton VPN service status (external — may be an upstream outage)

**Resolution paths:**
- Auth errors → stale VPN credentials. Open a fresh login shell so the
  vault-fed env reloads, stop the proxy variant containers, then
  `docker compose --profile proxy up -d --force-recreate proton`
  — then start the variants again (see failed paths below)
- VPN dropped but auto-reconnecting → gluetun handles this; wait 30s
- Persistent failure → check upstream Proton VPN service status

**Failed paths:**
- Do not restart proton while proxy variants depend on it. Stop variants
  first, then restart proton, then restart variants.

---

### warp (Cloudflare Warp Proxy)

**Red flags:**
- Connectivity issues from dependent services
- SOCKS5 proxy not responding
- `warp=off` in trace output

**Health check:**
```bash
docker compose --profile proxy ps warp
# Container should show "Up" status
curl -x socks5h://127.0.0.1:1080 https://www.cloudflare.com/cdn-cgi/trace
# Expect: warp=on
```

**Diagnosis roadmap:**
1. SOCKS5 not responding → verify the warp container is running and
   the `warp-secrets` volume is intact
2. Connectivity → verify dependent services can reach warp's SOCKS5 port
   (1080)
3. `warp=off` → the registration in the `warp-secrets` volume may be stale;
   stop warp, remove the volume, and restart to trigger fresh self-registration

**Resolution paths:**
- Stale registration → `docker volume rm pirate_warp-secrets` then
  `docker compose --profile proxy up -d --force-recreate warp` (warp
  self-registers on a fresh start)
- Connectivity issues → check the proxy chain: dependent services use
  `network_mode: service:warp` or `container:warp`

**Failed paths:**
- Never reintroduce a warp secrets-init container. Warp self-registers;
  an init-rendered secrets volume would overwrite the live registration
  and break the container.
- Degraded masque tunnel: dependent services show HTTPS stalls while HTTP
  still flows (socks5 proxy up, TLS requests hang). Do not debug the
  dependent service — `docker restart warp` heals it in ~25s.

---

## 3. Backup & Restore

All scripts live at `$HOME/firstmate/projects/pirate/` on host `primary55522`.

### 3.1 Database Backups (`db-backup.sh`)

Hot-copies SQLite databases using `sqlite3 .backup` for consistent
snapshots without downtime:

```bash
./db-backup.sh
```

**Coverage:**
- **Covers:** aios, prowlarr, shelfmark, storyteller (SQLite)
- **Not covered:** grimmory (MariaDB — manual `mariadb-dump` required),
  decypharr / nzbhydra2 / jackett (non-SQLite — volume export only)

### 3.2 Restic Backups (`restic-backup.sh`)

Full infrastructure backup to S3-compatible storage:

```bash
./restic-backup.sh
```

Scheduled via crontab: `0 3 * * *`

**Pipeline:**
1. Run `db-backup.sh` for SQLite hot backups
2. Export all named volumes to `.volume-exports/*.tar.gz`
3. Restic backup — app directories + `.volume-exports/`
4. `restic forget --prune` — retention: 7 daily, 4 weekly, 12 monthly

Volume exports directory: `./.volume-exports/` (permissions 700,
in `.gitignore`).

Restic credentials in `.restic-env` (permissions 600, not in git).

### 3.3 Restore (`restore.sh`)

```bash
# Dry run (preview only, no changes)
./restore.sh -a <app> -t "6h" -n

# Restore a single app
./restore.sh -a prowlarr -t "24h"

# Restore everything to last week
./restore.sh -a all -t "1w"

# Restore to a specific timestamp
./restore.sh -a all -t "2026-06-05 14:00:00"
```

**Before restoring:** verify the snapshot exists first with `-n` (dry-run).

**Restore process:**
1. Stop affected services (or all if `-a all`)
2. `restic restore` the requested paths
3. Restore named volumes from `.volume-exports/` tarballs
   (app-aware filtering)
4. Overwrite live DB files from hot backups
5. Start services

### 3.4 On Failure

If a named volume export fails during backup:
```bash
# Test manually
docker run --rm -v pirate_<volume>:/source:ro alpine tar tzf - /source
```

If the volume doesn't exist (was removed), the script skips it
gracefully. Recover it from a restic snapshot with `./restore.sh`
(see §3.3) — the retired init containers no longer recreate volumes.

---

## 4. Migration Notes

See also `MIGRATION.md` in this directory — a historical record of the
retired locket-init/bws-init era, kept for context only (its paths and
procedures predate the firstmate migration). The current secret flow is
§1.3: dotfiles + phillias vault, no init containers.

### 4.1 Legacy Data Volumes

Stale named volumes from earlier compose revisions:

- `pirate_prowlarr_data` (replaced by `pirate_prowlarr-secrets`)
- `pirate_nzbhydra2_data` (replaced by `pirate_nzbhydra2-secrets`)
- `pirate_jackett_data` (replaced by `pirate_jackett-secrets`)

Do NOT remove these until you have verified the replacement
`*-secrets` volumes contain all needed data:
```bash
# Compare contents before removing
docker run --rm -v pirate_prowlarr_data:/old:ro alpine ls -la /old
docker run --rm -v pirate_prowlarr-secrets:/new:ro alpine ls -la /new
```

Only remove after verification:
```bash
docker volume rm pirate_prowlarr_data \
  pirate_nzbhydra2_data \
  pirate_jackett_data
```

---

## 5. Failed-Path Register

This section documents troubleshooting paths that have been tried and
failed, or configurations known to be unsupported. Future agents should
check here before exploring these paths to avoid wasted effort.

| Service | Failed path | Reason |
|---------|-------------|--------|
| grimmory | Tuning HikariCP via env vars | Not supported by this container image. Requires app rebuild or external config file. |
| grimmory | Setting DATABASE_PASSWORD in compose.yaml | Must be in `.env` — compose values don't survive `--force-recreate` during config drift. |
| grimmory | Fixing pool exhaustion without restart | Stuck Tomcat threads cannot be cleared without container restart. No graceful drain path. |
| prowlarr | In-place SQLite repair | Always restore from hot backup or restic. In-place repair has a history of making corruption worse. |
| decypharr | Removing FUSE/SYS_ADMIN requirements | Encrypted filesystem layer is fundamental to decypharr's function. |
| proxy | Starting proxy variants before base containers | protonflare/protonbyparr need proton up first. warpflare/warpbyparr need warp up first. |
| general | Filesystem-level copy on live SQLite DBs | Use `sqlite3 .backup` (as `db-backup.sh` does). cp on a live DB produces inconsistent snapshots. |
| general | Removing legacy `*-data` volumes before verification | Always compare contents with replacement `*-secrets` volumes first. Data loss risk. |
| general | Reintroducing locket/bws `*-init` containers | Retired — secrets flow via dotfiles + phillias vault into compose env (§1.3). Recover with a fresh login shell + `--force-recreate`. |
