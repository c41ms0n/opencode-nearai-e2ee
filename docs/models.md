# Supported models

<!-- Generated from src/catalog.ts by `npm run docs`. Do not edit by hand. -->

Snapshot of https://near.ai/models (65 models, retrieved 2026-12-21). The plugin serves Chat Completions,
so **57 models** can be used from opencode; the other 8 are listed at the end.
Prices are USD per million tokens and change: the live source is `GET https://cloud-api.near.ai/v1/models`.

## Privacy tiers are a property of the deployment

The tier says how a model is *served*, not what the model is. It decides what the plugin can promise:

| Tier | Model attestation | E2EE to the model | Who sees your prompt | Plugin default |
| --- | --- | --- | --- | --- |
| Private TEE | yes (NEAR AI's TEEs) | yes | the attested model deployment only | allowed |
| Private 3P TEE | no, only the NEAR AI Gateway is verified | no | NEAR AI Gateway (TEE), then a third party's enclave that this plugin does not verify | refused |
| Incognito | no, only the NEAR AI Gateway is verified | no | NEAR AI Gateway (TEE), then the upstream provider in plaintext, outside a TEE | refused |

The SDK's attestation result decides the tier at runtime (model attestation present = Private TEE). The catalog
only labels models without it, and an unlisted model is always treated as Incognito. Models in a tier you did
not allow are refused before any prompt is sent. To allow more tiers:

```bash
export NEARAI_ALLOW_TIERS=tee,3p-tee          # also third-party TEEs
export NEARAI_ALLOW_TIERS=tee,3p-tee,incognito # everything the gateway offers
```

The sidebar and `/nearai` show the tier of the model you last used, so a gateway-only model is never shown as encrypted.

## Chat models

### Private TEE (11 models)

End-to-end encrypted to the attested model deployment on NEAR AI's TEEs.

Enable with: default

| Model id | Name | Provider | Input | Context | In | Out | Cache read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `deepseek-ai/DeepSeek-V4.1-Flash-1017` | DeepSeek V4.1 Flash 1017 | NEAR AI | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `deepseek-ai/DeepSeek-V4.1-Flash-1017-abliterated` | DeepSeek V4.1 Flash 1017 Abliterated | NEAR AI | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `deepseek-ai/DeepSeek-V4.1-Flash-1214` | DeepSeek V4.1 Flash 1214 | NEAR AI | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `deepseek-ai/DeepSeek-V4.1-Flash-1214-abliterated` | DeepSeek V4.1 Flash 1214 Abliterated | NEAR AI | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `z-ai/glm-5.3-flash` | GLM 5.3 Flash | NEAR AI | text, image | 1.05M | $0.08 | $0.5 | $0.012 |
| `moonshotai/kimi-k3.1-pro` | Kimi K3.1 Pro | NEAR AI | text | 327K | $2 | $10 | $0.2 |
| `moonshotai/kimi-k3.1-pro-abliterated` | Kimi K3.1 Pro Abliterated | NEAR AI | text | 327K | $2 | $10 | $0.2 |
| `Qwen/Qwen3.6-35B-A3B-FP8` | Qwen 3.6 35B A3B FP8 | NEAR AI | text | 262K | $0.17 | $1.1 | $0.056 |
| `Qwen/Qwen3.8-27B` | Qwen 3.8 27B | NEAR AI | text, image | 262K | $0.04 | $1.35 | $0.018 |
| `Qwen/Qwen3.8-27B-abliterated` | Qwen 3.8 27B Abliterated | NEAR AI | text, image | 262K | $0.04 | $1.35 | $0.018 |
| `Qwen/Qwen3-VL-30B-A3B-Instruct` | Qwen3-VL-30B-A3B-Instruct | NEAR AI | text, image | 16K | $0.15 | $0.55 | $0.03 |

### Private 3P TEE (4 models)

Only the NEAR AI Gateway is attested. The request is not end-to-end encrypted to the model, and the third-party provider's enclave is not verified by this plugin.

Enable with: `NEARAI_ALLOW_TIERS=tee,3p-tee`

| Model id | Name | Provider | Input | Context | In | Out | Cache read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `deepseek/deepseek-v3.2` | deepseek-v3.2 | Attested 3P | text | 128K | $1.1 | $1.1 | $0.55 |
| `z-ai/glm-5.3` | GLM 5.3 | Attested 3P | text | 1.05M | $1.8 | $5.75 | $0.45 |
| `moonshotai/kimi-k2.6` | Kimi K2.6 | Attested 3P | text, image | 262K | $0.81 | $3.85 | $0.41 |
| `moonshotai/kimi-k3` | Kimi K3 | Attested 3P | text, image | 1.05M | $3.3 | $16.5 | $0.33 |

### Incognito (42 models)

Only the NEAR AI Gateway is attested. The model runs outside a TEE at the upstream provider, which receives your prompts, code and tool output in plaintext.

Enable with: `NEARAI_ALLOW_TIERS=tee,incognito` (add `3p-tee` if you use those too)

| Model id | Name | Provider | Input | Context | In | Out | Cache read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `anthropic/claude-fable-5` | Claude Fable 5 | Anthropic | text, image | 1M | $10 | $50 | $1 |
| `anthropic/claude-fable-5-1` | Claude Fable 5.1 | Anthropic | text, image | 1M | $10 | $50 | $0.25 |
| `anthropic/claude-fable-5-2` | Claude Fable 5.2 | Anthropic | text, image | 1M | $8 | $40 | $0.2 |
| `anthropic/claude-haiku-4-5` | Claude Haiku 4.5 | Anthropic | text, image | 200K | $1 | $5 | $0.1 |
| `anthropic/claude-haiku-5-5` | Claude Haiku 5.5 | Anthropic | text, image | 1M | $0.1 | $0.5 | $0.01 |
| `anthropic/claude-opus-4-6` | Claude Opus 4.6 | Anthropic | text | 200K | $5 | $25 | $0.5 |
| `anthropic/claude-opus-4-7` | Claude Opus 4.7 | Anthropic | text, image | 1M | $5 | $25 | $0.5 |
| `anthropic/claude-opus-4-8` | Claude Opus 4.8 | Anthropic | text, image | 1M | $5 | $25 | $0.5 |
| `anthropic/claude-opus-5` | Claude Opus 5 | Anthropic | text, image | 1M | $5 | $25 | $0.5 |
| `anthropic/claude-opus-5-5` | Claude Opus 5.5 | Anthropic | text, image | 1M | $4 | $20 | $0.2 |
| `anthropic/claude-sonnet-4-6` | Claude Sonnet 4.6 | Anthropic | text, image | 1M | $3 | $15 | $0.3 |
| `anthropic/claude-sonnet-5` | Claude Sonnet 5 | Anthropic | text, image | 1M | $2 | $10 | $0.2 |
| `anthropic/claude-sonnet-5-5` | Claude Sonnet 5.5 | Anthropic | text, image | 1M | $2 | $10 | $0.1 |
| `deepseek/deepseek-v4.1-flash` | DeepSeek V4.1 Flash | DeepSeek | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `deepseek/deepseek-v4.1-flash-1017` | DeepSeek V4.1 Flash 1017 | DeepSeek | text, image | 1.05M | $0.3 | $1.2 | $0.006 |
| `google/gemini-2.5-flash-lite` | Gemini 2.5 Flash Lite | Google | text | 1.05M | $0.1 | $0.4 | $0.01 |
| `google/gemini-3.1-flash-lite` | Gemini 3.1 Flash Lite | Google | text | 1.05M | $0.25 | $1.5 | $0.025 |
| `google/gemini-3.5-flash-lite` | Gemini 3.5 Flash Lite | Google | text, image | 1.05M | $0.3 | $2.5 | $0.03 |
| `google/gemini-3.8-flash` | Gemini 3.8 Flash | Google | text, image | 1M | $0.75 | $3.75 | $0.075 |
| `google/gemini-4-carbon` | Gemini 4 Carbon | Google | text, image | 1.05M | $4 | $20 | $0.2 |
| `google/gemini-4-hydrogen` | Gemini 4 Hydrogen | Google | text, image | 1.05M | $1.5 | $7.5 | $0.075 |
| `google/gemini-4-neon` | Gemini 4 Neon | Google | text, image | 1.05M | $3 | $15 | $0.15 |
| `openai/gpt-5.1` | GPT-5.1 | OpenAI | text | 400K | $1.25 | $10 | $0.125 |
| `openai/gpt-5.4` | GPT-5.4 | OpenAI | text | 1.05M | $2.5 | $15 | $0.25 |
| `openai/gpt-5.4-mini` | GPT-5.4 Mini | OpenAI | text | 400K | $0.75 | $4.5 | $0.075 |
| `openai/gpt-5.4-nano` | GPT-5.4 Nano | OpenAI | text | 400K | $0.2 | $1.25 | $0.02 |
| `openai/gpt-5.5` | GPT-5.5 | OpenAI | text | 1.05M | $5 | $30 | $0.5 |
| `openai/gpt-5.6-luna` | GPT-5.6 Luna | OpenAI | text, image | 1.05M | $0.2 | $1.2 | $0.02 |
| `openai/gpt-5.6-sol` | GPT-5.6 Sol | OpenAI | text, image | 1.05M | $5 | $30 | $0.5 |
| `openai/gpt-5.6-terra` | GPT-5.6 Terra | OpenAI | text, image | 1.05M | $2 | $12 | $0.2 |
| `openai/gpt-6-astra` | GPT-6 Astra | OpenAI | text, image | 1.05M | $10 | $50 | $1 |
| `openai/gpt-6-luna` | GPT-6 Luna | OpenAI | text, image | 1.05M | $0.1 | $0.5 | $0.01 |
| `openai/gpt-6-sol` | GPT-6 Sol | OpenAI | text, image | 1.05M | $2 | $10 | $0.2 |
| `openai/gpt-6.1-sol` | GPT-6.1 Sol | OpenAI | text, image | 1.05M | $2 | $10 | $0.1 |
| `openai/gpt-6.2-astra` | GPT-6.2 Astra | OpenAI | text, image | 1.05M | $8 | $40 | $0.4 |
| `openai/gpt-6.2-sol` | GPT-6.2 Sol | OpenAI | text, image | 1.05M | $2 | $10 | $0.1 |
| `openai/gpt-6.3-astra` | GPT-6.3 Astra | OpenAI | text, image | 1.05M | $8 | $40 | $0.4 |
| `openai/gpt-4.1` | OpenAI GPT-4.1 | OpenAI | text, image | 1M | $2 | $8 | $0.5 |
| `openai/gpt-4.1-mini` | OpenAI GPT-4.1 Mini | OpenAI | text, image | 1M | $0.4 | $1.6 | $0.1 |
| `openai/gpt-5.2` | OpenAI GPT-5.2 | OpenAI | text, image | 400K | $1.75 | $14 | $0.175 |
| `x-ai/grok-4.6` | Grok 4.6 | xAI | text, image | 500K | $2 | $6 | $0.5 |
| `x-ai/grok-4.7` | Grok 4.7 | xAI | text, image | 500K | $2 | $6 | $0.5 |

## Not supported by this plugin

These use other endpoints (images, embeddings, reranking, transcription, typed decisions, PII detection), which the
plugin refuses rather than sending unprotected.

| Model id | Name | Provider | Input | Context | In | Out | Cache read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `black-forest-labs/FLUX.2-klein-4B` | FLUX.2-klein-4B | NEAR AI | text | 128K | - | $0.012 | - |
| `openai/privacy-filter` | Privacy Filter | NEAR AI | text | 128K | $0.01 | $0 | - |
| `Qwen/Qwen3-Embedding-0.6B` | Qwen3-Embedding-0.6B | NEAR AI | text | 32K | $0.01 | $0.01 | - |
| `Qwen/Qwen3-Reranker-0.6B` | Qwen3-Reranker-0.6B | NEAR AI | text | 40K | $0.01 | $0.01 | - |
| `openai/whisper-large-v3` | Whisper Large v3 | NEAR AI | audio | 0K | $0.01 | $0.01 | - |
| `levanto/sage2` | Levanto Sage 2 | Levanto | text | 32K | $0.1 | $1 | - |
| `levanto/sage-2` | Levanto Sage 2 | Levanto | text | 32K | $0.07 | $2 | - |
| `typesafe/jev-1.13` | Jev 1.13 | Typesafe | text | 32K | $0.042 | $0 | - |

Model ids are the NEAR AI catalog ids. If models.dev lists a model under a different id, the id that opencode sends
must be the NEAR AI one.
