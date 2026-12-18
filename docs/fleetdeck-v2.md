# fleetdeck v2 fleet push wiring

The fleetdeck v2 board is the Access-gated browser surface at
[`https://fleetdeck-v2.phillias.cc`](https://fleetdeck-v2.phillias.cc). Fleet
nodes post machine observations to the Worker ingest endpoint at
`https://fleetdeck-v2.phillias.workers.dev/ingest`; the machine endpoint uses
the `workers.dev` hostname so it does not follow the board's browser Access
redirect.

## Fleet node timer

`fleetdeck-push.timer` is a systemd user timer shipped beside `mesh-ddns`. It
runs two minutes after boot and every five minutes thereafter, with
`Persistent=true`. The service invokes the merged fleetdeck `push-agent.sh`
semantics through the installed `fleetdeck-push-agent.sh`:

- loopback self-check at `127.0.0.1:4096/healthz`;
- one probe for each other fleet node at `<node>.mesh:4096/healthz`, using a
  `FLEET_MESH_IP_<NODE>` override when supplied;
- root filesystem free percentage and free KiB (`ok` at 20%+, `warn` at 10%+,
  otherwise `fail`); and
- optional issue links from `FLEETDECK_ISSUES_JSON`.

The resulting schema-versioned JSON blob is POSTed as one observation to
`/ingest`. It contains `node`, `observed_at`, `self.serve`, `self.disk`,
`peers`, and `issues`.

## Secret and configuration boundaries

The non-secret Worker URL and node identity render from `.chezmoidata/fleet.toml`
into `~/.config/fleetdeck/fleetdeck.env`. The bearer value is never in the
repo, unit, or env template. `fleetdeck-push.service` runs through the existing
`~/.config/opencode/scripts/bws-exec.sh`, which sources
`~/.agents/keys/load-keys.sh`; the env-shaped BWS key is
`FLEETDECK_INGEST_TOKEN` in the `phillias` project.

Do not run `chezmoi apply` from a worktree. After merge, apply the dotfiles
through the guarded fleet rollout; the fleetdeck post-apply hook enables
`fleetdeck-push.timer` on each node without changing `mesh-ddns`.
