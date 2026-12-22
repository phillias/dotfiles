# Known Provider Path Quirks

Providers with non-standard API paths that affect dynamic-route eligibility.

> **STATUS 2026-10-25:** both `custom-zai-coding` and `custom-zai-standard`
> were **deleted from the CF account** after the false-success incident. Z.AI
> GLM is reached via the **Vercel indirection**: CF rung `custom-vercel` →
> `router/tui` (GLM-only: zai/glm-5.3-flash) / `router/high` (heads
> zai/glm-5.3). Entries below are retained as path-quirk reference.

## Z.AI Coding Plan (custom-zai-coding — DELETED)

| Property | Value |
|---|---|
| base_url | `https://api.z.ai/api/coding/` |
| Real endpoint | `https://api.z.ai/api/coding/paas/v4/chat/completions` |
| Path type | **Non-standard** (`/paas/v4/chat/completions`) |
| Route element eligible? | **NO** — unified API/route elements append canonical `/chat/completions`, producing 404-in-200 (false success = the Oct 24 hang). A custom provider is route-safe ONLY when `base_url + /chat/completions` is a real upstream path (that's why every working provider keeps `/v1` inside base_url) |
| Provider-specific endpoint | `.../custom-zai-coding/paas/v4/chat/completions` ✓ WORKED (2.2s) — the only valid invocation form |
| Spring context | `/api/coding/paas` |
| Spring servlet | `/v4/chat/completions` |
| Auth | Z.AI API key (stored in gateway BYOK) |
| Models | glm-5.3, glm-5.3-flash (reasoning models — need higher timeout) |

404 body format: `{"code":500,"msg":"404 NOT_FOUND","success":false}` wrapped in HTTP 200.

## Z.AI Standard (custom-zai-standard — DELETED)

| Property | Value |
|---|---|
| base_url | `https://api.z.ai/api/` |
| Known paths | `/api/v1/chat/completions` (403 model_access_denied), `/api/paas/v4/chat/completions` (400 Unknown Model) |
| Route element eligible? | **UNKNOWN** — unified API returned 404-in-200 (0.4s); provider-specific `/v1/chat/completions` reached Z.AI (3.98s, real 403). Discrepancy unresolved — possible causes: unified API path construction, model name prefix stripping, or auth header differences. |
| Needs investigation | Model name format, auth scope, unified API path append behavior |

## nvidia-nim (custom-nvidia-nim)

| Property | Value |
|---|---|
| base_url | `https://integrate.api.nvidia.com/v1` |
| Path type | Standard (`/v1/chat/completions`) |
| Route element eligible? | **YES** |
| Quirk | Free tier ~40 RPM account-wide shared across ALL NIM route nodes. Under fleet load → 429 → fall-through. |
| Models | z-ai/glm-5.3 (reasoning, ~20s for 4 tokens) |

## commandcode (custom-commandcode)

| Property | Value |
|---|---|
| base_url | `https://api.commandcode.com/provider/v1` |
| Path type | Standard (with fixed prefix) |
| Route element eligible? | **YES** |
| Quirk | Credits exhausted since 2026-10-06 → 400 fall-through |

## phoenixgrove (custom-phoenixgrove)

| Property | Value |
|---|---|
| base_url | `https://api.phoenixgrove.ai/v1` |
| Path type | Standard |
| Route element eligible? | **YES** |
| Quirk | Credits exhausted since 2026-10-06 → 400 fall-through |

## openrouter (custom-openrouter)

| Property | Value |
|---|---|
| base_url | `https://openrouter.ai/api/v1` |
| Path type | Standard |
| Route element eligible? | **YES** |
| Quirk | PAYG, reliable. Good tail rung. |

## vercel (custom-vercel)

| Property | Value |
|---|---|
| base_url | `https://ai-gateway.vercel.sh/v1` |
| Path type | Standard (OpenAI-compatible) |
| Route element eligible? | **YES** ✓ (verified 2026-10-25) |
| Auth | BYOK — Vercel AI_GATEWAY_API_KEY (vck_ prefix) stored in gateway |
| Models | `router/tui`, `router/high` (router-kind virtual models) |
| Quirk | Each virtual model is a whole sub-route as a single rung; Vercel does real provider failover (no 200-wrapped-error trap). `router/tui` is **GLM-only** since 2026-10-25 (captain order): `zai/glm-5.3-flash` sole fallback model (glm-5.3 reserved for `router/high`, which leads with it). All Vercel models are PAYG credits — no subscription lanes. |
| Credits | $42.53 remaining (as of 2026-10-25) |
| Unified API test | `custom-vercel/router/tui` → HTTP 200 in 2.8s, served zai/glm-5.3 ✓ |
| Role in TUI route | Rung 7 (second-to-last), timeout 60000, retries 2, fallback→openrouter rung 8 (the final PAYG tail). |
| Role in high route | Rung m8 (second-to-last, replaced dead zai-coding rung), timeout 60000, retries 2, fallback→openrouter z-ai/glm-5.3 tail. Version `a7bc6428`. |
