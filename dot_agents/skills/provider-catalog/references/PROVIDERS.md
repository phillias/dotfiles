# Provider & Model Catalog (agent-agnostic)

Shared reference for every agent that routes through Cloudflare AI Gateway `opencode` (BYOK). Per-agent chain design lives in that agent's config, not here. Live quota: use `quota-axi`.

## Chain preference (captain's standing directive — superseded 2026-09-01)

The historical "Lead PGS free band → paid-first through zen → go → GOAT → Z.AI → CF → OpenRouter → Zen → free tail" directive is **superseded for interactive chains** as of 2026-09-01 (decision A v5). The live ladders per agent live in each agent's own config:

- Opencode interactive chains — `~/.config/opencode/opencode.json` provider ladder (owner). Utility routing uses the gateway cascading GLM ladder; specialized agents/categories keep pinned chains.
- Pi default chain — `~/.pi/fallback-chains.json` → `default` key (added 2026-09-01). Same GLM-5.1 ladder; activates via `fallback/default` model string.
- Pi GATE chain — `~/.pi/fallback-chains.json` → `gate` key. Live chain order is owned by that file itself (chezmoi source `private_dot_pi/fallback-chains.json.tmpl`); no Vercel rungs since the 2026-11-06 divestment, and the `default` chain's trailing `vercel/router/tui` rung was retired 2026-11-09 (dotfiles #599) — the fleet now carries zero Vercel rungs in pi chains and CF dynamic routes. (Historical: 2026-10-10 captain re-head, after three document-step no-text strikes under the nemotron-effective pr-gate head; the longcat-2.5-preview-free head was removed via dotfiles PR #392 — longcat is light-work/scout-class ONLY, never a JSON-bearing pipeline role). The 2026-10-04 glm-5.2:free dual-chain head and the 2026-10-06 upstream death of that lane are superseded by the 2026-10-10 re-head. Chain semantics/history live in the Gate chain section; the 2026-09-01 gate-chain v4 record was superseded when the openrouter `:free` trio was removed after no-mistakes run deaths — that lane class is documented in the pr-gate entry.

Reasoning effort stays low for targeted, well-understood work (e.g. no-mistakes review/fix steps); high reasoning is reserved for ambiguous investigation or design.

**no-mistakes configuration (deterministic):** the global agent is set to `codex` in `~/.no-mistakes/config.yaml` (tracked here as `dot_no-mistakes/config.yaml`). Generic steps use `agent_config.codex.model: gpt-5.6-luna`, while the reviewer rides `review_agents.reviewer` on the `claude` harness with model `sonnet` (the claude CLI alias) and the fixer rides `review_agents.fixer.agent: antigravity` with model `gemini-4-neon` pinned via `agent_args_override.antigravity` (the `gemini` agent name is invalid on no-mistakes v1.84.0; `antigravity` is the Gemini CLI adapter). All models are direct models, not chains. The pin for the reviewer model moved out of `agent_args_override` on 2026-09-14: native argv always wins over the same knob, which previously nullified the reviewer pin (see the config's prose).

## Cheapest-qualified-lane dispatch rule (spawn selection)

- **Rule:** when a dispatch resolves to multiple *qualified* lanes — lanes that
  meet the task's reasoning-class, capability, and runway gates — prefer the
  cheapest qualified lane, ranked by blended tokens-per-dollar from the current
  catalog snapshot (`models.snapshot.json` in this skill; per-provider rates in
  `PROVIDERS.md` — never duplicated elsewhere).
- **Scope:** applies to dispatch-time selection among eligible lanes
  (unbound sessions and utility classes). Pinned classes keep their pins;
  cheapest-qualified never downgrades a reasoning-class requirement.
- **Relationship to the fallback ladder:** this rule picks the lane *before*
  work starts; the fallback ladder is reactive, stepping only after the active
  lane fails or exhausts. A cheapest-lane choice does not reorder the ladder.

## Gateway routing (BYOK)

All baseUrls sit under `https://gateway.ai.cloudflare.com/v1/a7fa198dd5b359a187c671064fe6b36e/opencode/…` with header `cf-aig-gateway-id: opencode` and the gateway token.

**Token:** `$CF_AI_GATEWAY_TOKEN` (exported by `~/.agents/keys/load-keys.sh` from the phillias bws vault — env-shaped vault key `CF_AI_GATEWAY_TOKEN`; since Wave A2 2026-10-27, direct shell-less harvesters use the retired age copy `~/.agents/keys/retired/phillias/.cf-ai-gw.age` only when the bws fetch fails, while the daemon login-env loader never touches age and uses only its <=24h vault cache). The token covers both the `/ai/*` (Workers AI REST) and `/ai-gateway/*` planes. BYOK upstream keys live in the gateway dashboard (alias `default`); clients authenticate with the gateway token only, which the gateway does not forward upstream.

| Provider | URL segment | Notes |
|---|---|---|
| opencode-zen | `custom-opencode-zen/v1` | primary quality (big-pickle) + free tier; free tier gated to in-app use (see § "OpenCode zen free-tier client gating") |
| opencode-go | `custom-opencode-go/v1` | subsidized pool (kimi-k2.6, deepseek-v4-flash). **Session-gated 2026-09-08**: requests require a per-conversation `x-opencode-session` header; a static config header cannot satisfy it. Direct-client use only (opencode/pi send it natively) — EXCLUDES opencode-go models from gateway dynamic routes and any static-header custom-provider hop. Clean 400 `MissingSessionID` otherwise. |
| commandcode | `custom-commandcode/v1` | GOAT paid pool (Kimi-K2.6, DS-V4-Flash) |
| zai-coding | `custom-zai-coding/paas/v4` | Z.AI Coding Plan Lite; client path `/paas/v4` over route base `https://api.z.ai/api/coding` (2026-10-24 repair); plan serves glm-5.3 + glm-5.3-flash only |
| zai-std | `custom-zai-std/paas/v4` | Z.AI Standard API (pay-as-you-go); route pending creation — provider block present but disabled in opencode until the route exists |
| phoenixgrove | `custom-phoenixgrove/v1` | GLM-5.3-flash, deepseek-v4-flash |
| openrouter | `openrouter/v1` | native passthrough slug, **NOT `custom-`** |
| cloudflare | `custom-cloudflare/v1` | @cf lane (Workers AI, free tier) |
| abliteration-ai | `custom-abliteration-ai/v1` | unrestricted reasoning models (abliterated-model, abliterated-model-large) |

**URL version-segment rule:** the gateway strips a trailing version-like segment from the custom provider's `base_url` before appending the request path; carrying the version in the request URL restores correctness.

## Provider roles

| Provider | Role | Cost |
|---|---|---|
| opencode-zen | primary quality (big-pickle) + free tier | free ~200/day / paid |
| opencode-go | subsidized pool | $5 first mo → $10/mo |
| commandcode (GOAT) | paid pool | $10/mo → usage |
| zai-coding | Z.AI Coding Plan Lite, credits-based (2000/5h + 10000/wk) | $151.20/yr |
| phoenixgrove | GLM-5.3 exclusive band, free + paid tiers | $4–$195/mo / $5+ per-token |
| cloudflare | Workers AI @cf lane, free tier | $0 |
| openrouter | GLM-5 overflow + free ladder | $0 / pay |
| typesafe-ai | System One evaluation (Jev) — fast structured decisions | $0.042/MTok input, output free |
| abliteration-ai | unrestricted reasoning models | $1–$3/MTok input, $3–$5/MTok output |
| tsfm-ai | Hosted time-series foundation models (54 models, 16 families) — not a chat provider | $0.00025/forecast (flat) |

## Model ids

Model ids are the upstream API model names sent through the gateway verbatim — never rename them. Display names may carry a `· CF GW` marker (pi), but pi's picker shows `id [provider]` regardless.

## TypeSafe Jev (System One evaluation model)

**Provider:** `typesafe-ai` — native provider for Jev evaluation model

**Access (2026-11-04):**
- Direct API: `POST https://api.typesafe.ai/v1/systemone` with `TYPESAFE_API_KEY` — GA; waitlist removed 2026-09-20
- Vercel AI Gateway: Model IDs `typesafe-ai/jev|jev-1.13.0|jev-1.14.0` with `AI_GATEWAY_API_KEY`; decision generation via `POST https://ai-gateway.vercel.sh/v1/decisions` with `{model, input, questions}` (chat/completions rejects Jev with "decision model" error — verified 2026-11-04)
- OpenRouter: `POST https://openrouter.ai/api/alpha/decisions`, model `typesafe/jev-1.13` — live-verified 2026-11-04 (309-token probe cost $0.000012978 = exact native rate passthrough); alpha endpoints are experimental
- CF AI Gateway: Custom provider (dashboard BYOK setup, base URL `api.typesafe.ai/v1`)

**Pricing:** $0.042/MTok input, output free (too cheap to meter)

**Model IDs:**
- `jev-latest` — stable alias, currently → `jev-1.14.0`
- `jev-preview` — preview builds (currently also → `jev-1.14.0`; no preview build available)
- `jev-1.14.0` — released 2026-10-14 (multilingual gains; experimental image input, Box questions, 262K long-context mode — same price)
- `jev-1.13.0` — original GA release, still served (60-day deprecation-warning policy)

**Status (2026-11-04):** Direct TypeSafe API GA. All lanes serve the same native price; Jev is the only System One model (no cheaper sibling exists in the family). Jev 1.13→1.14 price unchanged.

**Capabilities:**
- Question types: Choice (pick from list, up to 255 options), Score (rubric), Noul/Boolean (probability); Box (bounding box) + image input experimental on 1.14
- Parallel evaluation: all questions in single call
- Calibrated confidence: probability distributions match outcomes (RLCD training)
- Speed: 70–500ms end-to-end, ~100ms typical
- Context (1.14): 64K per-request / 32K per-question (1.13: 32K); experimental long-context mode 262K (same price, slower)

**Limitations:**
- Cannot generate prose, code, or explanations
- Output is strictly structured (cannot invent values outside schema)
- No image input on 1.13 (experimental PNG/JPEG on 1.14 via assets map)
- No chat interface
- Non-deterministic content: same input can yield different probabilities between runs (format is deterministic)

**Use cases:**
- Task routing and classification
- Finding triage (severity, auto-fixable, needs-human)
- Mention classification (spam, mention_type, safe_to_reply)
- Escalation decisions (genuinely_ambiguous, blast_radius)
- Guardrail verification (policy violations, jailbreak detection)
- Model selection routing (reasoning needed, profile fit)

**Integration pattern (cascade):**
```
Jev (fast, cheap) → Classify/route
   ↓ (low confidence cases)
Frontier model (slow, expensive) → Handle ambiguous cases
   ↓ (needs prose)
LLM (text generation) → Write output
```

**Example request (direct API):**
```bash
curl -X POST https://api.typesafe.ai/v1/systemone \
  -H "Authorization: Bearer $TYPESAFE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "jev-latest",
    "state": "The support agent issued a full refund to the customer.",
    "questions": {
      "refunded": { "type": "boolean", "instructions": "Was a refund issued?" },
      "severity": { "type": "choice", "instructions": "Severity level",
        "criteria": { "critical": "Breaks build/tests", "warning": "Style/best-practice", "info": "Nitpick" }},
      "needs_human": { "type": "boolean", "instructions": "Requires human judgment?" }
    }
  }'
```

**Response structure:**
```json
{
  "model": "jev-1.13.0",
  "answers": {
    "refunded": { "type": "boolean", "noul": 0.99 },
    "severity": { "type": "choice", "choice": "warning", "confidence": 0.95 },
    "needs_human": { "type": "boolean", "noul": 0.12 }
  }
}
```

## Abliteration AI — unrestricted reasoning models (2026-09-18)

**Provider:** `abliteration-ai` — native provider for unrestricted reasoning models

**Access:**
- Direct API: `POST https://api.abliteration.ai/v1/chat/completions` with `ABLITERATION_API_KEY` (starts with `ak_`)
- CF AI Gateway: Custom provider (dashboard BYOK setup, base URL `api.abliteration.ai/v1`)
- OpenAI SDK compatible: Set `baseURL: "https://api.abliteration.ai/v1"`

**Model IDs:**
- `abliterated-model` — general-purpose, multimodal (text + image), 256K context, bf16 quantization
- `abliterated-model-large` — frontier-scale reasoning, text-only, 1M context, fp8 quantization
- `abliterated-model-large-v2` — updated large variant (2026-09-18), same specs as large

**Pricing:**
- `abliterated-model`: $1/MTok input, $3/MTok output, $0.10/MTok cached read
- `abliterated-model-large`: $3/MTok input, $5/MTok output, $0.30/MTok cached read
- Same pricing for `abliterated-model-large-v2`

**Context & Limits:**
| Model | Context | Max Output | Modalities |
|---|---|---|---|
| `abliterated-model` | 262,144 | 262,134 | text, image |
| `abliterated-model-large` | 1,000,000 | 999,990 | text |
| `abliterated-model-large-v2` | 1,000,000 | 999,990 | text |

**Supported Features:**
- Tools (function calling)
- JSON mode & structured outputs
- Logprobs
- Web search
- Reasoning tokens
- Streaming (SSE)
- Prompt caching

**Sampling Parameters:**
- `temperature`: 0–2 (large: 0–1)
- `top_p`: 0–1
- `top_k`, `min_p`: supported
- `frequency_penalty`, `presence_penalty`, `repetition_penalty`
- `stop`, `seed`, `max_tokens`, `logit_bias`

**Status (2026-09-18):** Live API with immediate access via API key. Credit-based billing with remaining_credits field in response.

**Use Cases:**
- Hard reasoning workloads requiring frontier-scale compute
- Evaluation tasks needing 1M context
- Multimodal inference (abliterated-model only)
- Scenarios requiring unrestricted model behavior

**Example request:**
```bash
curl https://api.abliteration.ai/v1/chat/completions \
  -H "Authorization: Bearer $ABLITERATION_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "abliterated-model",
    "messages": [{"role": "user", "content": "Explain quantum computing in one sentence"}],
    "max_tokens": 128,
    "temperature": 0.7
  }'
```

**Response structure:**
```json
{
  "id": "chatcmpl-abc123",
  "object": "chat.completion",
  "created": 1781324687,
  "model": "abliterated-model",
  "choices": [{
    "index": 0,
    "message": {
      "role": "assistant",
      "content": "Quantum computing leverages superposition and entanglement..."
    },
    "finish_reason": "stop"
  }],
  "usage": {
    "prompt_tokens": 12,
    "completion_tokens": 28,
    "total_tokens": 40
  },
  "remaining_credits": 48,
  "estimated_credits_used": 1,
  "estimated_cost_usd": 0.000105
}
```

## TSFM.ai — Time Series Foundation Model inference (2026-09-18)

**Provider:** `tsfm-ai` — hosted inference for 54 time-series foundation models across 16 families.

**Not a chat/completions provider** — TSFM.ai serves a dedicated `/v1/forecast` endpoint for zero-shot time-series forecasting. It does NOT route through the CF AI Gateway (different API shape). Use directly.

**Access:**
- Endpoint: `POST https://api.tsfm.ai/v1/forecast`
- Auth: `Bearer $TSFM_API_KEY` (key exported by `load-keys.sh` from bws; retired copy `~/.agents/keys/retired/phillias/.tsfm-key.age`)
- Model catalog: `GET https://api.tsfm.ai/api/models` (54 models, all $0.00025/forecast)
- OpenAI-compat model list: `GET https://api.tsfm.ai/v1/models`
- No GPU provisioning required — fully hosted, autoscaling, 99.9% uptime SLA

**Verified (2026-09-18):** API key works. Live forecast test on `google/timesfm-2.5-200m-pytorch` returned 21-step forecast with 9 quantile levels in 27ms (790 tokens, $0.00025).

**Pricing:** Flat $0.00025 per forecast request, regardless of model. No per-token billing. Free tier included (no credit card required for signup).

**Request format (canonical):**
```json
{
  "model": "google/timesfm-2.5-200m-pytorch",
  "inputs": [{
    "start": "2025-01-01T00:00:00Z",
    "target": [[450.0], [451.2], [449.8], ...],
    "metadata": {"item_id": "SPY"}
  }],
  "parameters": {
    "prediction_length": 21,
    "frequency": "B",
    "quantile_levels": [0.1, 0.5, 0.9]
  }
}
```

Key format detail: `target` is **always 2D** — `[[val], [val], ...]` (outer=time, inner=channels). Univariate uses length-1 inner arrays. Passing 1D arrays returns 422.

**Response format:**
```json
{
  "id": "...", "object": "forecast", "model": "google/timesfm-2.5-200m-pytorch",
  "horizon": 21, "prediction_length": 21,
  "quantile_levels": [0.1, 0.5, 0.9],
  "input_points": 252,
  "outputs": [{
    "mean": [[482.05], [482.82], ...],
    "quantile_predictions": [
      {"level": 0.1, "values": [[481.70], ...]},
      {"level": 0.5, "values": [[480.43], ...]},
      {"level": 0.9, "values": [[487.68], ...]}
    ],
    "timestamps": ["2025-12-29T00:00:00Z", ...],
    "metadata": {"item_id": "SPY"}
  }],
  "usage": {"input_tokens": 706, "output_tokens": 84, "total_tokens": 790},
  "latency_ms": 27
}
```

**TimesFM model availability (2026-09-18):**

| Model ID | Params | Context | Max Context | GPU | Status |
|---|---|---|---|---|---|
| `google/timesfm-2.0-500m-pytorch` | 500M | 2,048 | 2,048 | T4 | available |
| `google/timesfm-2.5-200m-pytorch` | 200M | 16,384 | 16,384 | T4 | available |
| `google/timesfm-3.0-pytorch` | 330M | 16,384 | 16,384 | — | **NOT hosted** |

TimesFM-3 is NOT available on any hosted inference provider. The weights are non-commercial license (`timesfm-non-commercial-license-v1.0`), which blocks commercial hosting. TSFM.ai has a blog post analyzing TimesFM-3 but confirmed via live API query: zero TimesFM-3 models in catalog. Google's BigQuery integration for TimesFM-3 is announced "in coming weeks" — that may provide a commercial path.

**Best models for financial time-series (Gambit use case):**

| Model ID | Family | Params | Context | Why |
|---|---|---|---|---|
| `google/timesfm-2.5-200m-pytorch` | TimesFM | 200M | 16,384 | Longest context, quantile support, covariates |
| `google/timesfm-2.0-500m-pytorch` | TimesFM | 500M | 2,048 | Higher capacity, shorter context |
| `Salesforce/moirai-1.1-R-large` | Moirai | 311M | 8,192 | Native multivariate (Any-Variate Attention) |
| `Salesforce/moirai-1.1-R-base` | Moirai | 91M | 8,192 | Balanced multivariate quality/cost |
| `amazon/chronos-2` | Chronos | — | 8,192 | Strong zero-shot, Apache-2.0 licensed |
| `NX-AI/TiRex-2` | TiRex | — | 8,192 | Multivariate xLSTM with covariates, streaming state |

For Gambit's multivariate alpha forecasting: `Salesforce/moirai-1.1-R-large` is the best commercially-licensed, natively multivariate option. Use `google/timesfm-2.5-200m-pytorch` for long-context univariate forecasting (16K points = ~64 trading days of minute data or ~65 years of daily data).

**Full model catalog (54 models, 16 families):**
Chronos (6), Cisco TSM (1), Granite FlowState (2), Granite PatchTST (2), Granite TTM (2), Kairos (3), Kronos (3), Lag-Llama (1), MOMENT (3), Moirai (9), Sundial (1), TEMPO (1), TiRex (3), TimeMoE (2), Timer (1), Timer-S1 (1), TimesFM (2), TinyTimeMixer (1), Toto (6), YingLong (4). All $0.00025/forecast.

**Key env var:** `TSFM_API_KEY` — exported by `load-keys.sh` (sourced from `~/.zshenv`)

## Gemini 2.5 Flash — limits surfaced live (2026-08-30)

**Model:** `gemini/gemini-2.5-flash` — Google Generative AI (AI Studio), native `google-generative-ai` API type in pi. Input 1,048,576 tok (real 1M), output 65,536, ~0.6 s latency. Key: `~/.config/opencode/.google-key` (AQ.* OAuth-derived token; captain handles rotation on expiry).

**pi wiring rule (verified):** the provider MUST declare `"api": "google-generative-ai"` with `baseUrl https://generativelanguage.googleapis.com/v1beta`. pi's `openai-completions` path 400s against Gemini's OpenAI-compat endpoint: pi (OpenAI SDK) sends OpenAI-only fields — `store: false`, `max_completion_tokens`, `stream_options` — that Gemini's compat layer rejects, and pi 0.84.2 has no compat flag to strip them. The native API type avoids the whole class.

**Surfaced limit (hard wall):** free tier is `GenerateRequestsPerDayPerProjectPerModel-FreeTier = 20 requests/day/model/project`. A no-mistakes run costs ~10–30 model calls across review/test/document/lint/PR agents → **one busy run exhausts the daily budget**. Gemini free tier cannot be a pipeline primary; use as light fallback, or move the Google key to AI Studio paid tier (removes the 20/day wall).

**Reliability quirk:** gemini-2.5-flash intermittently wraps its structured JSON in markdown code fences (```json …```), which pi's output parser rejects → step-level parse failures, nondeterministic (retries usually pass). Treat as a tax when it drives structured-output steps.

**Google AI Pro subscription lane (2026-12-07, captain on annual plan, 5 TB tier):**
- **Gemini CLI (Google login): 1,500 model requests/day**, reset daily (vs 1,000 Gemini Code Assist individual, vs 250 API-key free tier). This makes the `gemini` harness (crewmate/scout-verified in firstmate) a zero-marginal-cost worker lane billed to the subscription.
- **AI Studio web:** expanded daily quotas with daily reset; Gemini 4 Neon model access.
- **$10/month Google Cloud credits** claimable inside AI Studio (12-month grant, primary subscriber account only) — applying them to a **paid Gemini API key** removes the 20/day free-tier wall below (Tier 1 usage-tier limits, per-project). Until claimed, the API-key lane stays light-fallback-only.
- **Google Antigravity:** AI Pro grants expanded rate limits + Gemini 4 Neon in the native agy lane (no config change needed; agy rides the captain's signed-in account).
- **Not included:** subscription quota for agent products (e.g. Antigravity Preview agent features) — those require a paid API key drawing from the claimed credits.
- BYOK lane live re-verified 2026-12-07: `GET /google-ai-studio/v1beta/models` via CF GW → 200, 50 models enumerated incl. `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-hydrogen`; per-model metadata returns `inputTokenLimit=1048576` and `outputTokenLimit=65536` for `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-neon`, and `gemini-2.5-flash` alike (1M-input/64K-output, real). `gemini-3.6-flash` chain-wiring is this change; `gemini-4-neon` chain-wiring remains a future step (verified-1M context, not wired here).

**Long-term free 1M-context candidates (ranked):**
1. **`opencode/gemini-3-flash`** via the opencode (zen Console) provider — 1M context, standing free tier (not a promo window), and Console free-tier limits are per-model, so it has its own window separate from big-pickle.
2. **Google AI Studio free** (native key, above) — 20/day wall.
3. **OpenRouter `:free` models with 1M ctx** (e.g. gemini-2.5-flash:free) — 1000/day shared free-tier bucket only while the account holds a $10+ credits balance ("high-balance" tier; our key is exhausted, so currently 50/day).

## Known quirks

- `zai-coding` and `zai-std` use `/paas/v4` in the gateway URL (all others `/v1`); the Z.AI coding endpoint is reached via route base `https://api.z.ai/api/coding` (regular API: base `https://api.z.ai/api`), per the 2026-10-24 repair.
- `openrouter` keeps the native passthrough slug (`openrouter/`, not `custom-openrouter/`).
- GPT routing (opencode): `opencode/gpt-5.x` works · `opencode-go/gpt-5.x` fails "Model not supported" · `opencode-zen/gpt-5.x` historically returned HTTP 400 (chat/completions, not `/v1/responses`); re-verified 2026-09-14 via `custom-opencode-zen/v1` compat: `gpt-5.6-luna` and `gpt-5.5` fail with HTTP 500 "Internal server error" — still broken; gateway dynamic routes ride `openrouter/openai/gpt-5.x` (or GOAT `custom-commandcode/gpt-5.x`) instead.

## pi retry semantics (pi-fallback-provider)

Non-retryable: 400/401/403. Retryable: 429/5xx/timeout. Provider cooldown after failure: 5 min. Per-request timeout: 10 s. Chains referenced as `fallback/<name>` in `~/.pi/agent/settings.json`.

## Live statuses (dated; verify with quota-axi)

- 2026-08-30: big-pickle → FreeUsageLimitError (falls through); zai-coding → 429, weekly reset 2026-09-02.
- 2026-10-24: zai-coding restored live (glm-5.3 + glm-5.3-flash probe 200 through the gateway). Root cause of the long 429 window: Z.AI's 2026-10-16 key-type split reclassified the pre-split key as Standard (pay-as-you-go) — $0 balance returned error 1113 "insufficient balance" on every endpoint while the Coding Plan sat at 0% used. Fix: fresh Personal Coding Plan key (bws `ZHIPU_API_KEY_PLAN`) + route base re-pointed to `https://api.z.ai/api/coding`. Key type is set by which dashboard tab created it; the endpoint alone does not change billing type. Plan serves glm-5.3 + glm-5.3-flash only (older GLM ids auto-route); Lite window: 2000 credits/5h, 10000/week.
- 2026-10-24 (route mutations, captain-ordered; cf-aig-skip-cache rung probes): **dynamic/TUI** — zai-coding `glm-5.3-flash` inserted before the tail, openrouter `z-ai/glm-5.1` now the final rung (8 model rungs: NIM glm-5.3 head → commandcode GLM-5.1 → pgs glm-5.2 → commandcode GLM-5.2 → commandcode glm-5.3-flash → pgs glm-5.3-flash → zai-coding glm-5.3-flash → openrouter glm-5.1). Version `a5b4bcc3-031f-475f-8424-236b33684206` (rollback `166ba467-f561-44f8-b262-86adbd912791`). TUI rung probe: healthy = NIM head, zai-coding flash (new), openrouter; failing = commandcode ×3 (400 insufficient credits — weekly reset 2026-10-27 00:25 UTC, self-heals), phoenixgrove ×2 (401 invalid API key; bank 100% used, 2026-10-24). **dynamic/high** — zai-coding `glm-5.3` inserted second-to-last, openrouter `z-ai/glm-5.3` now the final rung (10 model rungs: NIM glm-5.3 head → aihubmix coding-glm-5.3 → aihubmix claude-fable-5-1 → aihubmix glm-5.3 → together GLM-5.3 → pgs glm-5.3 → friendli GLM-5.3 → deepinfra GLM-5.3 → zai-coding glm-5.3 → openrouter glm-5.3). Version `8ebfdfac-9d1f-4dc7-902d-4010dd05d08d` (rollback `a066dc4b-bd48-4fb5-b528-b38d08750399`; explicit END element added). high rung probe: healthy = NIM head, aihubmix ×3, friendli, openrouter, zai-coding glm-5.3 (new); failing = together (402 credit limit exceeded — top-up need), pgs (401, bank 100% used), deepinfra (401 "User is not authorized" — key dead at probe time; gateway key rotated the same day and re-probe returned 200 ×2, rung healthy). Both routes verified 200 from head post-mutation. Note: dynamic-audit.timer disabled since 2026-10-22 (audit log and D1 rung list lag live routes until re-enabled).
- 2026-10-25 (TUI fixes; supersedes the 2026-10-24 8-rung TUI ladder above): rung r8 `custom-zai-coding/glm-5.3-flash` removed (version `36215e74`) — inserted earlier the same day, diagnosed as empty-reply hang (same 404-in-200 false-success mechanism as the Z.AI lane closure; see ROUTING_TOPOLOGY.md 2026-10-25 entries). Head rung nv0 `custom-nvidia-nim/z-ai/glm-5.3` diagnosed 0-byte hang; timeout 30000 → 5000 (active version `36c182e3`). commandcode weekly quota reset 2026-10-27 (the 400 insufficient-credits fall-through self-heals).
- 2026-09-14 (corrected same day, captain-confirmed): PGS is **Coding-Plan-only — the PAYG balance is intentionally exhausted**. Any phoenixgrove request outside plan coverage (model not on the plan list at that moment, or plan window exhausted) returns 402 `insufficient_quota` and falls through; that fallthrough is expected, not a fault. The plan key serves `glm-5.3-flash` and `deepseek-v4-flash-0731` (200) while plan-covered, and the gateway BYOK key IS the plan key — no dashboard swap needed. Phoenixgrove lanes therefore breathe: plan-covered periods serve, otherwise the ladder falls through one hop (~4 s tax). Watch coverage via `/v1/usage` percent windows (weekly 17.9%, daily 59.6% at 2026-09-14 morning).

## PGS coding tester plan (2026-09-01)

Captain holds a PGS coding tester plan covering `deepseek-v4-flash-0731` + `glm-5.3-flash`. Key: exported by `load-keys.sh` as `PHOENIXGROVE_CODING_PLAN_API_KEY` from bws (pgsk_…; retired copy `~/.agents/keys/retired/phillias/.phoenixgrove-coding-plan-key.age`). Verified plan behavior:

- baseURL unchanged (`https://api.pgsgrove.com/v1`) — zero client config changes; the key swap is a dashboard BYOK update on the gateway's custom-phoenixgrove upstream.
- `/v1/usage` (HTTP 200) returns percent-based windows: `weekly_used_percent`, `daily_used_percent`, `api_share_of_weekly_percent`, `weekly_resets_at` (2026-09-08T01:56Z). No bank/credits endpoint.
- Plan models complete while usage stays 0% → plan-subsidized, NOT per-token. The old PGS key bills per-token (insufficient-credits errors on 2026-08-31 were billing, not path/gateway).

## Free-model probe results (2026-08-31, via gateway)

- `opencode-zen/nemotron-3-ultra-free`: works, tool-calling verified (function call, finish=tool_calls) — best free agentic model.
- `opencode-zen/deepseek-v4-flash-free`: FreeUsageLimitError (busy, retryable).
- `opencode-zen/gemini-3-flash`: 500 via `custom-opencode-zen/v1` (opencode-zen passthrough slug = 400 Invalid provider).
- `custom-cloudflare` @cf lane: 502 code 2006 for both `@cf/zai-org/glm-4.7-flash` and `@cf/deepseek-ai/deepseek-v4-flash` (broken that day; recheck).
- phoenixgrove custom lane serves ~38 models (glm-4.7-flash, qwen-3.8-27b, gemma-4-31b respond); PGS bills per-token on the old key — treat PGS as paid except on the coding plan above.
- `opencode-zen` claude family (2026-09-14 probe): paid-only on zen — no `-free` slugs exist for claude-sonnet/opus/fable variants; free claude-class access stays on openrouter `:free` lanes or CF route fallbacks (zen stopped serving claude-sonnet-4 entirely, see the `claude` route entry).


## Free-lane probe results (2026-09-01, via gateway)

- `custom-nvidia-nim` (`https://integrate.api.nvidia.com/v1` upstream): `nvidia/nemotron-3-super-120b-a12b` 200 OK, 1M ctx. Whole nemotron-3 family on one free `nvapi-` key, BUT ~40 RPM is **account-wide** across all NIM models (shared pool, no SLA, increases never granted) — gate/aux lane, not workhorse. Catalog churns: `nemotron-3-nano-30b-a3b` hit end-of-life 2026-09-01; verify slugs at call time.
- `google-ai-studio` (native gateway provider, BYOK): works via the **native path only** — `/google-ai-studio/v1beta/models/gemini-3.6-flash:generateContent` → 200. The OpenAI-compat `/v1/chat/completions` on that route 404s. Free tier is `$0` tokens with no billing, but the hard wall is **20 requests/day/model/project** (see the Gemini limits section above) — light fallback only, never a pipeline primary.
- `cerebras` (native gateway provider, BYOK): works after paygo migration (+$5 credit, card linked). `gpt-oss-120b` → 200. Live envelope: **5 RPM / 150 per hour / 2,400 RPD, 30K TPM / 1M TPD** — low request rate, big token budget: large single completions, not tool loops. `zai-glm-4.7` is now `model_archived` — Cerebras free catalog is effectively gpt-oss-120b only and churns repeatedly; never hardcode a lone Cerebras model id.
- `custom-phoenixgrove` route verified 2026-09-01 (200) — phoenixgrove now transits the gateway (`custom-phoenixgrove/v1`) instead of direct `api.pgsgrove.com`.
- Workers AI GLM is **metered**, not free: `@cf/zai-org/glm-5.3` $1.40/$4.40 per M in/out, `glm-5.3-flash` $0.15/$0.50 (REST models/search pricing, verified 2026-09-01). The 10K Neurons/day free allowance evaporates instantly on 120B-class agent traffic — avoid GLM on Workers AI for free lanes.
- **GitHub Models: fully retired 2026-07-30** (changelog; live brownout 410 `github_models_retirement_brownout` confirmed 2026-09-01). Do not wire it anywhere. (2026-11-08 re-probe: `models.github.ai` serves a bare `OK` stub on both `/catalog` and `/inference/chat/completions` — no model enumeration, no inference.)
- **Copilot seat value check (2026-11-08):** with the Models API retired, the Copilot subscription's only metered surfaces are Copilot CLI/IDE, billed in **GitHub AI Credits** (usage-based since 2026-06-01; 1 credit = $0.01; per-token at full published API rates with no seat discount — e.g. GPT-5.6 Sol $4/$20, Claude Sonnet 5.5 $2/$10 per M in/out). quota-axi's `copilot` provider reads the gh token (`gh:hosts.yml`) for these CLI/IDE windows only. Verdict: **no value model access by API** — the seat is not a worker lane and needs no harness adapter.

## NVIDIA NIM free-access wave (2026-09-27, verified 2026-09-28)

Viral announcement (late Sep 2026): NVIDIA's API catalog serves DeepSeek V4.1
Flash, GLM-5.3, GLM-5.3-Flash, and Kimi K3 free on one `nvapi-` key (already
wired as gateway `custom-nvidia-nim`, key exported by `load-keys.sh` as `NVIDIA_API_KEY`).
Live `/v1/models` (82 ids, 2026-09-28) confirms all four. Probe results with the
captain's key (same day):

| Model | Catalog | Probe | Notes |
|---|---|---|---|
| `z-ai/glm-5.3` | yes | **200, 5.2s** | Full GLM-5.3, 1M ctx / 128K out, reasoning always-on (low/high/max), function calling. First *free* full-GLM-5.3 lane (previous GLM-5.3 lanes all paid). |
| `moonshotai/kimi-k3` | yes | **200, 23.6s** | 2.8T MoE / 104B active, 1M ctx, text+image input, tool calling, structured output, reasoning effort low/high/max, Modified MIT. Slow but serving. |
| `deepseek-ai/deepseek-v4.1-flash` | yes | timeout ×3 (0 bytes, 25–60s) | 552B MoE / 8B active, 1M ctx, multimodal, adjustable reasoning (1–100), recommended `max_tokens` ≥256K. Added to NIM 2026-09-18. Likely pool overload from the viral wave. |
| `z-ai/glm-5.3-flash` | yes | timeout ×3 (0 bytes, 25–45s) | Specs not published. Flash lanes are the hammered ones; treat as unreliable until probed healthy. |

Also live on NIM: `moonshotai/kimi-k2.6` and `nvidia/nemotron-3-super-120b-a12b`
(pr-gate head, healthy). Gone from the live catalog (EOL churn this wave):
`deepseek-v4-flash-0731`, `deepseek-v4-pro`, `kimi-k2-instruct-0905` — the
`custom-nvidia-nim/deepseek-ai/deepseek-v4-flash-0731` pr-reviewer head is now
a dead lane.

NIM wave models now back the CF `dynamic/TUI` route too (2026-10-01, active
version `b10b4878-a241-4fcb-9b02-cf18abba89cb`): START → `custom-nvidia-nim/z-ai/glm-5.3`
→ `custom-nvidia-nim/z-ai/glm-5.3-flash` → downstream non-NIM rungs. Count of
NIM-backed nodes on CF gateway routes is now 6 (was 4), all sharing the same
~40 RPM account-wide pool — do not add more without retiring one.
**Superseded 2026-10-22:** the TUI glm-5.3-flash rung was removed (dead lane
since Sep 28 — timeouts, never served; version `166ba467`). NIM-backed route
nodes now 5, still sharing the ~40 RPM pool.

**Terms and limits (the catch):** NVIDIA API Trial ToS restricts free use to
"internal testing and evaluation purposes, not in production" (personal/fleet
agent tooling fits; nothing customer-facing). No fixed published rate limit;
nominally ~40 RPM **account-wide across all NIM models** (shared pool, per-model
variance observed — GLM lanes have historically degraded to ~60 req/6h for some
accounts under load; increases are never granted). The standing classification
holds: NIM stays a **gate/aux lane, never a TUI workhorse**, and every NIM route
node competes for the same account-wide pool — add nodes selectively.

Snapshot updated 2026-09-28: 4 rows added, 3 dead rows removed.

**Deployed 2026-09-28 (captain-ordered fit):** `pr-reviewer` head swapped
EOL-deepseek → `z-ai/glm-5.3` + `deepseek-v4.1-flash` second rung (version
`469aa66c`); `high` gained the free NIM GLM-5.3 head (version `a066dc4b`);
`pr-gate` gained the free NIM Kimi-K3 redundancy rung after the commandcode
node (version `778615d1`). All three probe 200 via `cf-aig-skip-cache` and
the hourly audit; TUI intentionally kept NIM-free (40 RPM account-wide pool).
NIM nodes now on live routes: 4 (pr-gate head nemotron, pr-gate kimi-k3,
pr-reviewer glm-5.3 + deepseek-v4.1-flash, high glm-5.3) — the shared pool
is the binding constraint; do not add more without retiring one.

## FCC free-lane probe (2026-10-20, keyless re-probe + signup-gated)

Six candidates from the free-claude-code (FCC) provider catalog investigation,
probed keylessly 2026-10-20; five require human signup (Google OAuth or email).
Full report: `data/free-lane-fcc-probe/report.md` in the firstmate home.

| Lane | Free envelope | Signup | GLM | Claude | Verdict |
|---|---|---|---|---|---|
| **NaraRoute** | 7M tok/day, 15 RPM | Google OAuth only | paid freemium | none | **Best free envelope** — 1M-ctx models advertised; needs signup + served-context probe |
| **TokenRouter** | $0/1K req/mo | email signup | none (promo rotated) | none | Key-gated catalog; verify 1M-ctx model post-signup |
| **llm7.io** | 100K tok/day (collapsed from 1M) | none (anonymous) | GLM-5.3-Flash 400K ctx | `pro` (paid) | **Aux-only** — envelope collapsed 10× in 7 weeks; anonymous near-dead |
| **ZenMux** | subscription-gated ($0≠free) | email | paid ($0.075/$0.25 flash) | all paid | Dead end — no true free tier |
| **W&B Inference** | trial-credit (131K) | email | none | none | Trial only, not recurring free |
| **Chutes** | **no free tier** (confirmed dead) | — | paid only | none | Eliminated |

**GLM sweep across all providers:** cheapest metered = OpenRouter `z-ai/glm-5.3-flash`
$0.0472/M in. Free GLM only on llm7 turbo (400K ctx, 100K/day collapsed) +
ZenMux 200K promo flashes. No free GLM on OpenRouter/Chutes/W&B/NaraRoute-free.
NIM `z-ai/glm-5.3` (2026-09-27 wave) remains the primary free GLM-5.3 lane,
subject to the ~40 RPM shared-pool constraint.

**Claude sweep:** NO free Claude on any FCC candidate. Every `anthropic/*` model
sits behind a paid tier. OpenRouter has 17 `:free` models, zero anthropic.
Free Claude access remains limited to native subscription lanes (claude Pro
native OAuth, codex ChatGPT native).

**Signup keys now in BWS vault:** `NARAROUTER_API_KEY` and
`TOKENROUTER_API_KEY` (phillias project, 2026-10-20). Wire as CF AI Gateway
custom providers once signup completes and keys are validated.

## Fledge Alpha free preview (2026-10-04, live-verified)

`opencode-zen/fledge-alpha-free` — present in the 82-model zen `/models` list (verified live via the house gateway 2026-10-04), NOT on the opencode-go lane. Free-tier stealth preview released 2026-10-01: **$0 in/out**, ~1M context (1,048,576) / ~130k output, adjustable reasoning effort (low/high/max), tool use + vision, limited-time listing, strict free-tier rate limits. Anonymous lab — the captain describes it as inkling-class; community speculation says DeepSeek V4.1 Pro (unconfirmed). Early anecdotal executable-code checks: 61/61 vs LongCat 59/61, 4/4 logic, 12/12 hidden-key retrieval from ~1M-char inputs. Inkling lineage note: unlike the OpenRouter free inkling lane (dropped from gate chains 2026-09-15 for 403 funnel rejection of pi-shaped gate requests + TM training logging), fledge rides the opencode-zen free tier. Verdict: **TRIAL for interactive primary use ONLY — NOT for no-mistakes pipeline roles** (JSON discipline unproven, anonymous identity, limited-time listing = unstable for fleet config; `opencode-go-gw/deepseek-v4-flash` keeps gate/review). Fit analysis 2026-10-04: best fit = interactive primary model trial (same class as longcat-2.5-preview-free — free, 1M ctx — with better early code results + reasoning-effort control + vision); second fit = long-context retrieval sessions.

## Exo Free stealth preview on opencode-zen (2026-10-08, live-verified)

`opencode-zen/exo-free` — new stealth free-tier listing on OpenCode Zen, first observed 2026-10-06 (models.dev sweep 22:54 UTC; zen docs and console listing the same day). Anonymous lab — provider and developer undisclosed (big-pickle/space-bunny class); no benchmarks or tech notes published yet. **$0 in/out/cached read**, limited time, no end date announced. ~1M context (1,048,576) / 131,072 output; text + image input, text output; tool calls; reasoning always-on at a FIXED high effort (single setting — unlike fledge's adjustable low/high/max). **Data clause: "during its free period, collected data may be used to improve the model"** — an explicit exception to zen's general zero-retention policy; confidential fleet content is barred (same posture as the OpenRouter free-inkling TM-logging lesson; the space-bunny and longcat free listings do NOT carry this clause). Client gating (live-verified 2026-10-08): curl via the house gateway returns `403 FreeTierError: "OpenCode's free tier can only be used from within OpenCode"`, exactly as the free-tier client-gating section documents; also NOT present in the current 83-model zen `/models` list through the house gateway — and neither is fledge-alpha-free anymore (was present in the 82-model list 2026-10-04), so the stealth slots rotate and the gateway `/models` list is not authoritative for free-tier availability; the opencode TUI `/models` is. Routing rule (per the gating section): direct harness provider entry only — opencode.json `.provider["opencode-zen"].models` gains `exo-free`; never a gateway dynamic-route element; pi keeps zen PAID lanes only. Verdict: **TRIAL for interactive opencode-TUI primary use ONLY — NOT for no-mistakes pipeline roles, pi chains, or gateway routes** (anonymous identity, limited-time listing, fixed-high reasoning burns output tokens on every call, training-data clause). Fit: free interactive primary trial where 1M context + image input matter; not a fleet-config candidate while the listing is time-limited.

## OpenCode Zen free-tier sweep (2026-10-08, models.dev live)

Captain: "there's more readable" — live models.dev sweep (provider keys rotated: old `opencode-zen` is now `opencode` + `opencode-go`) lists ~40 free models; the catalog and snapshot carried only 11 before this sweep. All free lanes stay client-gated (403 FreeTierError from the gateway, TUI-only — see the 2026-10-05 gating section) and stealth slots rotate without notice; every entry below stays TUI-interactive-trial class: no no-mistakes pipeline roles, no pi chains, no gateway routes. Full inventory recorded as `opencode-zen/*` and `opencode-go/*` free rows in models.snapshot.json (in/out 0).

Standouts:
- `step-5-preview-free` (zen + go lanes, 1M ctx, released 2026-09-16) — a FREE lane of the Step 5 Preview this catalog added today as a PAYG candidate ($1.00/$2.70 via openrouter). $0 interactive TUI trial beats the PAYG lane for hands-on eval; the client gate still bars pipeline/routing use, so PAYG stays the routing answer. Cross-ref the Step-5-Preview section above.
- `x-preview-f-free` (zen, 1M ctx, 2026-08-21) — anonymous stealth class (big-pickle/space-bunny/exo lineage), no developer or benchmarks disclosed. TRIAL posture only.
- `grok-code` (zen, 256K, 2025-08-20) — free Grok coding model, zero-cost interactive coding lane.
- `nemotron-3-super-free` (204K, 2026-03-11) — free sibling of the already-recorded `nemotron-3-ultra-free` (1M, 2026-06-04).
- `glm-5-free` (200K) / `glm-4.7-free` (200K) — older GLM generations than the paid glm-5.1/5.2 rotation; zero-cost interactive drafting fallbacks.
- `muse-spark-1.2-contributor-free` + `muse-spark-1.3-contributor-free` (1M) — contributor-program models, data terms unknown.
- ling family (InclusionAI, see Ling section): `ling-3.0-flash-fin-free` (262K, fin-tuned), `ling-3.0-tiny-free`, `ling-3.0-flash-free`, `ling-2.6-flash-free`, plus the documented `ling-3.1-flash-free`.
- Other 1M-ctx free lanes: `mimo-v2-pro-free` (2026-03-18), plus the documented longcat-2.0/2.5-preview, exo, space-bunny, fledge.
- Smaller-ctx free rows: qwen3.6-plus-free, kimi-k2.5-free, minimax-m3/m2.5/m2.1-free, ring-2.6-1t-free, hy3/hy3-preview-free, nemotron-3.5-lightning-free, mimo-v2.5/v2.6-flash/v2-omni/v2-flash-free, trinity-large-preview-free, north-mini-code-free (documented), big-pickle (documented), deepseek-v4-flash-free (documented), laguna-s-2.1-free (documented).

## Gate chain (pi-fallback-provider)

Chain order is owned by `private_dot_pi/fallback-chains.json` and summarized in `dot_no-mistakes/config.yaml`. 2026-09-15 shape: `CfAiGw/dynamic/pr-gate` (the gateway's linear free-first ladder) → `opencode-go/deepseek-v4-flash` (1M, subsidized pool — **session-gated, rides pi directly, never a gateway route**). kimi-k2.6 excluded (262K < the gate's 1M bar). CF @cf excluded (no 1M models). opencode-zen gemini-3.5-flash is PAID (zen free tier is sub-1M only). Inkling was dropped from the chain 2026-09-15: OpenRouter's routing funnel rejected pi-shaped gate requests unreliably (403 non-agentic in production), the free endpoint logs all traffic for TM training, and confidential data is barred — the `openrouter-direct` pi provider's free inkling lane remains for personal agentic experiments only (the provider's PAYG `z-ai/glm-5.2` lane, added 2026-09-28, rode the pi review chain's terminal rung; the 2026-10-10 captain re-head promoted it to the review chain head after the free `z-ai/glm-5.2:free` variant died upstream and the NIM lane proved non-convergent). Harness-recognition reality (2026-09-15 live probes): the funnel checks **OpenRouter app-listing attribution**, not harness self-claims — codex-cli is rejected (403 "plug into an app listed on openrouter.ai/apps"; TM's announcement named Codex the OpenAI product, not the CLI), and codex-cli 0.153.4 is Responses-wire-only, which the gateway compat plane also rejects (code 2019) — so codex cannot ride inkling:free OR pr-gate. The codex→inkling path exists only via the PAID tier ($0.95/$4.05, no gate, no logging). Impersonating a listed app's attribution is off the table.

2026-10-04 repositioning (captain directive, JSON-chain positioning): `openrouter-direct/z-ai/glm-5.2:free` headed both the gate and review chains — every JSON-bearing no-mistakes stage (reviewer, test, document, lint, rebase-repair, PR-drafting, CI-fix) tried the free glm lane first; `opencode-go-gw/deepseek-v4-flash` is rung-2 (the proven-JSON safety net — 429/403 invocations fall through to it; silent stalls do NOT, since pi fallback fires on invocation failure only); virtual routers demoted behind it; the PAYG `z-ai/glm-5.2` terminal rung was KEPT on the review chain (captain 2026-10-04 — the gate chain never carried it). Longcat is light-work/scout-class only. The 2026-09-15 inkling-403 lesson applies to all OpenRouter :free lanes: watch for funnel rejections of pi-shaped requests; if glm:free 403s, the chain self-heals to deepseek rung-2. 2026-10-06: glm-5.2:free went dead upstream ("This model is unavailable for free. The paid version is available now - use this slug instead: z-ai/glm-5.2") — same self-heal applies (verified live: gate probe fell through to rung-2 OK), at the cost of one failed hop per call until the head is re-pointed.

2026-10-10 (captain re-head, historical pi routing): gate led with `opencode-go-gw/deepseek-v4-flash` (proven-JSON lane, after three document-step no-text strikes under the nemotron-effective pr-gate head) → `CfAiGw/dynamic/pr-gate` → `vercel/router/pr-gate`; review led with the PAYG `openrouter-direct/z-ai/glm-5.2` → `opencode-go-gw/deepseek-v4-flash` → `vercel/router/pr-reviewer` → NIM `CfAiGw/dynamic/pr-reviewer` terminal rung (last resort only). The 2026-10-19 codex configuration supersedes this historical shape for no-mistakes; the JSON file remains the owner of the pi chains.

## Dynamic routes on the `opencode` gateway (2026-09-04)

The gateway runs named dynamic routes (CF "dynamic routing", OpenAI-compatible
endpoint `…/opencode/compat/chat/completions`, model string `dynamic/<name>`).
Route contents will churn — this catalog records *purpose*, not lane lists:

- `TUI` — daily-driver, budget GLM ladder (captain directive 2026-09-19):
  **Free → Subsidized → PAYG**, GLM 5.1 → 5.2 → 5.3-flash within tiers,
  NO opencode-go (session-gated — harness connections only, cannot be a
  gateway route node). Ladder (version `d7fcd73f`, deployed 2026-09-19):
  `custom-opencode-zen/glm-5.1` → `custom-opencode-zen/glm-5.2` →
  `custom-opencode-zen/glm-5.3-flash` → `custom-commandcode/zai-org/GLM-5.1`
  → `custom-phoenixgrove/glm-5.2` → `custom-commandcode/zai-org/GLM-5.2` →
  `custom-commandcode/z-ai/glm-5.3-flash` → `custom-phoenixgrove/glm-5.3-flash`
  → `openrouter/z-ai/glm-5.1` (PAYG tail). PGS nodes currently 402
  insufficient-credits (plan window) — they fall through until the plan
  resets; the ladder stays correct either way. Supersedes the 2026-09-09
  phoenixgrove-head order and the aihubmix tail (bare-name nodes were
  dead anyway). **Updated 2026-10-22** (v`166ba467`, captain-ordered): the
  NIM `z-ai/glm-5.3-flash` rung is removed (dead lane — see the NIM wave
  section); current head block is `custom-nvidia-nim/z-ai/glm-5.3` →
  `custom-commandcode/zai-org/GLM-5.1` directly. Live ladder rendering:
  ROUTING_TOPOLOGY.md.
- `high` — latest-version models (`GLM-5.3` class, fable, astra when a lane
  appears) from reliable providers. Free NIM GLM-5.3 head added 2026-09-28
  (version `a066dc4b`, probe 200): `custom-nvidia-nim/z-ai/glm-5.3` →
  aihubmix GLM discount lane next (caution 2026-09-08: aihubmix began
  200-wrapped 404s — verify before trusting that lane) → together → openrouter
  → phoenixgrove → friendli → deepinfra (GLM-5.3 lanes).
- `pr-gate` — gate/background ladder, **linear** (conditionals removed
  2026-09-14 version `6ed05d99`; **openrouter `:free` lanes removed version
  `91701376`** after three no-mistakes run deaths): openrouter free lanes
  200-wrap Nvidia-pool overload errors ("Service temporarily overloaded") —
  the route's success edge passes the error body verbatim, killing runs
  exactly when the pool is loaded.   2026-10-19 status: **no-mistakes generic steps use the codex harness with model `gpt-5.6-luna` at medium effort; the review agent uses the codex harness with model `gpt-6-astra` at high effort.**
  (The pi fallback/chains are no longer used for review; the review agent now uses the codex harness with a direct model.) The route serves
  probes and external traffic.
  Actual active ladder (version `778615d1`, deployed 2026-09-28 with the
  free-NIM Kimi-K3 redundancy rung, captain-ordered; earlier `91701376` shape
  plus the insert — verified via versions API
  2026-09-20 — the earlier "GOAT nodes" wording in this file was a mislabel,
  those lanes are commandcode): `custom-nvidia-nim/nvidia/nemotron-3-super-120b-a12b` →
  `custom-opencode-zen/nemotron-3-ultra-free` →
  `openrouter/openai/gpt-5.6-luna` → `custom-commandcode/zai-org/GLM-5.2` →
  `custom-commandcode/moonshotai/Kimi-K3` →
  `custom-nvidia-nim/moonshotai/kimi-k3` →
  `custom-commandcode/nvidia/nemotron-3-ultra-550b-a55b` →
  `custom-commandcode/deepseek/deepseek-v4-flash` →
  `custom-phoenixgrove/deepseek-v4-flash-0731` → `google-ai-studio/gemini-2.5-flash`.
  Never add opencode-go nodes to any route: the upstream
  mandates x-opencode-session, which route nodes cannot send.
- `vision` — image-capable chat lanes (GLM-4.5V via together, gemini-2.5-flash
  via google-ai-studio, zen/openrouter gemini variants).
- `antigravity` — firstmate worker flash ladder (captain-ordered 2026-10-03,
  created + deployed version `114df362-a15a-4598-8237-d04292e10cf1`, route id
  `ee5af7c8-2d57-462e-a8c5-e3d5fca51a83`, compat probe served
  `gemini-3.8-flash` content ok): `google-ai-studio/gemini-3.8-flash` →
  `google-ai-studio/gemini-2.5-flash` → `openrouter/google/gemini-2.5-flash`
  (PAYG tail). Linear, every node `timeout` 60000 / `retries` 1, success→END,
  fallback→next, last fallback→END. Token: `$CF_AI_GATEWAY_TOKEN` (route
  scope); compat model string `dynamic/antigravity`; probe with
  `cf-aig-skip-cache: true` and max_tokens ≥500 (3.8-flash is a thinking
  model — small budgets return length-cutoff empties). Model basis is
  PRE-AUTH (captain sign-in pending): head id is the live base
  `gemini-3.8-flash` — the agy `-high` tier suffix 404s on AI Studio
  (agy-harness-internal) and Vercel (`model_not_found`); refine after
  `agy models` verifies. Never add opencode-go nodes (session-gated).
  Worker chain position: middle layer of
  `opencode-go → CfAiGw/dynamic/antigravity → vmc/antigravity`

- **Gemini CLI worker lane (2026-12-07, captain AI Pro annual):** the
  `gemini` harness authenticates by Google login and rides the
  subscription directly — 1,500 model requests/user/day, daily reset,
  models auto-selected across the Gemini family. Zero marginal cost, no
  gateway route needed. Recommended default low/medium-effort
  crewmate/scout lane for well-understood explicit work; keep `agy` for
  agentic-development work that needs its harness features (its AI Pro
  grant adds expanded limits + Neon to the native lane; the
  `opencode-go → dynamic/antigravity → vmc/antigravity` chain remains its
  fallback when native limits hit). Not a no-mistakes gate agent (no
  verified project-context neutralization knob — same boundary as
  grok/opencode/antigravity); Gemini reaches the gate only as
  google-ai-studio rungs inside pi's fallback chains.
  (opencode-go rides the harness directly, never a route node).
- `pr-reviewer` — no-mistakes review second-set-of-eyes ladder; the review agent uses the claude harness directly with model `sonnet` (the claude CLI alias; see `dot_no-mistakes/config.yaml`). The `pr-reviewer` route on the opencode gateway is still defined but is not used by no-mistakes review.
- Harness family routes (2026-09-19 build, captain directive — house models
  per family across providers, openrouter PAYG + plan lanes). 2026-09-20
  less-wrong pass (captain order, route versions deployed and probed 200):
  removed `kimi`'s bare `opencode-go/kimi-k2.6` node (opencode-go can never be
  a route node — upstream mandates x-opencode-session) plus its bare
  `opencode-zen` tail, and the bare `opencode-zen` heads on `claude`/`codex`/
  `grok` (zen no longer serves claude-sonnet-4, gpt-5.1, or grok-build-0.1 —
  probed 400/503); renamed `high`'s bare `aihubmix` nodes to `custom-aihubmix`
  (the documented bare-name rule). Live ladders: `claude` =
  `openrouter/anthropic/claude-sonnet-4`; `codex` =
  `custom-commandcode/gpt-5.6-luna` → `openrouter/openai/gpt-4o`; `grok` =
  `custom-commandcode/xai/grok-4.5` → `openrouter/x-ai/grok-4.5`; `kimi` =
  `custom-commandcode/moonshotai/Kimi-K2.6` →
  `openrouter/moonshotai/kimi-k2.6`; `high` = `custom-aihubmix/coding-glm-5.3`
  → `custom-aihubmix/claude-fable-5-1` → `custom-aihubmix/glm-5.3` →
  `custom-together` → `openrouter` → `custom-phoenixgrove` → `custom-friendli`
  → `custom-deepinfra` (GLM-5.3 lanes). `muse` =
  `custom-commandcode/meta/muse-spark-1.2` → `openrouter/meta-llama/llama-3.1-70b-instruct`.
  `cursor` is deployed **empty** (no model nodes) —
  blocked on the captain's cursor seat decision.
- `muse` rides Meta's Model API directly (api.meta.ai) as of muse 1.3.0:
  The orphaned `dynamic/muse` route and its pi catalog row were removed
  because they only served a Bedrock fallback tail, not actual muse traffic.
  Re-evaluate on every muse release.

Owner defaults (2026-09-04): pi `default` chain = `CfAiGw/dynamic/TUI`
exactly; pi `gate` chain = `CfAiGw/dynamic/pr-gate` exactly;
opencode.json `model` = `CfAiGw/dynamic/TUI` with the legacy local
ladder remaining as the fallback tail.

### Route management via REST — dynamic routes ARE token-manageable (2026-09-09)

Contrary to the earlier "dashboard-only" note for *custom providers*, dynamic
ROUTE graphs are fully token-manageable:

- `POST /accounts/{acc}/ai-gateway/gateways/{gw}/versions`
  (`{'elements': [...]}`) → new draft version.
- `POST …/routes/{route_id}/deployments` (`{'version_id': …}`) → deploys it
  live (instant rollback = deploy an older version_id).
- Verified 2026-09-09 by repairing the TUI route (poisoned head node, below).
- Every `model` node requires an explicit `outputs.fallback` (validation
  rejects the last node falling through implicitly — chain it to `END`).
- Probe route health with header `cf-aig-skip-cache: true` first — the
  gateway serves cached failed responses for `cache_ttl` (ours 1800s), so
  unburst errors look instantly healthy/dead.

**Head-node poisoning failure mode (observed 2026-09-08):** an upstream that
returns HTTP 200 wrapping an error JSON (aihubmix style, `{"code":500,"msg":"404
NOT_FOUND"}`) is treated by the route as a *successful stream*. The node's
`success` edge fires, fallback never runs, and `END` passes the error body
verbatim. A single 200-wrapped-error head node kills the whole ladder. Fix:
broken or suspicious providers go LAST in the chain, healthy named first; the
error surfaces only when the real head is healthy.
Corollary: an opencode agent loop fed this error spins ~1 step/1.5s (1,300+
steps, 71min CPU before SIGINT on kali) — runaway `loop step=` growth in
`~/.local/share/opencode/log/opencode.log` is the signature.

### Route-graph facts (2026-09-14, pr-reviewer rebuild)

Empirical facts from rebuilding `dynamic/pr-reviewer` (versions deployed, probed with `cf-aig-skip-cache: true`):

- **NIM end-of-life rows — snapshot was stale:** `deepseek-ai/deepseek-v4-flash` EOL 2026-08-07 and `z-ai/glm-5.2` EOL 2026-08-21 (both 410 Gone on `custom-nvidia-nim`). Live NIM replacements from `/v1/models`: `deepseek-ai/deepseek-v4-flash-0731` (snapshot row now `-0731`, family-band price $0.14/$0.28 carried, not independently verified) and `z-ai/glm-5.3-flash` (price unverified, no snapshot row). **Superseded 2026-09-28:** `deepseek-v4-flash-0731`, `deepseek-v4-pro`, and `kimi-k2-instruct-0905` are themselves gone from the live NIM catalog — the successor is `deepseek-ai/deepseek-v4.1-flash` (see the NIM free-access wave section).
- **Provider naming in route graphs:** bare custom-provider names are dead — the pr-reviewer head fell through with provider `nvidia-nim`; `custom-nvidia-nim` serves. The custom- prefix rule above is empirically confirmed. The rename is now applied: pr-gate's bare `nvidia-nim` head became `custom-nvidia-nim/nvidia/nemotron-3-super-120b-a12b` in the 2026-09-20 less-wrong pass, and the ladder was verified via the versions API (see the pr-gate entry above).
- **END shape (updated 2026-09-25):** the API accepted and deployed a route version carrying a literal `{"id":"END","type":"end","outputs":{}}` element (TUI space-bunny removal), so a literal END is valid today; the older 2026-09-14 rebuild instead chain-s the last model node's `outputs.fallback` to the string `"END"`. Both shapes are viable — when deleting or renumbering nodes, repoint every inbound edge first or validation/deployment fails.
- **zen `glm-5.2`:** free lane confirmed live ($0/$0 row; probes 200 with real content). Thinking model consumes small `max_tokens` budgets before emitting content — probe with ≥500.
- **openrouter `nvidia/nemotron-3-ultra-550b-a55b:free`:** real but transiently "Upstream error from Nvidia: Service temporarily overloaded" — the budget-lane flakiness matches historical parse-failure windows.
- **Conditional conditions match `metadata.*` only (empirical 2026-09-14):** body-referencing condition paths (`body.*`, `messages.*`) VALIDATE cleanly but never evaluate — unresolvable paths are truthy (both branches saw the true-node serve regardless of content), and `$regex` on them errors the request outright (null response, no fallback). Only `metadata.*` conditions dispatch reliably; pi/no-mistakes send static `cf-aig-metadata`, so per-phase body-content branching has no working zero-patch path. Keep route conditions metadata-only until CF ships body matching.

### Custom providers (gateway BYOK, dashboard-only management)

REST `/ai-gateway/...` surfaces routes/logs only — **custom providers are
dashboard-edited**, not token-manageable. URL segment beats shared rules:
`custom-<name>/<version-tag>` where `<version-tag>` must be re-supplied in the
URL (e.g. `custom-zai-coding/v4`) — the gateway strips trailing version-like
segments from the base_url. Confirmed segments: `custom-aihubmix/v1`,
`custom-together/v1`, `custom-deepinfra/v1` (upstream 404s on all shapes — base
URL suspect), `custom-friendli/v1`, `custom-zai-coding/paas/v4`,
`custom-commandcode/v1`, `custom-nvidia-nim/v1`, `custom-phoenixgrove/v1`,
`custom-opencode-zen/v1`, plus native `openrouter/` + `google-ai-studio/`.
DYNAMIC-route caveat: model nodes naming bare custom-provider names
(`aihubmix`, `deepinfra`, `friendli`) error `Provider not found` — use the
`custom-` prefix form.

### In2.5 discounts / billing states (2026-09-04)

- aihubmix: glm-5.3 discount — keep lane 1 in `high`.
- friendli: BYOK key repaired; credits live on team `fndycazh1NMA` but the
  stored key needs to be a **team-scoped** key (dashboard) before billing
  succeeds.
- deepinfra: `$10 credits` exist, but the provider 404s everywhere; base URL
  correction pending captain.
- opencode-zen: confirmed flaky (`500/401` intermittent) on gemini lanes.
- commandcode: healthy; monthly limit resets Sept 12.
- openrouter `thinkingmachines/inkling:free`: agentic-harness-gated upstream —
  excluded from all gateway dynamic routes (kept in pi's local chain).
- together: `$10` credit added; catalog confirmed cheap (glm-5.3 $1.4/$4.4,
  glm-5.3-Flash $0.15/$0.50, FP8/FP4 rate $0) — lane usable once credits clear.

### OpenRouter stealth models — routing quarantine (2026-09-25)

- **`stealth/space-bunny-alpha` is quarantined from all routing (captain order 2026-09-25).**
  Free OpenRouter stealth preview (released 2026-09-23): 1M context, 524K max
  output, multimodal input, mandatory reasoning, tool calls, $0 preview pricing.
  The captain judged it unusable for interactive agent work — tangents,
  unrelated topics, and incorrect tool use — so it was removed from the CF
  `dynamic/TUI` head (removal-time version `cce0c37c-48dd-44a3-aa7e-e0739abcd85c`)
  and from the live Vercel `vmc/tui` ladder. The `dynamic/TUI` head has since
  moved on (2026-10-01: active version `b10b4878-a241-4fcb-9b02-cf18abba89cb`,
  START routes to `custom-nvidia-nim/z-ai/glm-5.3` — see the NIM wave section).
  Do not re-add it to any route without explicit
  captain approval. Source: https://openrouter.ai/stealth/space-bunny-alpha

## pi + opencode wiring for dynamic routes

- pi (`private_dot_pi/private_agent/models.json`): provider `CfAiGw`
  with baseUrl `…/opencode/compat`, `api: openai-completions`, gateway token,
  `cf-aig-gateway-id` header, and model keys `dynamic/TUI|dynamic/high|dynamic/pr-gate|dynamic/vision`.
- pi (`~/.pi/fallback-chains.json`): `default` ⇒ single `CfAiGw/dynamic/TUI`;
  `gate` ⇒ single `CfAiGw/dynamic/pr-gate`.
- opencode (`dot_config/opencode/private_opencode.json.tmpl`): provider `CfAiGw`
  with the four dynamic-route model keys; top-level `model` = `CfAiGw/dynamic/TUI`;
  agent/category chains unchanged (fallback jsonc tail unchanged).

## Gateway route node types beyond the linear ladder (2026-09-05)

RouterModule nodes beyond `model`/`start`/`end`, from the CF dynamic-routing
reference:

- `percent` — probabilistic split across outputs (A/B, gradual rollout).
  Stateless per request. The valuable shapes for the fleet: canarying a
  cheaper lane on 5–10% of TUI traffic before re-ordering the ladder
  (evidence over paper prices), and splitting shared account-wide rate pools
  (e.g. the ~40 RPM nvidia-nim nemotron family) across two key entries.
- `conditional` — if/else on expressions over the request body, headers, or
  custom metadata (e.g. `user_plan == "paid"`). The high-value node for us:
  attach metadata like `crew=firstmate` / `crew=mybrain` / `class=gate` at the
  harness layer and ONE route can dispatch firstmate interactive → high,
  secondmate/telegram → TUI, review/gate traffic → pr-gate — no new provider
  entries per agent. Conditions on model ids (e.g. starts-with
  `claude-fable`) also let one route serve multiple lane families by name.
- `rate_limit` / `budget_limit` — enforce per-key/per-period request or cost
  quotas whose breach walks the node's fallback edge instead of failing:
  self-limiting guardrails on subsidized lanes so a runaway agent can never
  drain a plan window faster than the chain can re-route.

## Budget-access playbook (2026-09-05 pricing facts)

Ranked cheapest-first for accessing openai/anthropic/xai/kimi-class traffic
without the $100+/mo native-subscription seats:

- **OpenRouter PAYG + `:free` trio**: 5.5% platform fee on credit purchases
  ($0.80 min per purchase), zero token markup — provider list rates pass
  through. Free-model ceiling 50 req/day, **1,000/day after a $10 deposit**
  (one-time, never expires) at 20 RPM. Separate 1M-requests/mo PAYG band
  before a 5% per-request fee. `openrouter/free` router picks arbitrary free
  models; `:floor` routes to the cheapest provider for a chosen model;
  `max_price` caps spend per call. Below ~$15/mo the $0.80 floor dominates
  (5–25% effective tax); above ~$50/mo single-provider, a direct key beats
  OpenRouter by the 5.5%; above ~$5k/mo, negotiated enterprise tiers win.
- **Direct provider credits** (OpenAI $5 min, Anthropic $5 min, xAI, Kimi
  API): per-token, no platform fee, no subscription. Right choice above
  ~$50/mo per provider.
- **Plan/subsidized lanes already in the chains**: z.ai Coding Lite ($18/mo),
  opencode-zen console free (~200/day), PGS coding-tester plan (glm-5.3-flash + deepseek-v4-flash-0731 plan-subsidized — verified 2026-09-01), GOAT
  monthly pool (resets Sept 12), aihubmix glm-5.3 discount (TUI lane 1),
  together `$0` FP8/FP4 quantized GLM items, nvidia-nim nemotron (free, 40
  RPM account-wide), cerebras paygo ($5 + card, big TPM small RPM).
- **Google AI Studio**: $5 min via AI Studio, then $0.15/$0.50 MTok flash —
  strongest budget agentic lane (1M ctx), reachable natively through pi's
  `google-generative-ai` api type.
- **Cursor: has no BYOK/per-token bridge.** Seat-based subscription,
  workstation-scoped identity, machine-locked; wire it at most as a paid TUI
  lane, never a model lane.

## OpenCode zen free-tier client gating (2026-10-05, live-verified)

The zen FREE tier is locked to the OpenCode client identity; paid zen is open BYOK.

- **Proof (2026-10-05):** curl with the gateway token gets `403 FreeTierError:
  "OpenCode's free tier can only be used from within OpenCode"` on every
  probed free lane — `ling-3.1-flash-free`, `nemotron-3-ultra-free`,
  `mimo-v2.5-free` (all exist-but-gated; a `cf-aig-metadata` header copied
  from opencode's own config does not bypass). Paid `glm-5.2` via the same
  curl: 200 in 2.2s. `fledge-alpha-free` completes from inside a real
  `opencode run` (exit 0), so the gate passes in-app.
- **Generalizes the LongCat audit-blind note below:** this is zen free-tier
  POLICY, not a per-model quirk. Every `-free` zen lane is curl-locked and
  invisible to the scheduled audit.
- **Routing rule (extends the opencode-go session-gate precedent in the
  provider table above):** zen free lanes belong ONLY as direct harness
  provider entries — opencode.json `.provider["opencode-zen"].models`
  (which already lists `mimo-v2.5-free`, `nemotron-3-ultra-free`,
  `deepseek-v4-flash-free`, `fledge-alpha-free`) — never as gateway
  dynamic-route elements. A route-forwarded request loses the caller
  identity, so a locked free rung is a suspect-403 for ALL consumers via
  the route, opencode included (unverified by forced failover — don't
  force). pi cannot pass the gate at all (not an opencode client) — pi
  keeps zen PAID lanes only.
- **Lock scope on current routes (updated 2026-10-05 after captain-ordered
  removals):** dynamic/TUI no longer carries ANY zen element (v b10b4878's
  mimo-v2.5-free + glm rungs removed; new v 9e1b829d) and dynamic/pr-gate's
  `zen/nemotron-3-ultra-free` rung is gone (new v b7002724, GOAT/PGS GLM
  head). The removed zen models were re-homed to opencode's own fallback
  config stage 0 (in-app identity passes the gate). Remaining zen route
  nodes: pr-reviewer tail `glm-5.2` and vision `gemini-3.5-flash` (PAID,
  curl-open — lock does not apply). dynamic/test was deleted from the
  gateway 2026-10-06 (captain order; its only rung was locked
  `zen/nemotron-3-ultra-free`).
- **Route-adjacent provider findings (2026-10-06):** `custom-zai-coding`
  provider path 404s at the gateway (unusable as a route element until
  repaired); GOAT (commandcode) and PGS (phoenixgrove) subscriptions
  reported insufficient credits on this date (volatile — live truth is the
  vendor dashboard / quota-axi, not this file). In-app zen also serves only
  `glm-5.1` of the paid GLM trio — `glm-5.2`/`glm-5.3-flash` server-error
  in-app while serving fine on the gateway-token path.
- **zai-coding repair (2026-10-24):** superseding the 2026-10-06 404 finding
  above — the route's base URL was mis-pointed and its key reclassified
  Standard by Z.AI's Oct-16 key-type split; the route now carries base
  `https://api.z.ai/api/coding` + a Personal Coding Plan key and serves
  glm-5.3 + glm-5.3-flash (200s verified through the gateway). A `zai`
  Standard-API provider block (route `custom-zai-std`) is added to opencode
  config but kept in `disabled_providers` pending the captain creating that
  dashboard route.

## StepFun Step-5-Preview (2026-10-08, live-verified)

StepFun's (阶跃星辰, Shanghai) flagship, announced 2026-09-20: sparse MoE
600B total / 27B active (~4.5% sparsity), 92 narrow-deep layers, text-only
output (input accepts text + image, up to 60/request billed at 400
tokens/image, + video ≤128MB / ≤5min recommended), 1M-token context via
Sparse GQA with block-wise token merging. Skips the 4.x line entirely
(3.7-Flash → 5). Pitch: "advancing the Pareto frontier" — frontier-adjacent
intelligence at a fraction of frontier task cost (Artificial Analysis
Intelligence Index 44 v4.3.2, 24th of 200, level with Kimi K3, 1 behind
GLM-5.3; AA ranks it top-3 open-weight). Long-horizon agentic focus: tested
on 24-hour runs (GPU kernel optimization 508 TFLOPS vs Opus 5's 493;
automated Qwen3-30B post-training 53.3%→60% AIME24).

### Reachable today through the openrouter lane

`openrouter/stepfun/step-5-preview` is LIVE (verified 2026-10-08 via the
OpenRouter API): context_length 1,000,000, **passthrough pricing** — $1.00/M
in / $2.70/M out, matching StepFun direct with no markup — plus tool
calling (parallel), structured outputs, temperature/top_p/frequency_penalty,
reasoning + reasoning_effort, streaming. The existing CF AI Gateway
`opencode` openrouter provider lane serves it with no gateway changes.
models.dev (opencode discovery) carries four StepFun nodes — `stepfun`
(China), `stepfun-ai` (Global), and the two `step-plan` Claude Code
variants — all `@ai-sdk/openai-compatible` with `STEPFUN_API_KEY`; Global
$1.00/$2.70, China $0.959/$2.741, cache-read $0.05/$0.048; effort
low/medium/high; interleaved reasoning in `reasoning_content` (same
pattern as DeepSeek).

### Direct platform (platform.stepfun.ai)

Published pricing (rare for a preview launch): **$1.00/M input (cache
miss), $0.05/M cache-hit input (95% discount), $2.70/M output — the
reasoning trace is billed as output**. Free credit first, then paid
balance. Max output 64K (HF card: default 32,768, configurable 131,072 —
treat 64K as the platform contract); `max_tokens` defaults to INF (the
model self-determines); prompt caching supported. Rate limits tier by
cumulative cash top-up (vouchers don't count): V0 <$15 = 5 concurrency /
100 RPM / 500K TPM; V1 $15-69 = 20 / 400 / 2M; V2 $70-299 = 30 / 600 /
3M; V3 $300-1,499 = 40 / 800 / 4M; V4 ≥$1,500 = 130 / 2,600 / 13M.
OpenAI-compatible Chat Completions (plus a Messages API and audio/image
generation endpoints); reasoning effort via `reasoning_effort`
(low/medium/high) or `output_config.effort` on the Messages API.

### Benchmarks + caveats (StepFun-published unless noted)

- **DeepSWE v1.1 67.7 — leads open-weight** (K3 67.5, GLM-5.3 66.9; Opus
  5 74.0 and GPT-6 Astra 74.1 sit above it).
- Terminal-Bench v2.1 85.0; **Terminal-Bench v4 33.3 — trails Opus 5's
  52.3**: hard interactive coding is NOT its class.
- **FrontierFinance 66.4 — the standout**: beats GPT-6 Astra (55.0), near
  Opus 5 (69.7). GDPval-AA 1566-1571, BrowseComp 88.7, GPQA Diamond
  93.5%, HLE 46.5%.
- StepCodeBench 49.0 (in-house, 553 repos / 33 langs) vs K3 43.9.
- **Verbose output:** AA's evaluation burned 160M output tokens vs a 92M
  median — verbosity inflates the expensive side of the bill ($2.70/M
  out). AA cost per index task $0.71; Vals AI $2.63/test. Speed: 99.8
  tok/s output, TTFT 2.96s.
- No tech report yet; all benchmarks self-reported except AA's index.
- StepFun claims ~1/8 of Claude Opus 5 per-task cost (methodology
  undisclosed).

### Weights

LIVE on HuggingFace (SHSLab/Step-5-Preview-BF16, posted 2026-09-20 —
earlier than the announced Oct 15). **License is `license:other` with NO
LICENSE FILE in the repo; the README names a "StepFun Community License" —
NOT Apache 2.0, terms unverified**; treat as restricted until read.
Deploy scale: BF16 8×H100 80GB (1.2TB), FP8 4×H100 (600GB, coming), INT4
4×A100 (300GB); vLLM/SGLang support, reasoning parser `stepfun`.

### Verdict

**PAYG rotation candidate via the openrouter lane — not a free lane.**
Strongest fit: long-context reasoning and finance/knowledge-heavy work,
where its benchmarks stand out. Caveats before it touches fleet pipeline
roles: verbose-output billing, the OpenRouter funnel's pi-shaped-request
403 risk (the 2026-09-15 inkling lesson), and JSON discipline unproven —
same TRIAL posture as the fledge/longcat entries: interactive evaluation
first, no no-mistakes pipeline roles until verified. Cache-hit economics
(95% input discount) favor long-agent context-reuse patterns.

## Ling (InclusionAI) evaluation (2026-10-05)

- **Zen 3.0 lanes are DEAD:** `ling-3.0-flash-free` curl → 400 "Model is
  unavailable" (tiny likewise); snapshot rows removed. Zen `/models`
  (84 ids) now lists only `ling-3.1-flash-free` among ling — exists but
  free-tier-gated (section above), and NOT yet in the global
  opencode.json zen models map, so `opencode run -m
  opencode-zen/ling-3.1-flash-free` fails client-side
  (ProviderModelNotFoundError) until the entry is added there.
- **OpenRouter `inclusionai/ling-3.0-tiny:free` is GONE** from the listing
  (snapshot row removed).
- **`openrouter/inclusionai/ling-3.0-flash-sante:free` — VERIFIED FREE LANE
  (2026-10-05):** basic completion 200 in 1.7s; tool calling VERIFIED
  (finish_reason=tool_calls, `get_weather({"city":"Tokyo"})`, 1.17s);
  instructed JSON discipline VERIFIED (clean raw JSON object, no fences);
  native structured outputs UNSUPPORTED (Novita 400 "model does not
  support feature: structured-outputs"); reasoning model
  (reasoning_details + reasoning_tokens). Served by Novita, cost 0.
- **Other openrouter ling lanes:** `ling-3.0-flash` / `-vl` (multimodal
  text+image+video) / `-fin` are PAYG; `ling-3.1-flash` (262144 ctx)
  lists 0/0 pricing but 429 upstream rate-limited on both probe retries
  (shared Novita pool) — serving unverified, kept out of the snapshot.

## LongCat-2.5-Preview on opencode-zen (added 2026-09-27)

Meituan's LongCat-2.5-Preview launched September 25, 2026 — sparse MoE
(~1.6T total / ~48B active), 1M context, 128K max output, multimodal (text +
image), reasoning toggle, tool calling. Open weights: no (2.0 was MIT;
2.5-Preview is closed). API at `api.longcat.chat` (OpenAI + Anthropic
compatible).

### On opencode-zen (free tier)

- Model ID: `longcat-2.5-preview-free`
- **Free for "limited time"** — no published end date; aggregator reports
  suggest ~2 weeks from Sep 25 (so ~Oct 9). Treat as time-bombed.
- **Unlimited** monthly + 5-hour request limits (same treatment as Space
  Bunny Free).
- **Zero data retention** (0 days, not used for training).
- Exposed under both `opencode/` (Zen) and `opencode-go/` (Go subscription,
  does not consume Go dollar allowance).
- **Audit blind spot:** `dynamic-audit.mjs` cannot probe it — curl gets
  `FreeTierError 403: "OpenCode's free tier can only be used from within
  OpenCode"`. The free tier is locked to the opencode app identity; gateway
  token + cf-aig headers don't bypass it. Lane health for this model is
  invisible to the scheduled audit.

### PAYG pricing (direct LongCat API, not through opencode)

Promotional "limited-time discounted rate":

| Token type | $/M tokens | ¥/M tokens |
|---|---|---|
| Uncached input | 0.30 | 2 |
| Cached input | 0.006 | 0.04 |
| Output | 1.20 | 8 |

For comparison, LongCat-2.0 PAYG was $2/$8 (5–7× higher). The promotional
rate is not yet wired for PAYG through opencode.

### Benchmarks (LongCat-2.0 — 2.5-Preview has no published benchmarks yet)

| Benchmark | LongCat-2.0 | Gemini 3.1 Pro | GPT-5.5 | Claude Opus 4.8 |
|---|---|---|---|---|
| Terminal-Bench 2.1 | 70.8 | 70.7 | 73.8 | 78.9 |
| SWE-bench Pro | 59.5 | 54.2 | 58.6 | 64.3 |
| SWE-bench Multilingual | 77.3 | — | — | 80.5 |
| IFEval | 90.0 | — | — | — |
| GPQA-diamond | 88.9 | — | — | — |

Competitive with frontier models on coding/agentic tasks, slightly below top
tier (Claude Opus 4.8). Strong agentic: FORTE 73.2, BrowseComp 79.9.

### TUI chain head advisory

**As TUI head (opencode-zen route):** Good **while free** — strong
coding/agentic model, 1M context, 128K output, unlimited quota, zero
retention (privacy-safe for private repos). Already on the opencode-zen
provider the TUI uses.

**Caveats:**
1. Free window is ~2 weeks with NO published end date — could end without
   warning. When it ends, the PAYG promotional rate ($0.30/$1.20) is not
   wired through opencode, so the lane would simply vanish.
2. Audit-blind — `dynamic-audit.mjs` gets 403; lane health is invisible to
   the scheduled audit. Only a live completion from inside opencode can
   confirm it's serving.
3. No fallback chain path — CF AI Gateway BYOK gets 403 (same free-tier
   lock), Vercel AI Gateway doesn't list it. PAYG direct from
   `api.longcat.chat` would need its own provider config + BYOK key (opencode
   has a built-in `longcat` provider type; separate effort to wire).

**Recommendation:** Use as an interim head on the opencode-zen route for
evaluation while free. Do not make it a load-bearing chain node until either
the free window is confirmed permanent or the PAYG path is wired through
opencode with a LongCat API key.

## Auth-shape clarifications (2026-09-05)

- **pi-signed** is not a different harness: it is the signed wrapper identity
  of the pi coding agent (exact `pi-signed` wrapper parent around the Pi
  binary, foreground name `pi-launcher`). Firstmate records the identity as
 -is and refuses rather than silently falling back when the wrapper is
  missing. The signed wrapper is what keeps the launch provenance legitimate;
  there is no separate provider behind it.
- **OpenRouter PAYG vs subscriptions**: OpenRouter gives *API-key pass-through
  list pricing*, which is NOT the same as a harness subscription rate — you
  pay the provider's listed per-token price (their $186/mo-example is
  identical either way) plus OpenRouter's 5.5%. Harness/OAuth subscriptions
  (Claude Code 5-hour windows, Codex/Cursor seats) are different accounting
  systems with their own subsidized lanes and can be *cheaper per hour of
  agent use* than PAYG when the model is subscription-exclusive. They are a
  per-seat recurring fixed cost; our budget goal is to stay per-token and let
  `TUI`'s plan-subsidized lanes absorb interactive volume.
- **Harness-recognition gates** are a real auth-shape class to watch:
  openrouter gate-checks the calling harness before honoring some price bands
  (verified: `thinkingmachines/inkling:free` 403s through the gateway because
  the harness signature doesn't survive the hop; same model works from pi
  directly, or from Ori Harness). Budget implication: harness-gated models can
  only be reached via their recognized client, so "one harness for everything"
  is not a pricing win — per-(harness, provider) headphones stay necessary
  where the gate exists.
- **Inkling free endpoint = a TM research program, not a free tier
  (2026-09-14 production data):** OpenRouter's routing funnel admits only
  requests it classifies as agentic harnesses (TM's announcement names Claude
  Code, Codex, Hermes Agent, Ori — criteria undocumented; pi passed a live
  one-shot smoke but no-mistakes' shaped gate request got `403: inkling:free
  is only available on agentic harnesses — OpenRouter's routing funnel
  rejects pi as non-agentic`, so the verdict is not reliably controllable
  from client signature alone). The free endpoint's terms also log all
  prompts/outputs (disassociated) for TM model improvement and forbid
  confidential/personal data — repository diffs and review content must
  never ride it. Verdict: unsuitable for no-mistakes gate traffic even when
  the funnel accepts a request; personal agentic experiments via pi direct
  only, paid tier ($0.95/$4.05) for anything sensitive or
  production-facing. Honest attribution headers (pi provider entry
  `headers`) are untested; impersonating a recognized harness (e.g. Ori) to
  pass the funnel is off the table.

## Harness fleet admin cost (2026-09-05)

Verified-shape notes for standing up each additional TUI in the fleet,
roughly uniform: install once (npm/curl), login once (browser/OAuth or key
paste into its native provider dir), then quota-axi picks headroom up
automatically from its local auth dir (claude/codex/opencode/grok/kimi/
cursor providers are all already-read). Recurring maintenance is version
upgrades plus trust-dialog acceptance on fresh worktrees; no recurring
provider-edit work is added per harness (all harnesses point at the same
`CfAiGw` provider entry, so dynamic-route lane changes stay
config-free).
## Deterministic dynamic-route audit (updated 2026-09-25)

`~/.config/opencode/scripts/dynamic-audit.mjs` (source: dotfiles
`dot_config/opencode/scripts/executable_dynamic-audit.mjs`) is the
fully deterministic audit of the `CfAiGw` routes — no LLM step exists;
LLM interpretation happens only when the captain interrogates it, reading the
audit log rather than re-probing the gateway. (Scheduled hourly via the
shipped `dynamic-audit.timer` systemd user timer — see Usage below.)

**Why the tests exist:**

1. `config-drift` checks that the catalog's purpose routes are present in
   `dot_config/opencode/private_opencode.json.tmpl` and `~/.pi/agent/models.json` (the pi
   file stores CfAiGw models as an array of `{id,name}`; harness-specific extra
   routes are allowed), and that the `default`/`gate` chain entries in
   `~/.pi/fallback-chains.json` still reference the purpose list. Catches
   route renames made dashboard-side, stale agent configs, unresolved merges
   in the chains file, and purpose entries dropped from the catalog without a
   code change.
2. `route-probe` sends one fixed 4-token completion (`dynamic/<route>`) per
   route and logs HTTP code, latency, the upstream model id each route served,
   and `retry-after` / `cf-aig-status` headers on 429/5xx. 429/5xx/timeout is
   recorded as *routing evidence*, never a tool failure — repeated
   `status":"limited"` on a route is a lane-health fact, not a broken audit.

**Log (the interrogation substrate):** append-only JSONL at
`~/.local/state/opencode-fleet/dynamic-audit.jsonl`:

```
{"ts":"…","test":"route_probe","route":"dynamic/high","status":"ok","http":200,"latency_ms":589,"served_model":"z-ai/glm-5.3"}
```

`served_model` history is ground truth for which upstream each route currently
maps to; diff it against the "Dynamic routes" purpose definitions when
rebuilding routes. `config_drift` events name the exact file and key so a
rebuild starts from the diff.

**Shared D1 mirror (2026-09-25):** every `route_probe`, `provider_window`
summary, `config_drift`, and `audit_error` event is also appended to the
Cloudflare D1 `provider-catalog` database (id
`9979fd5f-4b7a-483f-96cf-976f846000c6`) in the append-only `observations`
table; route inventory and model status live in `routes`, `route_models`, and
`models` (schema and seed: `references/d1/schema.sql`, `references/d1/seed.sql`).
Set `PROVIDER_CATALOG_D1=off` to disable the mirror for one run; a mirror
failure is audit exit 2 because the shared catalog is the durable sink.
Routinely updated availability/performance facts are read from D1, not
re-shipped as skill edits; the skill keeps only the stable schema, seed, and
policy. Read it with e.g.
`wrangler d1 execute provider-catalog --remote --command "SELECT subject,metric,value_text,ts FROM observations ORDER BY id DESC LIMIT 20"`.

**D1 auth (2026-09-26):** all D1 operations — database creation, schema/seed
execution, audit-mirror writes, and read queries — go through the local
`wrangler` CLI authenticated with the interactive OAuth login (`wrangler
login`; account `a7fa198dd5b359a187c671064fe6b36e`, scope `d1 (write)`;
credentials stored at `~/.config/.wrangler/config/default.toml`). No API
token is created, stored, or used for D1. `CF_AI_GATEWAY_TOKEN` is a separate
scoped API token for AI Gateway route mutation only and cannot serve D1.
Fleet nodes that run this audit must either run `wrangler login` with d1
scope or set `PROVIDER_CATALOG_D1=off` in the audit environment; otherwise
every hourly audit run exits 2 on the mirror failure. The audit's scheduled
systemd units also need `CF_AI_GATEWAY_TOKEN` and `VERCEL_TOKEN`; for
timer-driven runs set them in `~/.config/opencode/provider-catalog.env`
(KEY=VALUE lines, no export, user-readable only), which the units load via
`EnvironmentFile=`.

**Usage:**
- Intended schedule: hourly via the shipped `dynamic-audit.timer` systemd user timer (runs `node ~/.config/opencode/scripts/dynamic-audit.mjs`, `Persistent=true`), exits 0 clean / 1 drift / 2 machinery failure — transient 429/5xx/timeout never fails the tool, they're evidence the skill reads.
- `tail -F ~/.local/state/opencode-fleet/dynamic-audit.jsonl` to follow.
- Interrogation (captain-triggered, interactive): aggregate `route_probe` events per route — `served_model` counts, latency percentiles, 429/limited frequency/retry-after rate — and check the ladder against the purpose definitions in "Dynamic routes" above.
- **LLM proposals are interactive-only:** the captain triggers them on request ("interrogate the audit"); there is no scheduled LLM step. Any LLM run reads
  these logs — never re-probes the gateway on its own authority.

### Why the tests exist (design rationale)

The catalog reacts to invisible churn: dynamic-route contents change dashboard-side only, provider windows exhaust silently, and the last human-visible signal is often a failed chain somewhere. Recording each route's served_model per test run plus the provider availability aggregate gives every lane a *replayable history* of when the route healthy and who served it — the same ground truth `quota-axi` provides for quota, here for route/availability identity.

### Test 3: `provider_window` — the availability probe

`dot_local/bin/big-pickle-watch.sh` (source: `~/.local/bin/big-pickle-watch.sh`, cron-entry: * per-minute, both direct zen route + gateway BYOK lane, CSV). It is the design template the audit extends:

| Column | Curl response dependency |
|---|---|
| ts | wall-clock test start (ISO-8601) |
| route | direct | gateway which of two parallel lanes |
| http_code | probe return code (000 = never connected) |
| result | ok | limited | error | timeout (the four cardinal outcomes, categorizing every curl exit) |
| latency_ms | curl `%{time_total}` |
| err_type | upstream's own error.type field — the direct route's canonical exhaustion signal (`FreeUsageLimitError`) |
| retry_after_s | the strongest server-side signal, `Retry-After` from 429s |
| rate_headers | ratelimit/exhaustion headers preserved for trend reading |

The audit (`executable_dynamic-audit.mjs`, Test 3) folds this CSV into a
`provider_window` log event per route every hour with 24h ok/limited/timeout
aggregates: a single JSONL record per route telling a reviewing agent what the
last day of lane health actually looked like without reading the raw minutes.

Design principles (applies to both):
- **Write everything down, decide nothing.** The scheduled layer never mutates
  the gateway, routes, or provider config; scheduled logs are committed to disk
  for later review.
- **LLM proposals only on manual interrogation:** the captain (or the agent
  reading the skill after captain's request, via structured review) examines
  the logs and drives route-adjustment edits; any LLM formulation is a read of
  the record, and then proposes for human confirmation.
- **Both logs are cheap and structure-stable:** the audit log is JSONL keyed by
  `test` (`route_probe` / `config_drift` / `provider_window`); the CSV has a
  fixed 10-column header (see script header), published as a stable format
  others can parse.

## TUI route credit check — which ladder provider to top up (added 2026-09-26)

One question — "which of the TUI dynamic-route providers is out of credits
that I need to top up?" — has a one-command answer for three of the four
ladder providers, plus a curl fallback for the fourth:

```
quota-axi
```

### Ladder node → provider → quota-axi id

The `CfAiGw/dynamic` TUI ladder (nodes 1–9) draws from four quota-bearing
providers. Map every node to its quota source before reading any status:

| Ladder nodes (models) | Provider | quota-axi id | Fallback when quota-axi is blind |
|---|---|---|---|
| 1–3 `glm-5.1`/`glm-5.2`/`glm-5.3-flash` (custom-opencode-zen) | opencode (CF AI Gateway) | `opencode` | — quota-axi authoritative (monthly + 5h + weekly windows) |
| 4, 6, 7 `zai-org/GLM-5.1`, `GLM-5.2`, `z-ai/glm-5.3-flash` (custom-commandcode) | commandcode GOAT | `commandcode` | — quota-axi authoritative (weekly + monthly windows) |
| 5, 8 `glm-5.2`/`glm-5.3-flash` (custom-phoenixgrove) | Phoenix Grove plan | **broken in quota-axi** | curl `/v1/usage` (below) |
| 9 `z-ai/glm-5.1` (openrouter) | openrouter | `openrouter` | — quota-axi reports remaining balance % |

Read per-provider `exhausted_now` flags and reset timestamps. A lane failing
429 "Account budget exceeded" while quota-axi shows 0% on that provider is a
**top-up need, not a route fault** — do not rebuild routes over it.

### Phoenix Grove fallback (quota-axi cannot parse the plan window)

quota-axi v0.1.30 reads `PHOENIXGROVE_API_KEY` (PAYG) or `PGS_API_KEY`; the
active **plan** key is exposed as `PHOENIXGROVE_CODING_PLAN_API_KEY`
(`pgsk_plan_…`), which quota-axi never reads, and the PAYG key in
`PHOENIXGROVE_API_KEY` is dead (rejected). Until the upstream tool learns the
plan `/v1/usage` shape, check directly:

```
curl -s https://api.pgsgrove.com/v1/usage \
  -H "Authorization: Bearer $PHOENIXGROVE_CODING_PLAN_API_KEY"
# → {"weekly_used_percent":0,"daily_used_percent":0,"weekly_resets_at":"…","daily_resets_at":"…"}
```

`weekly_used_percent`/`daily_used_percent` at ~100 means top up (or wait for
the named reset). The `*_resets_at` timestamps can lag; trust the percents.

### D1 mirror of quota facts — inquire and update

The `provider_window` audit events (24h lane-health aggregates) land in the
D1 `provider-catalog` observations table — the history half of the credit
picture (quota-axi = now, D1 = trend). Query recent lane health:

```
wrangler d1 execute provider-catalog --remote \
  --command "SELECT subject,metric,value_num,ts FROM observations WHERE kind='provider_window' ORDER BY id DESC LIMIT 18"
```

D1 access uses the interactive `wrangler login` OAuth — no `CLOUDFLARE_API_TOKEN`
or D1-capable token is needed or minted (see "D1 auth" above). Scheduled
writes happen only through the two scripts: `dynamic-audit.mjs` (append-only
observations) and `d1-registry-refresh.mjs` (route inventory + one
`registry_refresh` observation recording ladder drift). There is no manual
UPDATE path by design — rerun the scheduled scripts to refresh.

## Failure signatures & diagnostic queries (2026-09-19)

When investigating provider/gateway failures, recognize these signatures:

### Known failure patterns

| Signature | Meaning | Action |
|---|---|---|
| **Fixed-duration ~274s timeout** | Gateway/edge cutoff (CF AI Gateway limit) | Route failed upstream; check provider window |
| **Prose output before JSON fence** | Model contract fragility (gemini-2.5-flash) | Retry; documented quirk, not a lane change |
| **`model` column NULL in agent_invocations** | Historical gap (pre-no-mistakes v1.72) | Model attribution unavailable; step, provider, error_type, and failure counts remain usable |

### Diagnostic query process (pull-based)

When diagnosing step failures with unknown model attribution:

1. **Query no-mistakes state for failed invocations with timestamp window:**
   ```sql
   SELECT
       step,
       model,
       provider,
       error_type,
       MIN(ts) as earliest_failure,
       MAX(ts) as latest_failure,
       COUNT(*) as failures
   FROM agent_invocations
   WHERE status = 'failed'
     AND ts > datetime('now', '-60 minutes')
   GROUP BY step, model, provider, error_type
   ORDER BY failures DESC;
   ```
   Use the `earliest_failure` and `latest_failure` timestamps in Step 2.

2. **Cross-reference with dynamic-audit for route attribution:**
   ```bash
   # Two-pass query: attributed (exact model match) + unattributed (non-ok, no model)
   # Labeled separately so unattributed failures are not falsely attributed to the model
   model_id="<model-id-from-step-1>"
   earliest="<earliest-failure-ts>"
   latest="<latest-failure-ts>"

    # Pass 1: Model-correlated — exact model match
    jq -c --arg model "$model_id" --arg earliest "$earliest" --arg latest "$latest" '
      select(.test == "route_probe") |
      select(.ts >= $earliest and .ts <= $latest) |
      select(.served_model == $model) |
      {ts, route, served_model, status, http, cf_aig_status, retry_after_s, evidence: "model_correlated"}
    ' ~/.local/state/opencode-fleet/dynamic-audit.jsonl

   # Pass 2: Unattributed — non-ok status with no served_model, labeled as such
   jq -c --arg earliest "$earliest" --arg latest "$latest" '
     select(.test == "route_probe") |
     select(.ts >= $earliest and .ts <= $latest) |
     select(.served_model == null and .status != "ok") |
     {ts, route, served_model, status, http, cf_aig_status, retry_after_s, evidence: "unattributed"}
   ' ~/.local/state/opencode-fleet/dynamic-audit.jsonl
   ```
   Note: Unattributed records (null `served_model`, non-ok status) may include failures from unrelated routes. Do not interpret them as model-specific evidence. Use them only as ancillary signals after consulting `provider_window` aggregates and correlating with route-to-model mappings if available.

3. **Interpret:**
   - **Model-correlated records:** If `served_model` matches the requested model, these identify route behavior for that model. Invocation/provider attribution requires a verified provider-to-route mapping.
   - **Unattributed records:** Non-ok status without `served_model` — may belong to any route. Correlate by timestamp with other evidence, or discard if no mapping exists.
   - If route status was `limited` (HTTP 429) or retry evidence present → rate limit or routing constraint; verify provider window before concluding exhaustion.
   - If route status was `error` alone → route failed, but not proof of provider exhaustion.
   - If NULL model in invocations → model attribution unavailable; rely on model-correlated audit records plus any unattributed signals you can correlate.

**Read-only constraint:** Never modify no-mistakes state. These queries only read existing diagnostic data.

## Vercel AI Gateway (2026-09-20)

Vercel AI Gateway is a **zero-markup** multi-provider gateway with 376+ models
from 47 providers. It serves as the fallback to Cloudflare AI Gateway, solving
several CF weaknesses (Anthropic paths, Cursor support, cost-based routing,
proper error handling). The `AI_GATEWAY_API_KEY` env var authenticates all
inference and management requests; the model catalog endpoint (`GET /v1/models`)
requires no auth.

**Base URLs by API surface:**

| API | Base URL | Use case |
|---|---|---|
| OpenAI Chat Completions | `https://ai-gateway.vercel.sh/v1` | General OpenAI-compat |
| OpenAI Responses | `https://ai-gateway.vercel.sh/v1` | Responses API |
| Anthropic Messages | `https://ai-gateway.vercel.sh` | Claude/Anthropic native |
| OpenResponses | `https://ai-gateway.vercel.sh/v1` | Provider-agnostic REST |

**Dedicated harness surfaces** (set up via `vercel ai-gateway` CLI one-command
config — each gets its own endpoint shape):

| Harness | URL | Why |
|---|---|---|
| Claude Code | `https://ai-gateway.vercel.sh/claude-code` | Anthropic-compat with Claude Code model catalog |
| Codex | `https://ai-gateway.vercel.sh/codex/v1` | OpenAI-compat + `/codex/v1/models` shape |
| Cursor | `https://ai-gateway.vercel.sh/cursor/v1` | Normalizes non-spec Cursor bodies |
| OpenCode | `https://ai-gateway.vercel.sh/v1` (provider entry) | OpenAI-compat |
| Kimi CLI | `https://ai-gateway.vercel.sh/v1` (provider entry) | OpenAI-compat |
| Coding agent (generic) | `https://ai-gateway.vercel.sh/coding-agent/v1` | Aider, Continue, gptme, Grok Build, etc. |

**Token:** `$AI_GATEWAY_API_KEY` (exported by `load-keys.sh` from bws;
retired copy `~/.agents/keys/retired/phillias/.vercel-gateway-key.age`). Auth via `Authorization: Bearer <key>` or `x-api-key`
header. OIDC tokens work on Vercel deployments (`VERCEL_OIDC_TOKEN`).

### BYOK (Bring Your Own Key)

Two BYOK modes:

1. **Team-level (dashboard only):** Provider credentials added in the Vercel
   dashboard → AI Gateway → BYOK section. No REST API for adding BYOK keys.
   Scoped to the team; works across all projects. BYOK requests have **zero
   markup**. Requires paid tier (purchased AI Gateway credits). If BYOK fails,
   the gateway falls back to system credentials (billed against credits).
2. **Request-scoped (programmatic):** Pass credentials per-request via
   `providerOptions.gateway.byok`:
   ```json
   "providerOptions": { "gateway": { "byok": { "anthropic": [{ "apiKey": "..." }] } } }
   ```
   Multiple credentials per provider (tried in order); multiple providers in
   one request. Bypasses dashboard-configured BYOK for that request.

**BYOK spend is metered separately and does NOT count toward budgets.** To
limit BYOK spend, enforce limits in your own code. Monitor via `GET /v1/report`
with `group_by=credential_type`.

Supported BYOK providers: Anthropic `{ apiKey }`, OpenAI `{ apiKey }`, Azure
`{ apiKey, resourceName }`, Google Vertex `{ project, location, googleCredentials }`,
Amazon Bedrock `{ accessKeyId, secretAccessKey, region? }`.

### Virtual Models (dynamic route equivalent)

Virtual Models (`vmc/<slug>`) are Vercel's equivalent to CF dynamic routes —
**CLI-managed** custom slugs that bundle a model with provider routing,
fallback behavior, observability tags, and more. More powerful than CF dynamic
routes because they support per-slug provider ordering, sort-by-cost, service
tiers, compliance, and per-provider options.

**Management:** `vercel ai-gateway virtual-models create/list/inspect/edit/remove/restore`
(CLI) or dashboard. The slug is immutable; all other settings are editable.

**Per-virtual-model settings:**

| Setting | Description | Request override |
|---|---|---|
| Provider order (`order`) | Ordered provider list to try | Virtual model wins |
| Provider restriction (`only`) | Restrict to specific providers | Virtual model wins |
| Model fallbacks (`models`) | Fallback chain | Virtual model wins, replaces request's chain |
| Sort (`sort`) | `cost`, `ttft`, or `tps` | Virtual model wins |
| Service tier (`serviceTier`) | `flex`, `priority`, or `fast` (aliases `priority`) | Virtual model wins |
| Prompt caching (`caching`) | `auto` or explicit | Virtual model wins |
| Provider timeouts | Per-provider timeout in ms | Virtual model wins |
| Required capabilities | `implicit_caching`, `vision` | Virtual model wins (replaces) |
| Compliance (ZDR, HIPAA) | Restrict to compliant providers | Tightens (either side on → on) |
| Provider options | Per-provider AI SDK options | Merges per option |
| Observability tags | Tags for spend attribution | Virtual model wins |

**Usage:** Call the virtual model's callable name as the model string in any API
surface (AI SDK, Chat Completions, Responses, Anthropic Messages); the callable
prefix depends on the model's kind — see the `vercel-ai-gateway` skill. Example:
`"model": "router/tui"` for the router-kind `tui`.

**Routing rules** (separate from virtual models): Team-wide model rewrites and
denies, managed via REST API (`GET/POST/PATCH/DELETE /v1/ai-gateway/rules`) or
CLI (`vercel ai-gateway rules add/list/edit/remove`). Rewrites apply before
virtual model resolution. Deny rules block models everywhere including inside
virtual models.

### Provider Options (per-request routing)

All options ride `providerOptions.gateway` in the request body:

| Option | Type | Description |
|---|---|---|
| `order` | `string[]` | Provider try order (e.g. `['bedrock', 'anthropic']`) |
| `only` | `string[]` | Restrict to these providers only |
| `sort` | `'cost'\|'ttft'\|'tps'` | Rank providers by cost, latency, or throughput |
| `models` | `string[]` | Fallback model chain |
| `byok` | `Record<string, Array>` | Request-scoped BYOK credentials |
| `providerTimeouts` | `{ byok: Record<string, number> }` | Per-provider timeout in ms |
| `serviceTier` | `'flex'\|'priority'\|'fast'` | Service tier intent (`fast` aliases `priority`) |
| `zeroDataRetention` | `boolean` | Route only to ZDR providers |
| `tags` | `string[]` | Observability tags for spend tracking |
| `user` | `string` | End user ID for spend attribution |
| `caching` | `'auto'` | Automatic prompt caching |

### Anthropic on Vercel (solves CF weakness)

Vercel has **native Anthropic Messages API** support — no compat layer needed.
Dedicated Claude Code surface at `https://ai-gateway.vercel.sh/claude-code`.
The Anthropic SDK appends `/v1/messages` itself, so the base URL has no `/v1`.

(2026-10-19) Claude native OAuth can be overridden by `ANTHROPIC_API_KEY`,
`ANTHROPIC_AUTH_TOKEN`, or `ANTHROPIC_BASE_URL` in the environment. The vault
now stores `ANTHROPIC_KEY`, and the shared loader clears inherited or cached
`ANTHROPIC_API_KEY` values; gateway routing variables remain explicit opt-in.

16 Anthropic models available (2026-09-20), including:
- `anthropic/claude-sonnet-5` — 1M ctx, $2/$10 MTok
- `anthropic/claude-opus-5` — 1M ctx, $5/$25 MTok
- `anthropic/claude-fable-5` — 1M ctx, $10/$50 MTok
- `anthropic/claude-3-haiku` — 200K ctx, $0.25/$1.25 MTok
- `anthropic/claude-haiku-4.5` — 200K ctx, $0.10/$0.50 MTok

Prompt caching (`cache_control`) is passed through to Anthropic, Vertex AI
Anthropic, and Bedrock Anthropic. `CLAUDE_CODE_EXTRA_BODY` env var can inject
`providerOptions` into Claude Code requests.

### Cursor on Vercel (solves CF weakness)

Vercel has a **dedicated Cursor surface** at `https://ai-gateway.vercel.sh/cursor/v1`
that normalizes the non-spec bodies Cursor's base URL override sends to
`/chat/completions`. This is a major advantage — CF AI Gateway has no
Cursor-specific surface. The `vercel ai-gateway` CLI can set up Cursor
natively with one command.

20 Grok/xAI models available (2026-09-20), including:
- `spacexai/grok-4.1-fast-reasoning` — 1M ctx, $0.20/$0.50 MTok
- `spacexai/grok-4.20-multi-agent` — 2M ctx

### opencode-go on Vercel (limitation)

Vercel does **NOT** list opencode.ai as a provider. The opencode-go subsidized
pool cannot ride Vercel — the `x-opencode-session` header issue remains
CF-specific. However, custom headers CAN be passed via `createGateway({ headers })`
on the AI SDK provider instance for other providers that need them. The
OpenCode CLI itself can point at Vercel via a `vercel` provider entry in
`opencode.json` (the `vercel ai-gateway` CLI sets this up).

### Cost tracking and credits

- `GET /v1/credits` — team's credit balance and total spend
- `GET /v1/generation?id={id}` — per-request cost, latency, token usage, provider
- `GET /v1/report?start_date=...&end_date=...&group_by=...` — aggregated spend
  (group by: day, user, model, tag, provider, credential_type, ZDR, api_key_name)
- `GET /v1/models/{creator}/{model}/endpoints` — per-provider pricing, uptime,
  throughput, latency for a specific model

### Free tier models (2026-09-20)

| Model | Context | Notes |
|---|---|---|
| `inclusionai/ling-3.0-flash-fin-free` | 256K | Financial domain |
| `inclusionai/ling-3.0-flash-sante-free` | 256K | Health domain |
| `inclusionai/ling-3.0-flash-vl-free` | 256K | Vision-language |
| `poolside/laguna-s-2.1-free` | 256K | Coding model |

### Key differences from CF AI Gateway

| Capability | CF AI Gateway | Vercel AI Gateway |
|---|---|---|
| Dynamic routes | Route graphs (REST API for routes, dashboard for providers) | Virtual models (CLI-managed) + routing rules (REST API) |
| Custom providers | Dashboard-only BYOK | Dashboard BYOK + request-scoped BYOK |
| Anthropic | Compat layer (breaks on some models) | Native Anthropic Messages API + Claude Code surface |
| Cursor | No dedicated surface | Dedicated Cursor surface (normalizes non-spec bodies) |
| Cost-based routing | Not available | `sort: 'cost'` auto-picks cheapest provider |
| Per-request fallbacks | Route-level only | Per-request `models` array |
| Budget management | Failed on custom-provider traffic (403 code 2040) | Team/project/key/member level, separate from BYOK |
| Error handling | 200-wrapped errors treated as success | Proper provider failover with timeouts |
| Spend tracking | No per-request cost API | `GET /v1/generation` + `GET /v1/report` |
| Markup | Zero (BYOK) | Zero (all, including system credentials) |
| Body conditions | metadata.* only (body paths never match) | Not needed (per-request options) |
| Cache TTL | Serves cached failed responses (1800s) | Proper caching with invalidation |
| opencode-go | BYOK works (with header workaround) | Not available (no opencode provider) |
| Service tiers | Not available | `flex` (cheaper) and `priority` (faster) |
| ZDR | Not available | Per-request and team-wide ZDR |
| CLI management | None | `vercel ai-gateway` CLI for all resources |

### Known limitations

- **No opencode.ai provider** — the subsidized pool (opencode-go) cannot ride
  Vercel. The `x-opencode-session` header issue remains CF-specific.
- **BYOK dashboard-only** — no REST API for adding team-level BYOK credentials.
  Request-scoped BYOK is the programmatic alternative.
- **Paid tier required for BYOK** — must purchase AI Gateway credits.
- **BYOK fallback billing** — if BYOK fails, system credential fallback is
  billed against credits.
- **API key currently needs refresh** — the existing `vck_` key returns auth
  errors on all authenticated endpoints (2026-09-20). Captain needs to refresh.

## Cost Metrics & Provider Comparison (2026-09-20)

Reference for evaluating cost across the three gateway/provider options. Live
quota comes from `quota-axi`; rates here are reference facts verified against
provider documentation.

### Gateway markup comparison

| Gateway | Markup | Platform fee | BYOK fee | Notes |
|---|---|---|---|---|
| **CF AI Gateway** | Zero (BYOK) | None | Zero | Custom providers dashboard-only; budget limits failed on custom traffic |
| **Vercel AI Gateway** | **Zero (all)** | None | Zero | System credentials also zero-markup; credits-based |
| **OpenRouter** | 5.5% on credits | $0.80 min/purchase | N/A | List-rate passthrough; free-tier 50/day (1000/day after $10 deposit) |

### Per-token pricing access

| Source | Method | Auth required |
|---|---|---|
| CF AI Gateway | Dashboard or probe | Gateway token |
| Vercel AI Gateway | `GET /v1/models` (catalog) or `GET /v1/models/{creator}/{model}/endpoints` (per-provider) | No auth for catalog; key for endpoints |
| OpenRouter | `GET /v1/models` | API key |

### Cost-based routing

| Gateway | Capability | How |
|---|---|---|
| CF AI Gateway | Not available | Must manually order route nodes by cost |
| **Vercel AI Gateway** | **`sort: 'cost'`** | Auto-picks cheapest provider per model, per-request or per-virtual-model |
| OpenRouter | `:floor` suffix | Routes to cheapest provider for a chosen model |

### Budget management

| Gateway | Scope | Behavior |
|---|---|---|
| CF AI Gateway | Per-key spend limit | **Failed** on custom-provider traffic (403 code 2040 for unpriceable requests) |
| **Vercel AI Gateway** | Team, project, API key, team member | BYOK spend excluded; system-credential spend capped |
| OpenRouter | Per-key | $10 deposit raises free tier from 50 to 1000/day |

### Service tiers

| Gateway | Tiers | Savings |
|---|---|---|
| CF AI Gateway | None | N/A |
| **Vercel AI Gateway** | `flex` (cheaper), `priority` (faster) | Flex tier reduces cost at latency expense |
| OpenRouter | None | N/A |

### Free tier comparison

| Gateway | Free models | Rate limits | Notes |
|---|---|---|---|
| CF AI Gateway | @cf Workers AI (metered, not truly free) | 10K Neurons/day | Evaporates on 120B-class traffic |
| **Vercel AI Gateway** | 4 models (ling-3.0-flash-*-free, laguna-s-2.1-free) | Per-model rate limits | Credits-based; free tier subset of catalog |
| OpenRouter | `:free` models | 50/day (1000/day after $10) | Shared free-tier bucket |

### Spend tracking

| Gateway | Method | Granularity |
|---|---|---|
| CF AI Gateway | Gateway logs (dashboard) | Per-request, no API |
| **Vercel AI Gateway** | `GET /v1/generation` + `GET /v1/report` | Per-request cost/latency/tokens; aggregated by day/user/model/tag/provider/credential_type |
| OpenRouter | Dashboard | Per-request, limited API |

### BYOK economics

| Factor | CF AI Gateway | Vercel AI Gateway | OpenRouter |
|---|---|---|---|
| Markup on BYOK | Zero | Zero | N/A (no BYOK) |
| Request-scoped BYOK | Not available | **Available** (per-request credentials) | N/A |
| Fallback on BYOK failure | Route-level fallback | System credentials (billed) | N/A |
| Multiple credentials per provider | Not available | **Available** (tried in order) | N/A |
| Provider timeout control | Gateway-level | **Per-provider** (`providerTimeouts.byok`) | N/A |

### Cheapest-qualified-lane dispatch (updated 2026-09-20)

The existing cheapest-qualified-lane rule (see above) applies to initial dispatch
only. Vercel does not participate in initial dispatch; it is used only after the
CF AI Gateway fallback ladder is exhausted or degraded. The ranking remains by
blended tokens-per-dollar from `models.snapshot.json`, with Vercel's
zero-markup system credentials as a baseline and BYOK for zero-fee access to
existing provider credits.

### Volume discounts

- **Vercel**: Custom discounts available for volume token spend
  (`/docs/ai-gateway/pricing/discounts`). Enterprise teams can pay by invoice
  (no payment processing fees).
- **CF AI Gateway**: No volume discount documented.
- **OpenRouter**: 5.5% platform fee dominates below ~$15/mo; above ~$5k/mo,
  negotiated enterprise tiers win.
