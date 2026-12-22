# CF AI Gateway Dynamic Routes — Management Skill

Manage Cloudflare AI Gateway dynamic routes, custom providers, versions, and deployments via the REST API. Use when creating, modifying, inspecting, or debugging dynamic routes on the `opencode` gateway (or any AI Gateway). Covers the route-element URL contract, error handling constraints, and the 200-wrapped-error false-success trap that caused the 2026-10-24 TUI hang.

## Account + gateway constants

```
CF_ACCOUNT=a7fa198dd5b359a187c671064fe6b36e
GATEWAY=opencode
CF_API=https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai-gateway
```

## Auth

Use the **CF AI Gateway token** (`CF_AI_GATEWAY_TOKEN` env var, resolved from BWS phillias via `~/.agents/keys/load-keys.sh`). This token covers both the `/ai-gateway/*` management API and the gateway inference plane.

```
Authorization: Bearer ${CF_AI_GATEWAY_TOKEN}
```

Do NOT use `~/.agents/keys/.cloudflare-key` (stale, Sep 2, dead) or `~/.agents/keys/.cf-ai-gw-token` (stale, Sep 6, dead). These caused a 9-day monitoring blind spot (Oct 15–24, 2026).

## REST API — routes

### List routes
```
GET ${CF_API}/gateways/${GATEWAY}/routes?per_page=100
→ data.routes[]  (id, name, modified_at)
```

### Route detail (current version data)
```
GET ${CF_API}/gateways/${GATEWAY}/routes/{route_id}
→ result.version.data[]  (element array)
```

### Version history
```
GET ${CF_API}/gateways/${GATEWAY}/routes/{route_id}/versions
→ data.versions[]  (version_id, active, created_at, data[])
```
NOTE: NO query params allowed on this endpoint — `?per_page` causes 400 "Unrecognized key(s): 'query'".

### Create a new version (the ONLY way to change route data)
```
POST ${CF_API}/gateways/${GATEWAY}/routes/{route_id}/versions
Body: {"elements": [...]}
→ data.version_id, data.active (false)
```
PATCH /routes/{id} only updates metadata (name, modified_at); version data is immutable.

### Activate a version (deploy)
```
POST ${CF_API}/gateways/${GATEWAY}/routes/{route_id}/deployments
Body: {"version_id": "{new_version_id}"}
→ creates deployment + activates version
```

### List deployments
```
GET ${CF_API}/gateways/${GATEWAY}/routes/{route_id}/deployments
→ data.deployments[]  (version_id, deployment_id, created_at)
```

## REST API — custom providers

### List
```
GET ${CF_API}/custom-providers
→ result[]  (provider_id, name, base_url, enable, auth_token_name)
```
NOTE: response key is `result[]`, NOT `providers[]` or `data.providers[]`.

### Detail / Create / Update / Delete
```
GET    ${CF_API}/custom-providers/{provider_id}
POST   ${CF_API}/custom-providers           Body: {name, base_url, auth_token_name, ...}
PATCH  ${CF_API}/custom-providers/{id}       Body: {base_url, ...}
DELETE ${CF_API}/custom-providers/{id}
```

## Route element schema

Model elements support ONLY:
```json
{
  "id": "r1",
  "type": "model",
  "provider": "custom-nvidia-nim",
  "model": "z-ai/glm-5.3",
  "timeout": 30000,
  "retries": 1,
  "outputs": {
    "success": {"step": "end"},
    "fallback": {"step": "r2"}
  }
}
```

- `timeout`: milliseconds to first byte (per-element). Max 60000 recommended for reasoning models.
- `retries`: integer, max 5. Retries on timeout/connection error, NOT on HTTP error codes.
- `outputs.success` → END or next element id. `outputs.fallback` → next element id.
- NO `retry_on_errors`, `retry_status_codes`, `success_status_codes`.
- NO response body inspection.
- Conditional elements evaluate REQUEST parameters only (headers, metadata), not response data.

## Custom-provider URL contract — CRITICAL

`base_url` = root domain or domain + fixed prefix ONLY. The gateway appends the request path literally:
```
upstream = {base_url}/{provider-path}
```

Two invocation paths, different path appends:

| Path | Used by | Appends to base_url |
|---|---|---|
| Provider-specific: `.../custom-{slug}/{path}` | opencode.json providers, direct curl | Whatever you put in `{path}` |
| Unified API: `/compat/chat/completions`, model `custom-{slug}/{model}` | **Route elements**, SDK unified calls | Canonical `/v1/chat/completions` (hardcoded) |

Docs: *"The Unified API only supports the /chat/completions path and cannot route to custom API paths."*

### The false-success trap

If a provider returns an error body **wrapped in HTTP 200** (e.g. Z.AI Spring Boot `{"code":500,"msg":"404 NOT_FOUND"}` in a 200 response), the gateway's `success` edge fires (ANY 200 = success) → route short-circuits to END with an error body → opencode receives non-SSE JSON → instant empty completion → **infinite 1/sec empty step loop** (session hangs with blank screen, 0 tokens, `reason:"unknown"`).

This is undetectable within the dynamic routing syntax — there is no body inspection, no status-code matching. The only defense is `timeout` + `retries` + `fallback` ensuring the cascade continues if the element doesn't produce a real streaming response.

### Non-standard-path providers CANNOT be route elements

Providers whose endpoint path is NOT `/v1/chat/completions` (or `/chat/completions`) cannot be invoked via the unified API. Example: Z.AI Coding Plan endpoint is `{base}/paas/v4/chat/completions` — non-standard. No `base_url` setting makes the canonical append produce the correct upstream URL. Any attempt yields 404-in-200 = false success = hang.

Workaround: deploy a Worker proxy that translates `/v1/chat/completions` → the provider's real path, and set `base_url` to the Worker URL.

## Debugging techniques

### Probe a route
```bash
curl -sS -D /tmp/h -o /tmp/b \
  -H "Authorization: Bearer ${CF_AI_GATEWAY_TOKEN}" \
  -H "Content-Type: application/json" \
  "https://gateway.ai.cloudflare.com/v1/${CF_ACCOUNT}/${GATEWAY}/compat/chat/completions" \
  -d "{\"model\":\"dynamic/TUI\",\"messages\":[{\"role\":\"user\",\"content\":\"say $RANDOM\"}],\"max_tokens\":8}"
```
- Use `$RANDOM` or random content to **cache-bust** — the gateway caches identical prompts (cf-aig-cache-status: HIT returns in <1s, masking real upstream behavior).
- Check response headers: `cf-aig-provider`, `cf-aig-model`, `cf-aig-step`, `cf-aig-cache-status`, `cf-aig-hop-by-hop-status`, `cf-aig-status`.
- `cf-aig-step: 0` = first element tried; higher = fell through.

### Probe a custom provider (provider-specific endpoint)
```bash
curl -sS -o /tmp/b -w '%{http_code} %{time_total}s\n' \
  -H "Authorization: Bearer ${CF_AI_GATEWAY_TOKEN}" \
  -H "Content-Type: application/json" \
  "https://gateway.ai.cloudflare.com/v1/${CF_ACCOUNT}/${GATEWAY}/custom-{slug}/{path}/chat/completions" \
  -d '{"model":"{model}","messages":[{"role":"user","content":"hi"}],"max_tokens":4}'
```

### Diagnose 200-wrapped errors
If response is HTTP 200 but body is JSON error (not SSE stream):
- Check body for provider error format (e.g. `{"code":500,"msg":"404 NOT_FOUND","success":false}` = Z.AI Spring Boot).
- Z.AI Spring Boot 404 bodies report servlet `path` relative to context root — compare against expected full path to see what the gateway appended.
- Fast 404-in-200 (<1s) = upstream rejected path. Slow real error (3-4s) = upstream processed request (path exists, auth/model issue).

### Diagnose hanging sessions
- `opencode.log`: grep for `ProviderHeaderTimeoutError: Provider response headers timed out after 300000ms` (gateway accepts request, sends no headers for 300s).
- `opencode.db` part.data: look for step-finish with `reason:"unknown"`, 0 tokens, ~1s intervals = empty completion loop.
- `~/.local/state/opencode-fleet/wake.log`: rapid `session.status` flapping = stuck session.

## Reference files

| File | Content |
|---|---|
| `references/known-providers.md` | Provider-specific path quirks (Z.AI, NIM, etc.) — load when debugging a specific provider |
| `references/incident-2026-10-24.md` | Full postmortem of the TUI hang incident — load for pattern matching |

## Related skills

- `cloudflare` — product discovery (find the right CF product)
- `provider-catalog` — fleet provider/model catalog, routing topology docs
- `opencode-config` — opencode.json provider configuration, fallback chains
