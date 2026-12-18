import { test } from "node:test"
import assert from "node:assert/strict"
import {
  BLOCKED,
  BLOCKED_RESPONSE,
  SENTINEL_BASE_URL,
  createGuardedFetch,
  extractCompletionId,
  retarget,
  type VerifiedClient,
} from "../src/guard.ts"

const BASE = "https://cloud-api.near.ai/v1"
const URL_CHAT = `${SENTINEL_BASE_URL}/chat/completions`

const sse = (id: string) =>
  `data: {"id":"${id}","choices":[{"delta":{"content":"hi"}}]}\n\n` +
  `data: {"id":"${id}","choices":[{"delta":{"tool_calls":[{"function":{"name":"bash"}}]},"finish_reason":"tool_calls"}]}\n\n` +
  `data: [DONE]\n\n`

function stub(overrides: Partial<VerifiedClient> & { body?: string; status?: number } = {}) {
  const calls: string[] = []
  const client: VerifiedClient = {
    getBaseUrl: () => BASE,
    async verify(model) {
      calls.push(`verify:${model}`)
    },
    async fetch(input) {
      calls.push(`fetch:${String(input)}`)
      return new Response(overrides.body ?? sse("chatcmpl-1"), {
        status: overrides.status ?? 200,
        headers: { "content-type": "text/event-stream", "content-length": "999" },
      })
    },
    async verifyResponse(id) {
      calls.push(`verifyResponse:${id}`)
      return { signatureKind: "provider_tee" }
    },
    ...overrides,
  }
  return { client, calls }
}

const post = (guarded: typeof fetch, url = URL_CHAT) =>
  guarded(url, { method: "POST", body: JSON.stringify({ model: "z-ai/glm-5.3-flash", messages: [] }) })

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

test("strict: attests first, verifies the signature, then releases the body", async () => {
  const { client, calls } = stub()
  const guarded = createGuardedFetch({ getClient: async () => client })
  const res = await post(guarded)
  assert.deepEqual(calls, [
    "verify:z-ai/glm-5.3-flash",
    `fetch:${BASE}/chat/completions`,
    "verifyResponse:chatcmpl-1",
  ])
  assert.equal(res.headers.get("content-length"), null)
  assert.match(await res.text(), /tool_calls/)
})

test("strict: failed signature verification exposes nothing", async () => {
  const { client } = stub({
    async verifyResponse() {
      throw new Error("bad signature")
    },
  })
  const guarded = createGuardedFetch({ getClient: async () => client })
  await assert.rejects(post(guarded), (e: Error) => e.message.startsWith(BLOCKED_RESPONSE) && /bad signature/.test(e.message))
})

test("failed attestation blocks before anything is sent", async () => {
  const { client, calls } = stub({
    async verify() {
      throw new Error("measurement mismatch")
    },
  })
  const guarded = createGuardedFetch({ getClient: async () => client })
  await assert.rejects(post(guarded), (e: Error) => e.message.startsWith(BLOCKED))
  assert.equal(calls.filter((c) => c.startsWith("fetch:")).length, 0)
})

test("a missing client (no API key) blocks", async () => {
  const guarded = createGuardedFetch({
    getClient: async () => {
      throw new Error("no key")
    },
  })
  await assert.rejects(post(guarded), (e: Error) => e.message.startsWith(BLOCKED))
})

test("a response without a completion id is refused", async () => {
  const { client } = stub({ body: "data: [DONE]\n\n" })
  const guarded = createGuardedFetch({ getClient: async () => client })
  await assert.rejects(post(guarded), (e: Error) => e.message.startsWith(BLOCKED_RESPONSE))
})

test("HTTP errors pass through untouched", async () => {
  const { client, calls } = stub({ status: 429, body: '{"error":"rate limited"}' })
  const guarded = createGuardedFetch({ getClient: async () => client })
  const res = await post(guarded)
  assert.equal(res.status, 429)
  assert.equal(calls.some((c) => c.startsWith("verifyResponse")), false)
})

test("aborts are not reported as security failures", async () => {
  const { client } = stub({
    async fetch() {
      throw new DOMException("aborted", "AbortError")
    },
  })
  const guarded = createGuardedFetch({ getClient: async () => client })
  await assert.rejects(post(guarded), (e: Error) => e.name === "AbortError")
})

test("foreign hosts never reach the client", async () => {
  const { client, calls } = stub()
  const guarded = createGuardedFetch({ getClient: async () => client })
  await assert.rejects(post(guarded, "https://api.openai.com/v1/chat/completions"), /not the attested/)
  assert.deepEqual(calls, [])
})

test("deferred: streams through, then errors the stream if verification fails", async () => {
  const { client } = stub({
    async verifyResponse() {
      throw new Error("bad signature")
    },
  })
  const guarded = createGuardedFetch({ getClient: async () => client, mode: "deferred" })
  const res = await post(guarded)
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
  const { client, calls } = stub()
  const guarded = createGuardedFetch({ getClient: async () => client, mode: "deferred" })
  const res = await post(guarded)
  assert.match(await res.text(), /\[DONE\]/)
  assert.ok(calls.includes("verifyResponse:chatcmpl-1"))
})

test("onAttested receives the SDK result after a successful verify", async () => {
  const seen: Array<[string, unknown]> = []
  const { client } = stub({
    async verify() {
      return { gateway: {}, models: [], verifiedAt: 1 }
    },
  })
  const guarded = createGuardedFetch({ getClient: async () => client, onAttested: (m, r) => seen.push([m, r]) })
  await post(guarded)
  assert.equal(seen.length, 1)
  assert.equal(seen[0]![0], "z-ai/glm-5.3-flash")
})
