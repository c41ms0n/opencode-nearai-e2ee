import type { CatalogModel } from "../src/catalog.ts"

/** The slice of NEAR AI's GET /v1/models `ModelInfo` that the drift check reads. */
export type LiveModel = {
  id: string
  /** USD per million tokens (the legacy `pricing.input` / `pricing.output` fields). */
  input?: number
  output?: number
  deprecationDate?: string
  successor?: string
}

export type Drift = {
  /** Live models the catalog has never heard of. */
  added: LiveModel[]
  /** Chat models in the catalog that the live API no longer lists. */
  removed: string[]
  /** Live models with a planned deprecation. */
  deprecated: LiveModel[]
  priceChanged: { id: string; field: "input" | "output"; catalog: number; live: number }[]
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined)

/** Throws on anything that is not `{ data: [{ id: string, ... }] }`, so a changed API fails loudly. */
export function parseModels(body: unknown): LiveModel[] {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) throw new Error("unexpected response shape: no `data` array")
  return data.map((entry, index) => {
    const item = entry as Record<string, any> | null
    const id = text(item?.["id"])
    if (!id) throw new Error(`unexpected response shape: data[${index}] has no id`)
    return {
      id,
      input: num(item?.["pricing"]?.input),
      output: num(item?.["pricing"]?.output),
      deprecationDate: text(item?.["deprecation_date"]),
      successor: text(item?.["successor_model_id"]),
    }
  })
}

const EPSILON = 1e-9

export function diffCatalog(catalog: readonly CatalogModel[], live: readonly LiveModel[]): Drift {
  const known = new Map(catalog.map((model) => [model.id, model]))
  const liveById = new Map(live.map((model) => [model.id, model]))

  const priceChanged: Drift["priceChanged"] = []
  for (const model of catalog) {
    // Prices of non-chat models mean other units (per image, per request).
    if (model.kind !== "chat") continue
    const current = liveById.get(model.id)
    if (!current) continue
    for (const field of ["input", "output"] as const) {
      const listed = model.price[field]
      const now = current[field]
      if (listed !== null && now !== undefined && Math.abs(listed - now) > EPSILON) {
        priceChanged.push({ id: model.id, field, catalog: listed, live: now })
      }
    }
  }

  return {
    added: live.filter((model) => !known.has(model.id)),
    // Only chat models: the API describes itself as the list for completions, and
    // whether it also lists images, embeddings and the like is not guaranteed.
    removed: catalog.filter((model) => model.kind === "chat" && !liveById.has(model.id)).map((model) => model.id),
    deprecated: live.filter((model) => model.deprecationDate),
    priceChanged,
  }
}

export const hasDrift = (drift: Drift) =>
  drift.added.length + drift.removed.length + drift.deprecated.length + drift.priceChanged.length > 0

const list = (items: string[]) => (items.length ? items.join("\n") : "_none_")

export function renderReport(drift: Drift, checkedAt: string): string {
  return [
    "# NEAR AI model catalog drift",
    "",
    `Checked ${checkedAt} against \`GET https://cloud-api.near.ai/v1/models\`.`,
    "",
    `## New models (${drift.added.length})`,
    list(drift.added.map((m) => `- \`${m.id}\``)),
    "",
    `## No longer listed (${drift.removed.length})`,
    list(drift.removed.map((id) => `- \`${id}\``)),
    "",
    `## Planned deprecations (${drift.deprecated.length})`,
    list(drift.deprecated.map((m) => `- \`${m.id}\` on ${m.deprecationDate}${m.successor ? `, successor \`${m.successor}\`` : ""}`)),
    "",
    `## Price changes (${drift.priceChanged.length})`,
    list(drift.priceChanged.map((c) => `- \`${c.id}\` ${c.field}: $${c.catalog} -> $${c.live} per million tokens`)),
    "",
    "## What to do",
    "",
    "1. Update `src/catalog.ts` (new models, removals, prices).",
    "2. **Check the privacy tier of every new model by hand on https://near.ai/models.** The API has no",
    "   tier field, so this check cannot detect a model that moved between Private TEE, Private 3P TEE and",
    "   Incognito. A wrong tier can show a weaker guarantee as a stronger one.",
    "3. Run `npm run docs` to regenerate `docs/models.md`, then `npm test`.",
    "",
  ].join("\n")
}
