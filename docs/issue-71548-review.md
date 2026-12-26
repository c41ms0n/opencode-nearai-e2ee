# Review against anomalyco/opencode#71548

Issue: "Standardized Confidential Inference Providers: E2EE, OHTTP, Attestation and
OpenRouter/HuggingFace-compatible Model Metadata". Everything below is checked against the issue text
written by its author (sections 1 to 6 and the two security sections); no comment in the thread was used.
This plugin covers NEAR AI only. Section numbers are the issue's.

## Sections 2, 3 and 5: runtime behaviour

| Requirement | Status | Where |
| --- | --- | --- |
| 2. E2EE bound to the attested model | done for the Private TEE tier; **not possible** for gateway-only tiers (the SDK requires model attestation for E2EE) | `guard.ts` picks the `e2ee` client only after the SDK reports model attestation |
| 2. OHTTP, independent of E2EE | done (`NEARAI_OHTTP=1`, Ed25519 only, applies to both clients) | `index.ts` |
| 2. TEE + remote attestation | Gateway and model attestation via the SDK, per model, before the first byte. No deployment/image policy yet, so the report says "approved measurements: not enforced" | `guard.ts`, `status.ts` |
| 2. Response verification | done: signature checked before the response is released (`strict`) | `guard.ts` |
| 3. Official SDK, custom transport | done through the `sdk` hook with a guarded `fetch` (the same route as Tinfoil's plugin); no other plugin hook was evaluated | `index.ts` |
| 5. No silent downgrade | done: sentinel base URL, foreign hosts and non-chat paths refused, E2EE-to-gateway-only change requires `NEARAI_ALLOW_TIERS` | `guard.ts`, `tier.ts` |
| 5. No payload before verification | done: classification uses attestation only; no prompt is sent to a tier that is not allowed | `guard.ts` |
| 5. No unverified response or tool call | done in `strict`; `deferred` is weaker and opt-in | `guard.ts` |
| 5. Fail closed | done; errors say why and opencode does not retry them | `index.ts` (`retry` hook) |

Not covered: a models.dev change (sections 1 and 4), other providers (Tinfoil has its own plugin; Chutes,
PPQ, RedPill, Venice, Phala, Privatemode are untouched), and anything not run against a live opencode.

## What NEAR AI's tiers add to section 4

Section 4 says security properties belong to the provider *deployment*, that "a TEE deployment should not
automatically be classified as supporting E2EE or OHTTP", and that advertised support, implemented
verification and verified runtime state must be distinguishable. NEAR AI is a concrete case:

| Tier | TEE | Model attestation | E2EE to model | Gateway attested |
| --- | --- | --- | --- | --- |
| Private TEE | yes | yes | yes | yes |
| Private 3P TEE | yes (third party's) | no | no | yes |
| Incognito | no | no | no | yes |

One provider, three deployments, three different answers, so E2EE and attestation cannot be a single
"confidential: true". The three levels of the issue map onto this plugin like this:

- advertised: the catalog tier (`src/catalog.ts`, advisory only);
- implemented: what the plugin can check (Gateway + model attestation, E2EE, response signatures);
- verified: what actually passed for the last request (`/nearai`, the sidebar, `nearai-status.json`).

A sketch of the deployment-level fields this suggests for models.dev (my proposal, not an existing schema):

```toml
# on the provider's model entry (deployment), not the lab's model file
[confidentiality]
tee = { supported = true, owner = "provider" }        # "provider" | "third-party"
attestation = { gateway = true, model = false }
e2ee = { supported = false }
ohttp = { supported = true }
response_signatures = true
```

## Section 1: metadata coverage

### Sources, and what was read

| Source | Read |
| --- | --- |
| models.dev | `packages/core/src/schema-v2.ts` and `schema.ts` (dev branch) in full; `providers/nearai/provider.toml` |
| OpenRouter | `GET /api/v1/models` and `GET /api/v1/models/{author}/{slug}/endpoints` (OpenAPI schema, including `PublicEndpoint`) |
| Hugging Face | the Inference Providers "Hub API" page, and the source of `huggingface_hub` 2.8.0 (`ModelInfo`, `InferenceProviderMapping`, `SafeTensorsInfo`) instead of the `hf_api` docs page |
| NEAR AI | `GET /v1/models` reference |

Not done: no live API calls (no OpenRouter, Hugging Face or NEAR responses), and the models in
`providers/nearai/models` were not compared with the 65 catalog models (GitHub's listing API was rate-limited).

**Correction to an earlier version of this document.** It said models.dev had no Hugging Face reference and
no quantization field. Both were wrong: models.dev already has `license`, `links[]` (typed `weights`,
`model_card`, `paper`, `license`, ...), `weights[]` (`url`, `format`, `quantization`) and `benchmarks[]` on
the lab model, and its model `type` already covers embedding, reranking, decision, transcription and speech.
What it lacks is narrower than I first claimed, as below.

### Result by the issue's ten areas

Level: **M** = model (the same for every host), **D** = deployment (differs per provider), **R** = runtime
measurement.

| # | Area | models.dev v2 today | OpenRouter / Hugging Face / NEAR AI | Verdict |
| --- | --- | --- | --- | --- |
| 1 | Architecture, provenance (M) | `family`, `description`, `license`, `links[]`, `weights[]` (url), `canonical_id`; `base_model` means a host entry inherits from the lab entry | OR: `architecture.tokenizer`, `instruct_type`, `hugging_face_id`, `canonical_slug`. HF: `author`, `base_models`, `library_name`, `pipeline_tag`, `tags`, `config`, `children_model_count`. NEAR: `hugging_face_id` | **partial**. Missing: a structured repository id, fine-tune / quantized-derivative lineage (an "abliterated" variant has no way to name its base), architecture / `model_type`, tokenizer, `instruct_type` |
| 2 | Modalities (M) | `modalities` + `type` (chat, image, video, embedding, reranking, decision, transcription, speech) | OR input/output modalities; NEAR the same | **covered** (value-by-value comparison of `file`/`video` not done) |
| 3 | Parameters, capabilities (M/D) | `tools`, `reasoning` (+efforts), `cache`, `structured_output`, `temperature`, `top_p`, `top_k`, `store`, `stream_usage`, `prompt_cache_key`, `service_tier`, `batch`, `system_updates`, `effort_updates`; overridable per API protocol | OR `supported_parameters`: 26 names, plus `supports_tool_choice` (auto/function/none/required), `native_tools`, `default_parameters`. NEAR `supported_sampling_parameters`, `supported_features` | **partial**. Missing: `min_p`, `top_a`, the three penalties, `logit_bias`, `logprobs`/`top_logprobs`, `seed`, `stop`, `parallel_tool_calls`, `tool_choice` variants, `verbosity`, `web_search_options`, native server tools, default values |
| 4 | Context and completion limits (D) | `limit` (context, input, output, request bytes, image, PDF) on each provider's model entry | OR `context_length`, `max_completion_tokens`, `max_prompt_tokens` per endpoint; HF per-provider `context_length`; NEAR `context_length`, `max_output_length` | **covered** |
| 5 | Provider model mappings (D) | provider model entry with its own `id`, `base_model`, `api` per protocol, capability overrides | OR `endpoints[]` (`provider_name`, `tag`, `model_id`). HF `inference_provider_mapping`: `provider_id`, `hf_model_id`, `status` (live/staging/error), `task`, `adapter`, `adapter_weights_path`, `type` | **mostly covered**. Missing: rollout / health `status`, LoRA adapter mappings |
| 6 | Quantization, model weights (M/D) | `weights[]` (`url`, `format`, `quantization`) for the *published* weights; `open_weights` | OR endpoint `quantization` (int4 ... fp32, unknown), the precision *served*; NEAR `quantization`; HF `safetensors` (parameter counts per dtype, total), `gguf` | **partial**. Missing: *served* quantization per deployment, total / active parameter counts |
| 7 | Availability, deployment (D) | `region` only as a cost condition; `status` alpha/beta/deprecated | OR `zdr`, `is_moderated`. HF `gated`, `private`, `disabled`. NEAR `datacenters`. OR endpoint `status` and `uptime` | **gap**: serving regions, data retention / ZDR, moderation, access gating, and the confidentiality block above |
| 8 | Pricing, cost dimensions (D) | `cost` with conditions: context, duration, megapixels, images, service tier, region, date, UTC days / hours, holiday, thinking, resolution, quality, batch, ... | OR `pricing` + `overrides` (`min_prompt_tokens`, `utc_start`/`utc_end`/`utc_days`), `discount`; NEAR `pricing`, `upcoming_pricing` | **covered** (a superset). Not compared: `discount`, scheduled `upcoming_pricing` |
| 9 | Performance (R) | none | OR endpoint `latency_last_30m` / `throughput_last_30m` percentiles, `uptime_last_5m/30m/1d`, `perf_last_30m_by_workload`; HF per-provider latency and throughput | **gap, by design**: these are measurements that change by the minute and, on OpenRouter, are null without an API key. A runtime source, not a static catalog |
| 10 | Lifecycle, revisions (M) | `release_date`, `last_updated`, `knowledge`, `deprecation_date`, `status` | OR `created`, `expiration_date`; NEAR `deprecation_date`, `successor_model_id`; HF `sha`, `created_at`, `last_modified` | **partial**. Missing: successor model, repository revision (`sha`) to pin provenance |

Tally: 3 covered (2, 4, 8), 5 partial (1, 3, 5, 6, 10), 2 gaps (7, 9; 9 deliberately out of a static catalog).
Also covered but not in the issue's list: benchmarks (`benchmarks[]` against HF `eval_results`).
Left out on purpose: downloads, likes, trending score, spaces, file lists, storage size.

### Where the missing fields belong (a proposal, not implemented)

The issue asks not to mix model-level and deployment-level facts. By that rule:

- Lab model file (same for every host): repository id + revision on `weights[]`, derivative lineage (relation:
  finetune, quantized, merge, adapter), architecture / tokenizer / instruct type, parameter counts, successor.
- Provider model entry (differs per host): served quantization, serving regions, data retention, moderation,
  the `confidentiality` block above, the remaining supported parameters and their defaults, rollout status.
- Not in models.dev: uptime, latency, throughput.

Existing extension points (`metadata`, `experimental`) can carry any of these until fields are agreed.

### NEAR AI

models.dev already has `providers/nearai` (`api = https://cloud-api.near.ai/v1`, env `NEARAI_API_KEY`), so
the provider id `nearai` used by the plugin is confirmed. NEAR AI's `/v1/models` follows OpenRouter's spec,
so a sync for that provider can be generated from it. It has no field for the privacy tier, which exists
only on the catalog page, so the tier cannot be synced and has to come from the confidentiality block.

## Plugin API observations

Candidates for a short, separate issue if one is wanted.

From reading Tinfoil's plugin and its comments, and from type-checking against `@opencode/plugin`. None of
this was reproduced in a running opencode.

1. A guarded transport works through the `sdk` hook plus a `file://`-resolved SDK package. Without that,
   opencode 2 can rewrite the `aisdk:` package to its native transport when the user's config has a provider
   entry, and the plugin's `fetch` is never called. A way for a plugin to declare that it owns the transport
   would remove the workaround.
2. The server plugin and the TUI plugin run in different processes with no shared state API, so the verdict is
   passed through a file under `XDG_STATE_HOME`.
3. Unknown provider errors are retried by default; a `retry` hook is needed so a failed verification is shown
   instead of repeated.
4. Registering a slash command and a palette entry differs between opencode 1.x and 2.
