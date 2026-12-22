---
description: Selfhost/pirate service internals that only surface in narrow work - load when configuring pirate AIOS StremThru, working on godoxy TLS certs or rendered godoxy configs, or touching the kalione selfhost migration.
---

# Selfhost service cheatsheet

Stowed from the primary home's fleet learnings. Each entry keeps its original wording.

## Pirate AIOS StremThru (load when configuring AIOS StremThru)

- Pirate AIOS StremThru: main var is `BUILTIN_STREMTHRU_URL` (not `STREMTHRU_BASE_*`), config at `templates/AIOS.env`. Elfhosted bundle: set `STREMTHRU_PROXY_AUTH=user:pass` via ElfBot → same creds in AIOS configure proxy section. External StremThru: `FORCE_PROXY_ID=stremthru` + `FORCE_PROXY_URL` + `FORCE_PROXY_PUBLIC_URL`.

## godoxy TLS certs (load when working on godoxy cert/domain config)

- godoxy multi-domain cert support (v0.31.4 verified from source): `domains:` is a SAN list on the main cert; `extra:` blocks hold additional per-cert configs each with own provider/token; SNI-based selection; extras inherit main provider options. Primary can serve *.phillias.us on the *.phillias.cc cert today (tested 401 locally). Migration plan posted on selfhost#148.

## kalione selfhost migration (load when touching kalione)

- kalione host: user phillias, home /home/phillias. Mesh-direct SSH: ssh -i ~/.ssh/chezmoi-deploy-key phillias@100.96.0.3. Selfhost on kalione = OLD generation setup.sh; plaintext strip + Wave 2 gated on captain-led kalione migration.
