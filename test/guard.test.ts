import { test } from "bun:test"
import assert from "node:assert/strict"
import {
  BLOCKED,
  BLOCKED_RESPONSE,
  SENTINEL_BASE_URL,
  createGuardedFetch,
  extractCompletionId,
  retarget,
  type FetchFunction,
  type ClientKind,
  type GuardOptions,
  type VerifiedClient,
} from "../src/guard.ts"
import { gatewayOnlyTier, parsePolicy, type Tier } from "../src/tier.ts"
import { CATALOG } from "../src/catalog.ts"

const BASE = "https://cloud-api.near.ai/v1"
const URL_CHAT = `${SENTINEL_BASE_URL}/chat/completions`
const MODEL = "z-ai/glm-5.3-flash"

const sse = (id: string) =>
  `data: {"id":"${id}","choices":[{"delta":{"content":"hi"}}]}\n\n` +
  `data: {"id":"${id}","choices":[{"delta":{"tool_calls":[{"function":{"name":"bash"}}]},"finish_reason":"tool_calls"}]}\n\n` +
  `data: [DONE]\n\n`

type StubOptions = {
  /** `models: []` simulates a gateway-only model (no NEAR model attestation). */
  models?: unknown[]
  body?: string
  status?: number
  verifyError?: Error
  verifyResponseError?: Error
  fetchError?: Error
}

function stub(o: StubOptions = {}) {
  const calls: string[] = []
  const make = (kind: ClientKind): VerifiedClient => ({
    getBaseUrl: () => BASE,
    async verify(model) {
      calls.push(`verify:${kind}:${model}`)
      if (o.verifyError) throw o.verifyError
      return { gateway: {}, models: o.models ?? [{}], verifiedAt: 1 }
    },
    async fetch(input) {
      calls.push(`fetch:${kind}:${String(input)}`)
      if (o.fetchError) throw o.fetchError
      return new Response(o.body ?? sse("chatcmpl-1"), {
        status: o.status ?? 200,
        headers: { "content-type": "text/event-stream", "content-length": "999" },
      })
    },
    async verifyResponse(id) {
      calls.push(`verifyResponse:${kind}:${id}`)
      if (o.verifyResponseError) throw o.verifyResponseError
      return { signatureKind: "provider_tee" }
    },
  })
  const getClient = async (kind: ClientKind) => {
    calls.push(`client:${kind}`)
    return make(kind)
  }
  return { calls, getClient }
}

const guard = (s: ReturnType<typeof stub>, extra: Partial<GuardOptions> = {}) =>
  createGuardedFetch({ getClient: s.getClient, policy: new Set<Tier>(["tee"]), gatewayOnlyTier, ...extra })

const post = (guarded: FetchFunction, model = MODEL, url = URL_CHAT) =>
  guarded(url, { method: "POST", body: JSON.stringify({ model, messages: [] }) })

test("extractCompletionId reads JSON and SSE bodies", () => {
  assert.equal(extractCompletionId('{"id":"abc","choices":[]}'), "abc")
  assert.equal(extractCompletionId(sse("xyz")), "xyz")
  assert.equal(extractCompletionId("data: [DONE]\n\n"), undefined)
  assert.equal(extractCompletionId("garbage"), undefined)
})

test("retarget maps the sentinel to the attested gateway and refuses everything else", () => {
  assert.equal(retarget(URL_CHAT, BASE), `${BASE}/chat/completions`)
  assert.equal(retarget(`${BASE}/chat/completions?x=1`, BASE), `${BASE}/chat/completions?x=1`)
  assert.throws(() => retarget("https://api.openai.com/v1/chat/completions", BASE), /not the attested/)
  assert.throws(() => retarget("https://evil.example/near.ai/v1/chat/completions", BASE), /not the attested/)
  assert.throws(() => retarget(`${SENTINEL_BASE_URL}/embeddings`, BASE), /Only \/chat\/completions/)
  assert.throws(() => retarget("/v1/chat/completions", BASE), /malformed/)
})

test("tee tier: attests, uses the E2EE client, verifies the signature, then releases the body", async () => {
  const s = stub()
  const res = await post(guard(s))
  assert.deepEqual(s.calls, [
    "client:gateway",
    `verify:gateway:${MODEL}`,
    "client:e2ee",
    `verify:e2ee:${MODEL}`,
    `fetch:e2ee:${BASE}/chat/completions`,
    "verifyResponse:e2ee:chatcmpl-1",
  ])
  assert.equal(res.headers.get("content-length"), null)
  assert.match(await res.text(), /tool_calls/)
})

test("onAttested reports the tier", async () => {
  const seen: Array<[string, Tier]> = []
  await post(guard(stub(), { onAttested: (m, _r, t) => seen.push([m, t]) }))
  assert.deepEqual(seen, [[MODEL, "tee"]])
})

test("strict: failed signature verification exposes nothing", async () => {
  const s = stub({ verifyResponseError: new Error("bad signature") })
  await assert.rejects(post(guard(s)), (e: Error) => e.message.startsWith(BLOCKED_RESPONSE) && /bad signature/.test(e.message))
})

test("failed attestation blocks before anything is sent", async () => {
  const s = stub({ verifyError: new Error("measurement mismatch") })
  await assert.rejects(post(guard(s)), (e: Error) => e.message.startsWith(BLOCKED))
  assert.equal(s.calls.filter((c) => c.startsWith("fetch:")).length, 0)
})

test("a missing client (no API key) blocks", async () => {
  const guarded = createGuardedFetch({
    getClient: async () => {
      throw new Error("no key")
    },
    policy: new Set<Tier>(["tee"]),
    gatewayOnlyTier,
  })
  await assert.rejects(post(guarded), (e: Error) => e.message.startsWith(BLOCKED))
})

test("a response without a completion id is refused", async () => {
  await assert.rejects(post(guard(stub({ body: "data: [DONE]\n\n" }))), (e: Error) => e.message.startsWith(BLOCKED_RESPONSE))
})

test("HTTP errors pass through untouched", async () => {
  const s = stub({ status: 429, body: '{"error":"rate limited"}' })
  const res = await post(guard(s))
  assert.equal(res.status, 429)
  assert.equal(s.calls.some((c) => c.startsWith("verifyResponse")), false)
})

test("aborts are not reported as security failures", async () => {
  const s = stub({ fetchError: new DOMException("aborted", "AbortError") })
  await assert.rejects(post(guard(s)), (e: Error) => e.name === "AbortError")
})

test("foreign hosts never reach attestation or fetch", async () => {
  const s = stub()
  await assert.rejects(post(guard(s), MODEL, "https://api.openai.com/v1/chat/completions"), /not the attested/)
  assert.equal(s.calls.some((c) => c.startsWith("verify") || c.startsWith("fetch")), false)
})

test("a request without a model id cannot be classified and is blocked", async () => {
  const s = stub()
  await assert.rejects(guard(s)(URL_CHAT, { method: "POST", body: "{}" }), (e: Error) => /no model id/.test(e.message))
  assert.equal(s.calls.some((c) => c.startsWith("fetch")), false)
})

// --- privacy tiers (issue #71548 section 4) ---

test("gateway-only model is refused by default, before any prompt is sent, and never gets the E2EE client", async () => {
  const s = stub({ models: [] })
  await assert.rejects(post(guard(s), "anthropic/claude-sonnet-5-5"), (e: Error) => {
    return e.message.startsWith(BLOCKED) && /Incognito/.test(e.message) && /NEARAI_ALLOW_TIERS/.test(e.message)
  })
  assert.equal(s.calls.some((c) => c.startsWith("fetch")), false)
  assert.equal(s.calls.includes("client:e2ee"), false)
})

test("a third-party TEE model needs its own opt-in; allowing 3p-tee does not allow incognito", async () => {
  const policy = new Set<Tier>(["tee", "3p-tee"])
  const ok = stub({ models: [] })
  await post(guard(ok, { policy }), "moonshotai/kimi-k3")
  assert.ok(ok.calls.includes(`fetch:gateway:${BASE}/chat/completions`))
  assert.equal(ok.calls.includes("client:e2ee"), false)

  const no = stub({ models: [] })
  await assert.rejects(post(guard(no, { policy }), "openai/gpt-5.5"), (e: Error) => e.message.startsWith(BLOCKED))
  assert.equal(no.calls.some((c) => c.startsWith("fetch")), false)
})

test("an allowed gateway-only model is Gateway-verified, signature-checked, and reported with its real tier", async () => {
  const seen: Tier[] = []
  const s = stub({ models: [] })
  const res = await post(guard(s, { policy: new Set<Tier>(["incognito"]), onAttested: (_m, _r, t) => seen.push(t) }), "openai/gpt-5.5")
  assert.deepEqual(seen, ["incognito"])
  assert.ok(s.calls.includes("verifyResponse:gateway:chatcmpl-1"))
  assert.match(await res.text(), /tool_calls/)
})

test("the SDK result is authoritative: model attestation present means tee, whatever the catalog says", async () => {
  const s = stub({ models: [{}] })
  const seen: Tier[] = []
  await post(guard(s, { onAttested: (_m, _r, t) => seen.push(t) }), "anthropic/claude-sonnet-5-5")
  assert.deepEqual(seen, ["tee"])
})

test("tier labelling never guesses upward", () => {
  assert.equal(gatewayOnlyTier("moonshotai/kimi-k3"), "3p-tee")
  assert.equal(gatewayOnlyTier("openai/gpt-5.5"), "incognito")
  assert.equal(gatewayOnlyTier("some/unlisted-model"), "incognito")
  // Catalog says NEAR TEE, runtime says no model attestation: weakest label.
  assert.equal(gatewayOnlyTier("z-ai/glm-5.3-flash"), "incognito")
})

test("parsePolicy defaults to tee and can only be widened explicitly", () => {
  assert.deepEqual([...parsePolicy(undefined)], ["tee"])
  assert.deepEqual([...parsePolicy("")], ["tee"])
  assert.deepEqual([...parsePolicy("everything,yes")], ["tee"])
  assert.deepEqual([...parsePolicy("Tee, 3p-tee")].sort(), ["3p-tee", "tee"])
  assert.deepEqual([...parsePolicy("incognito")], ["incognito"])
})

test("catalog snapshot is consistent with near.ai/models (65 models: 57 chat; 11 TEE / 4 3P / 42 Incognito)", () => {
  assert.equal(CATALOG.length, 65)
  assert.equal(new Set(CATALOG.map((m) => m.id)).size, 65)
  const chat = CATALOG.filter((m) => m.kind === "chat")
  assert.equal(chat.length, 57)
  const by = (t: Tier) => chat.filter((m) => m.tier === t).length
  assert.deepEqual([by("tee"), by("3p-tee"), by("incognito")], [11, 4, 42])
  assert.equal(CATALOG.filter((m) => m.kind !== "chat").length, 8)
})

// --- deferred mode ---

test("deferred: streams through, then errors the stream if verification fails", async () => {
  const s = stub({ verifyResponseError: new Error("bad signature") })
  const res = await post(guard(s, { mode: "deferred" }))
  const reader = res.body!.getReader()
  let received = ""
  await assert.rejects(async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += new TextDecoder().decode(value)
    }
  }, /bad signature/)
  assert.match(received, /\[DONE\]/) // chunks were already delivered: the documented weakness
})

test("deferred: a good stream completes normally", async () => {
  const s = stub()
  const res = await post(guard(s, { mode: "deferred" }))
  assert.match(await res.text(), /\[DONE\]/)
  assert.ok(s.calls.includes("verifyResponse:e2ee:chatcmpl-1"))
})

test("docs/models.md is generated from the catalog and up to date (run `bun run docs`)", async () => {
  const { readFile } = await import("node:fs/promises")
  const { renderModelsDoc } = await import("../src/modelsdoc.ts")
  const onDisk = await readFile(new URL("../docs/models.md", import.meta.url), "utf8")
  assert.equal(onDisk, renderModelsDoc())
})
