/**
 * Snapshot of the NEAR AI Cloud model catalog, https://near.ai/models,
 * as retrieved 2026-12-21 (65 models). Advisory only:
 *
 *  - the privacy tier shown to the user for gateway-only models comes from here,
 *    because the SDK cannot tell "Private 3P TEE" from "Incognito";
 *  - whether a model gets E2EE is NEVER decided from this table. At runtime the
 *    SDK's attestation result is authoritative (see guard.ts);
 *  - prices change; the live source is GET https://cloud-api.near.ai/v1/models.
 */
import type { Tier } from "./tier.ts"

export type Kind = "chat" | "image" | "embedding" | "rerank" | "transcription" | "decisions" | "privacy"

export type CatalogModel = {
  id: string
  name: string
  provider: string
  tier: Tier
  kind: Kind
  /** Input modalities, in the catalog's words. */
  input: readonly ("text" | "image" | "audio")[]
  /** USD per million tokens (image output: USD per image). null = not listed. */
  price: { input: number | null; output: number | null; cacheRead: number | null }
  /** Context window as displayed by the catalog ("1.05M", "327K"). */
  context: string
}

const T = ["text"] as const
const TI = ["text", "image"] as const

const m = (
  id: string,
  name: string,
  provider: string,
  tier: Tier,
  kind: Kind,
  input: CatalogModel["input"],
  inP: number | null,
  outP: number | null,
  cache: number | null,
  context: string,
): CatalogModel => ({ id, name, provider, tier, kind, input, price: { input: inP, output: outP, cacheRead: cache }, context })

export const CATALOG: readonly CatalogModel[] = [
  // NEAR AI, Private TEE
  m("deepseek-ai/DeepSeek-V4.1-Flash-1017", "DeepSeek V4.1 Flash 1017", "NEAR AI", "tee", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  m("deepseek-ai/DeepSeek-V4.1-Flash-1017-abliterated", "DeepSeek V4.1 Flash 1017 Abliterated", "NEAR AI", "tee", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  m("deepseek-ai/DeepSeek-V4.1-Flash-1214", "DeepSeek V4.1 Flash 1214", "NEAR AI", "tee", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  m("deepseek-ai/DeepSeek-V4.1-Flash-1214-abliterated", "DeepSeek V4.1 Flash 1214 Abliterated", "NEAR AI", "tee", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  m("black-forest-labs/FLUX.2-klein-4B", "FLUX.2-klein-4B", "NEAR AI", "tee", "image", T, null, 0.012, null, "128K"),
  m("z-ai/glm-5.3-flash", "GLM 5.3 Flash", "NEAR AI", "tee", "chat", TI, 0.08, 0.5, 0.012, "1.05M"),
  m("moonshotai/kimi-k3.1-pro", "Kimi K3.1 Pro", "NEAR AI", "tee", "chat", T, 2, 10, 0.2, "327K"),
  m("moonshotai/kimi-k3.1-pro-abliterated", "Kimi K3.1 Pro Abliterated", "NEAR AI", "tee", "chat", T, 2, 10, 0.2, "327K"),
  m("openai/privacy-filter", "Privacy Filter", "NEAR AI", "tee", "privacy", T, 0.01, 0, null, "128K"),
  m("Qwen/Qwen3.6-35B-A3B-FP8", "Qwen 3.6 35B A3B FP8", "NEAR AI", "tee", "chat", T, 0.17, 1.1, 0.056, "262K"),
  m("Qwen/Qwen3.8-27B", "Qwen 3.8 27B", "NEAR AI", "tee", "chat", TI, 0.04, 1.35, 0.018, "262K"),
  m("Qwen/Qwen3.8-27B-abliterated", "Qwen 3.8 27B Abliterated", "NEAR AI", "tee", "chat", TI, 0.04, 1.35, 0.018, "262K"),
  m("Qwen/Qwen3-Embedding-0.6B", "Qwen3-Embedding-0.6B", "NEAR AI", "tee", "embedding", T, 0.01, 0.01, null, "32K"),
  m("Qwen/Qwen3-Reranker-0.6B", "Qwen3-Reranker-0.6B", "NEAR AI", "tee", "rerank", T, 0.01, 0.01, null, "40K"),
  m("Qwen/Qwen3-VL-30B-A3B-Instruct", "Qwen3-VL-30B-A3B-Instruct", "NEAR AI", "tee", "chat", TI, 0.15, 0.55, 0.03, "16K"),
  m("openai/whisper-large-v3", "Whisper Large v3", "NEAR AI", "tee", "transcription", ["audio"], 0.01, 0.01, null, "0K"),
  // Levanto, Private TEE (decisions)
  m("levanto/sage2", "Levanto Sage 2", "Levanto", "tee", "decisions", T, 0.1, 1, null, "32K"),
  m("levanto/sage-2", "Levanto Sage 2", "Levanto", "tee", "decisions", T, 0.07, 2, null, "32K"),
  // Attested 3P, Private 3P TEE
  m("deepseek/deepseek-v3.2", "deepseek-v3.2", "Attested 3P", "3p-tee", "chat", T, 1.1, 1.1, 0.55, "128K"),
  m("z-ai/glm-5.3", "GLM 5.3", "Attested 3P", "3p-tee", "chat", T, 1.8, 5.75, 0.45, "1.05M"),
  m("moonshotai/kimi-k2.6", "Kimi K2.6", "Attested 3P", "3p-tee", "chat", TI, 0.81, 3.85, 0.41, "262K"),
  m("moonshotai/kimi-k3", "Kimi K3", "Attested 3P", "3p-tee", "chat", TI, 3.3, 16.5, 0.33, "1.05M"),
  // Anthropic, Incognito
  m("anthropic/claude-fable-5", "Claude Fable 5", "Anthropic", "incognito", "chat", TI, 10, 50, 1, "1M"),
  m("anthropic/claude-fable-5-1", "Claude Fable 5.1", "Anthropic", "incognito", "chat", TI, 10, 50, 0.25, "1M"),
  m("anthropic/claude-fable-5-2", "Claude Fable 5.2", "Anthropic", "incognito", "chat", TI, 8, 40, 0.2, "1M"),
  m("anthropic/claude-haiku-4-5", "Claude Haiku 4.5", "Anthropic", "incognito", "chat", TI, 1, 5, 0.1, "200K"),
  m("anthropic/claude-haiku-5-5", "Claude Haiku 5.5", "Anthropic", "incognito", "chat", TI, 0.1, 0.5, 0.01, "1M"),
  m("anthropic/claude-opus-4-6", "Claude Opus 4.6", "Anthropic", "incognito", "chat", T, 5, 25, 0.5, "200K"),
  m("anthropic/claude-opus-4-7", "Claude Opus 4.7", "Anthropic", "incognito", "chat", TI, 5, 25, 0.5, "1M"),
  m("anthropic/claude-opus-4-8", "Claude Opus 4.8", "Anthropic", "incognito", "chat", TI, 5, 25, 0.5, "1M"),
  m("anthropic/claude-opus-5", "Claude Opus 5", "Anthropic", "incognito", "chat", TI, 5, 25, 0.5, "1M"),
  m("anthropic/claude-opus-5-5", "Claude Opus 5.5", "Anthropic", "incognito", "chat", TI, 4, 20, 0.2, "1M"),
  m("anthropic/claude-sonnet-4-6", "Claude Sonnet 4.6", "Anthropic", "incognito", "chat", TI, 3, 15, 0.3, "1M"),
  m("anthropic/claude-sonnet-5", "Claude Sonnet 5", "Anthropic", "incognito", "chat", TI, 2, 10, 0.2, "1M"),
  m("anthropic/claude-sonnet-5-5", "Claude Sonnet 5.5", "Anthropic", "incognito", "chat", TI, 2, 10, 0.1, "1M"),
  // DeepSeek, Incognito
  m("deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash", "DeepSeek", "incognito", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  m("deepseek/deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash 1017", "DeepSeek", "incognito", "chat", TI, 0.3, 1.2, 0.006, "1.05M"),
  // Google, Incognito
  m("google/gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", "Google", "incognito", "chat", T, 0.1, 0.4, 0.01, "1.05M"),
  m("google/gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite", "Google", "incognito", "chat", T, 0.25, 1.5, 0.025, "1.05M"),
  m("google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", "Google", "incognito", "chat", TI, 0.3, 2.5, 0.03, "1.05M"),
  m("google/gemini-3.8-flash", "Gemini 3.8 Flash", "Google", "incognito", "chat", TI, 0.75, 3.75, 0.075, "1M"),
  m("google/gemini-4-carbon", "Gemini 4 Carbon", "Google", "incognito", "chat", TI, 4, 20, 0.2, "1.05M"),
  m("google/gemini-4-hydrogen", "Gemini 4 Hydrogen", "Google", "incognito", "chat", TI, 1.5, 7.5, 0.075, "1.05M"),
  m("google/gemini-4-neon", "Gemini 4 Neon", "Google", "incognito", "chat", TI, 3, 15, 0.15, "1.05M"),
  // OpenAI, Incognito
  m("openai/gpt-5.1", "GPT-5.1", "OpenAI", "incognito", "chat", T, 1.25, 10, 0.125, "400K"),
  m("openai/gpt-5.4", "GPT-5.4", "OpenAI", "incognito", "chat", T, 2.5, 15, 0.25, "1.05M"),
  m("openai/gpt-5.4-mini", "GPT-5.4 Mini", "OpenAI", "incognito", "chat", T, 0.75, 4.5, 0.075, "400K"),
  m("openai/gpt-5.4-nano", "GPT-5.4 Nano", "OpenAI", "incognito", "chat", T, 0.2, 1.25, 0.02, "400K"),
  m("openai/gpt-5.5", "GPT-5.5", "OpenAI", "incognito", "chat", T, 5, 30, 0.5, "1.05M"),
  m("openai/gpt-5.6-luna", "GPT-5.6 Luna", "OpenAI", "incognito", "chat", TI, 0.2, 1.2, 0.02, "1.05M"),
  m("openai/gpt-5.6-sol", "GPT-5.6 Sol", "OpenAI", "incognito", "chat", TI, 5, 30, 0.5, "1.05M"),
  m("openai/gpt-5.6-terra", "GPT-5.6 Terra", "OpenAI", "incognito", "chat", TI, 2, 12, 0.2, "1.05M"),
  m("openai/gpt-6-astra", "GPT-6 Astra", "OpenAI", "incognito", "chat", TI, 10, 50, 1, "1.05M"),
  m("openai/gpt-6-luna", "GPT-6 Luna", "OpenAI", "incognito", "chat", TI, 0.1, 0.5, 0.01, "1.05M"),
  m("openai/gpt-6-sol", "GPT-6 Sol", "OpenAI", "incognito", "chat", TI, 2, 10, 0.2, "1.05M"),
  m("openai/gpt-6.1-sol", "GPT-6.1 Sol", "OpenAI", "incognito", "chat", TI, 2, 10, 0.1, "1.05M"),
  m("openai/gpt-6.2-astra", "GPT-6.2 Astra", "OpenAI", "incognito", "chat", TI, 8, 40, 0.4, "1.05M"),
  m("openai/gpt-6.2-sol", "GPT-6.2 Sol", "OpenAI", "incognito", "chat", TI, 2, 10, 0.1, "1.05M"),
  m("openai/gpt-6.3-astra", "GPT-6.3 Astra", "OpenAI", "incognito", "chat", TI, 8, 40, 0.4, "1.05M"),
  m("openai/gpt-4.1", "OpenAI GPT-4.1", "OpenAI", "incognito", "chat", TI, 2, 8, 0.5, "1M"),
  m("openai/gpt-4.1-mini", "OpenAI GPT-4.1 Mini", "OpenAI", "incognito", "chat", TI, 0.4, 1.6, 0.1, "1M"),
  m("openai/gpt-5.2", "OpenAI GPT-5.2", "OpenAI", "incognito", "chat", TI, 1.75, 14, 0.175, "400K"),
  // Typesafe, Incognito (decisions)
  m("typesafe/jev-1.13", "Jev 1.13", "Typesafe", "incognito", "decisions", T, 0.042, 0, null, "32K"),
  // xAI, Incognito
  m("x-ai/grok-4.6", "Grok 4.6", "xAI", "incognito", "chat", TI, 2, 6, 0.5, "500K"),
  m("x-ai/grok-4.7", "Grok 4.7", "xAI", "incognito", "chat", TI, 2, 6, 0.5, "500K"),
]

export const catalogEntry = (id: string): CatalogModel | undefined => CATALOG.find((entry) => entry.id === id)
