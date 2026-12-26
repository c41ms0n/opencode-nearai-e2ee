import { CATALOG, type CatalogModel } from "./catalog.ts"
import { TIER_LABEL, TIER_NOTE, type Tier } from "./tier.ts"

const price = (value: number | null) => (value === null ? "-" : `$${value}`)
const modalities = (m: CatalogModel) => m.input.join(", ")
const row = (m: CatalogModel) =>
  `| \`${m.id}\` | ${m.name} | ${m.provider} | ${modalities(m)} | ${m.context} | ${price(m.price.input)} | ${price(m.price.output)} | ${price(m.price.cacheRead)} |`

const HEAD =
  "| Model id | Name | Provider | Input | Context | In | Out | Cache read |\n| --- | --- | --- | --- | --- | --- | --- | --- |"

const section = (tier: Tier, flag: string) => {
  const models = CATALOG.filter((m) => m.kind === "chat" && m.tier === tier)
  return [
    `### ${TIER_LABEL[tier]} (${models.length} models)`,
    "",
    TIER_NOTE[tier],
    "",
    `Enable with: ${flag}`,
    "",
    HEAD,
    ...models.map(row),
    "",
  ].join("\n")
}

/** docs/models.md, generated from src/catalog.ts. `npm run docs` rewrites it; a test checks it is current. */
export function renderModelsDoc(): string {
  const unsupported = CATALOG.filter((m) => m.kind !== "chat")
  const chat = CATALOG.filter((m) => m.kind === "chat")
  return [
    "# Supported models",
    "",
    "<!-- Generated from src/catalog.ts by `npm run docs`. Do not edit by hand. -->",
    "",
    `Snapshot of https://near.ai/models (65 models, retrieved 2026-12-21). The plugin serves Chat Completions,`,
    `so **${chat.length} models** can be used from opencode; the other ${unsupported.length} are listed at the end.`,
    "Prices are USD per million tokens and change: the live source is `GET https://cloud-api.near.ai/v1/models`.",
    "",
    "## Privacy tiers are a property of the deployment",
    "",
    "The tier says how a model is *served*, not what the model is. It decides what the plugin can promise:",
    "",
    "| Tier | Model attestation | E2EE to the model | Who sees your prompt | Plugin default |",
    "| --- | --- | --- | --- | --- |",
    "| Private TEE | yes (NEAR AI's TEEs) | yes | the attested model deployment only | allowed |",
    "| Private 3P TEE | no, only the NEAR AI Gateway is verified | no | NEAR AI Gateway (TEE), then a third party's enclave that this plugin does not verify | refused |",
    "| Incognito | no, only the NEAR AI Gateway is verified | no | NEAR AI Gateway (TEE), then the upstream provider in plaintext, outside a TEE | refused |",
    "",
    "The SDK's attestation result decides the tier at runtime (model attestation present = Private TEE). The catalog",
    "only labels models without it, and an unlisted model is always treated as Incognito. Models in a tier you did",
    "not allow are refused before any prompt is sent. To allow more tiers:",
    "",
    "```bash",
    "export NEARAI_ALLOW_TIERS=tee,3p-tee          # also third-party TEEs",
    "export NEARAI_ALLOW_TIERS=tee,3p-tee,incognito # everything the gateway offers",
    "```",
    "",
    "The sidebar and `/nearai` show the tier of the model you last used, so a gateway-only model is never shown as encrypted.",
    "",
    "## Chat models",
    "",
    section("tee", "default"),
    section("3p-tee", "`NEARAI_ALLOW_TIERS=tee,3p-tee`"),
    section("incognito", "`NEARAI_ALLOW_TIERS=tee,incognito` (add `3p-tee` if you use those too)"),
    "## Not supported by this plugin",
    "",
    "These use other endpoints (images, embeddings, reranking, transcription, typed decisions, PII detection), which the",
    "plugin refuses rather than sending unprotected.",
    "",
    HEAD,
    ...unsupported.map((m) => row(m).replace(/ \|$/, ` |`)),
    "",
    "Model ids are the NEAR AI catalog ids. If models.dev lists a model under a different id, the id that opencode sends",
    "must be the NEAR AI one.",
    "",
  ].join("\n")
}
