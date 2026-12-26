import { test } from "node:test"
import assert from "node:assert/strict"
import { CATALOG } from "../src/catalog.ts"
import { diffCatalog, hasDrift, parseModels, renderReport, type LiveModel } from "../scripts/catalog-diff.ts"

/** A live API that agrees with the catalog (chat models only, as the endpoint documents). */
const matching = (): LiveModel[] =>
  CATALOG.filter((m) => m.kind === "chat").map((m) => ({ id: m.id, input: m.price.input ?? undefined, output: m.price.output ?? undefined }))

test("parseModels reads the OpenAI-style list and the fields the check needs", () => {
  const live = parseModels({
    object: "list",
    data: [{ id: "a/b", pricing: { input: 1.5, output: 3 }, deprecation_date: "2027-01-01", successor_model_id: "a/c" }, { id: "x/y" }],
  })
  assert.deepEqual(live[0], { id: "a/b", input: 1.5, output: 3, deprecationDate: "2027-01-01", successor: "a/c" })
  assert.equal(live[1]!.input, undefined)
})

test("parseModels fails loudly when the shape changes", () => {
  assert.throws(() => parseModels({}), /no `data` array/)
  assert.throws(() => parseModels({ data: [{ nope: 1 }] }), /no id/)
  assert.throws(() => parseModels(null), /no `data` array/)
})

test("a live API that matches the catalog has no drift", () => {
  assert.equal(hasDrift(diffCatalog(CATALOG, matching())), false)
})

test("new, removed, deprecated and repriced models are reported", () => {
  const live = matching().filter((m) => m.id !== "openai/gpt-5.5")
  live.push({ id: "openai/gpt-7" })
  const glm = live.find((m) => m.id === "z-ai/glm-5.3-flash")!
  glm.input = 0.09
  glm.deprecationDate = "2027-03-01"
  const drift = diffCatalog(CATALOG, live)
  assert.deepEqual(drift.added.map((m) => m.id), ["openai/gpt-7"])
  assert.deepEqual(drift.removed, ["openai/gpt-5.5"])
  assert.deepEqual(drift.deprecated.map((m) => m.id), ["z-ai/glm-5.3-flash"])
  assert.deepEqual(drift.priceChanged, [{ id: "z-ai/glm-5.3-flash", field: "input", catalog: 0.08, live: 0.09 }])
  assert.equal(hasDrift(drift), true)
})

test("catalog models that are not chat models are never reported as removed", () => {
  // The live list has none of the image, embedding, rerank, transcription, decision or privacy models.
  const drift = diffCatalog(CATALOG, matching())
  assert.deepEqual(drift.removed, [])
})

test("the report warns that tiers cannot be checked from the API", () => {
  const text = renderReport(diffCatalog(CATALOG, [...matching(), { id: "new/model" }]), "2027-01-01T00:00:00Z")
  assert.match(text, /new\/model/)
  assert.match(text, /privacy tier of every new model by hand/)
})
