import { test } from "bun:test"
import assert from "node:assert/strict"

// Runtime smoke test for the real @nearai/inference-sdk under Bun. No network is used: it only
// proves that the package imports and that clients of every kind the plugin builds can be
// constructed. The guard tests use a stub client, so without this a breaking SDK release or a
// Bun incompatibility would not be noticed until the first real request.
const OPTIONS = [
  { label: "e2ee", e2ee: true, ohttp: false },
  { label: "gateway", e2ee: false, ohttp: false },
  { label: "e2ee + OHTTP", e2ee: true, ohttp: true },
] as const

for (const { label, e2ee, ohttp } of OPTIONS) {
  test(`SDK client constructs under Bun: ${label}`, async () => {
    const { InferenceClient } = await import("@nearai/inference-sdk/node")
    const client = new InferenceClient({ apiKey: "sk-smoke-test", e2ee, ohttp })
    // The surface guard.ts's VerifiedClient depends on.
    assert.equal(typeof client.fetch, "function")
    assert.equal(typeof client.verify, "function")
    assert.equal(typeof client.verifyResponse, "function")
    assert.equal(new URL(client.getBaseUrl()).hostname, "cloud-api.near.ai")
  })
}

test("the plugin entry loads under Bun and exposes the OpenCode 2 setup()", async () => {
  const plugin = (await import("../src/index.ts")).default as { id?: string; setup?: unknown }
  assert.equal(plugin.id, "nearai")
  assert.equal(typeof plugin.setup, "function")
})

test("the AI SDK transport the plugin pins resolves under Bun", () => {
  assert.match(import.meta.resolve("@ai-sdk/openai-compatible"), /^file:\/\//)
})
