/**
 * Fail-closed transport guard for NEAR AI confidential inference.
 *
 * Maps onto issue anomalyco/opencode#71548, section 5 ("Security enforcement"):
 *
 *  - no silent downgrade to plain OpenAI-compatible HTTP: every request goes
 *    through the NEAR AI SDK client (attestation + E2EE [+ OHTTP]); any host
 *    other than the attested gateway is refused, never passed through;
 *  - no payload is sent before verification: `client.verify(model)` runs first
 *    and a failure throws before a single byte leaves the machine;
 *  - no unverified response reaches opencode: in `strict` mode the whole
 *    response is buffered, its signature is verified with `verifyResponse(id)`,
 *    and only then is it released (so no tool call can run on unverified text);
 *  - everything that cannot be verified is an error, never a fallback.
 *
 * Privacy tiers (issue section 4: capabilities belong to the deployment, not the
 * model): E2EE is only possible for models with NEAR model attestation. For the
 * others (third-party TEE, Incognito) the plugin refuses unless the user's tier
 * policy explicitly allows them, and then it uses a Gateway-verified, non-E2EE
 * client and says so. It never downgrades on its own.
 *
 * This module knows nothing about opencode; the clients are injected.
 */
import { TIER_LABEL, TIER_NOTE, TIERS, describePolicy, type Tier } from "./tier.ts"

export const BLOCKED = "NEAR AI: refusing to send this request."
export const BLOCKED_RESPONSE = "NEAR AI: refusing to use this response."

/** `.invalid` never resolves (RFC 6761): a request that skips the guard dies at DNS. */
export const SENTINEL_HOST = "nearai.invalid"
export const SENTINEL_BASE_URL = `https://${SENTINEL_HOST}/v1`

const NEAR_HOST = /(^|\.)near\.ai$/
const ALLOWED_PATH = "/chat/completions"

/**
 * A plain fetch function. Not `typeof fetch`: Bun's global `fetch` type also carries
 * `preconnect`, which neither the SDK's client nor this guard provides, and which no caller
 * of a guarded fetch needs.
 */
export type FetchFunction = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/** The slice of `InferenceClient` (@nearai/inference-sdk/node) the guard relies on. */
export interface VerifiedClient {
  fetch: FetchFunction
  getBaseUrl(): string
  verify(model: string): Promise<unknown>
  verifyResponse(id: string): Promise<{ signatureKind?: string }>
}

/**
 * - `strict`   (default): buffer the full response, verify, then release it.
 *              Satisfies "do not expose unverified responses or run tool calls
 *              before verification". Cost: no incremental token streaming.
 * - `deferred`: stream through, verify after the last chunk and error the stream
 *              if verification fails. Weaker: text/tool calls seen earlier were
 *              not yet verified. Opt-in only.
 */
export type ResponseVerification = "strict" | "deferred"

/** `e2ee`: encrypts Chat to an attested model. `gateway`: Gateway-verified, no model E2EE. */
export type ClientKind = "e2ee" | "gateway"

export interface GuardOptions {
  getClient: (kind: ClientKind) => Promise<VerifiedClient>
  /** Tiers the user has allowed. Anything else is refused before a prompt is sent. */
  policy: ReadonlySet<Tier>
  /** Tier to assume for a model with no NEAR model attestation (3P TEE or Incognito). */
  gatewayOnlyTier: (model: string) => Tier
  mode?: ResponseVerification
  /** Called with the verdict after each verified response (status UI, logs). */
  onVerified?: (info: { id: string; signatureKind?: string }) => void
  /** Called with the SDK's attestation result each time a model is attested. */
  onAttested?: (model: string, result: unknown, tier: Tier) => void
  onBlocked?: (reason: string) => void
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const isAbort = (error: unknown) =>
  error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")

/** SDK failures (ApiError / VerificationError) and anything we throw ourselves. */
const isSecurityFailure = (error: unknown) =>
  error instanceof Error &&
  (error.name === "VerificationError" ||
    error.name === "ApiError" ||
    "failure" in error ||
    error.message.startsWith("NEAR AI:"))

const blocked = (prefix: string, reason: string, cause?: unknown) => {
  const text = reason.trim()
  return new Error(`${prefix} ${/[.!?]$/.test(text) ? text : `${text}.`}`, { cause })
}

/** Pull the completion id out of a JSON body or a fully buffered SSE body. */
export function extractCompletionId(body: string): string | undefined {
  if (body.trimStart().startsWith("{")) {
    try {
      const id = (JSON.parse(body) as { id?: unknown }).id
      if (typeof id === "string" && id) return id
    } catch {
      /* fall through to SSE parsing */
    }
  }
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue
    const data = line.slice(5).trim()
    if (!data || data === "[DONE]") continue
    try {
      const id = (JSON.parse(data) as { id?: unknown }).id
      if (typeof id === "string" && id) return id
    } catch {
      /* ignore non-JSON events */
    }
  }
  return undefined
}

function requestUrl(input: string | URL | Request): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url
}

/**
 * Point the request at the attested gateway. Only the sentinel and near.ai hosts
 * are accepted, and only Chat Completions: the SDK's E2EE does not cover other
 * endpoints, so anything else is refused instead of being sent unprotected.
 */
export function retarget(input: string | URL | Request, base: string): string {
  let url: URL
  try {
    url = new URL(requestUrl(input))
  } catch {
    throw blocked(BLOCKED, "Relative or malformed URL.")
  }
  if (url.hostname !== SENTINEL_HOST && !NEAR_HOST.test(url.hostname)) {
    throw blocked(BLOCKED, `Host ${url.hostname} is not the attested NEAR AI gateway.`)
  }
  const path = url.pathname.replace(/^\/v1(?=\/)/, "")
  if (path !== ALLOWED_PATH) {
    throw blocked(BLOCKED, `Only ${ALLOWED_PATH} is supported with E2EE, got ${url.pathname}.`)
  }
  return `${base.replace(/\/+$/, "")}${path}${url.search}`
}

function modelOf(body: unknown): string | undefined {
  if (typeof body !== "string") return undefined
  try {
    const model = (JSON.parse(body) as { model?: unknown }).model
    return typeof model === "string" && model ? model : undefined
  } catch {
    return undefined
  }
}

export function createGuardedFetch(options: GuardOptions): FetchFunction {
  const mode = options.mode ?? "strict"

  const block = (prefix: string, reason: string, cause?: unknown) => {
    options.onBlocked?.(reason)
    return blocked(prefix, reason, cause)
  }

  const verifyOrThrow = async (client: VerifiedClient, id: string) => {
    try {
      const verified = await client.verifyResponse(id)
      options.onVerified?.({ id, signatureKind: verified?.signatureKind })
    } catch (error) {
      throw block(BLOCKED_RESPONSE, `Signature verification failed: ${message(error)}`, error)
    }
  }

  const hasModelAttestation = (result: unknown) => {
    const models = (result as { models?: unknown } | null | undefined)?.models
    return Array.isArray(models) && models.length > 0
  }

  return async (input, init) => {
    // Host and path are checked before any network call.
    let gateway: VerifiedClient
    try {
      gateway = await options.getClient("gateway")
    } catch (error) {
      throw block(BLOCKED, message(error), error)
    }
    try {
      retarget(input, gateway.getBaseUrl())
    } catch (error) {
      options.onBlocked?.(message(error))
      throw error
    }

    // The model decides the tier, so a request without one cannot be classified.
    const model = modelOf(init?.body)
    if (!model) throw block(BLOCKED, "The request has no model id, so its privacy tier cannot be determined.")

    // Classify with attestation only; no prompt has been sent at this point.
    let probe: unknown
    try {
      probe = await gateway.verify(model)
    } catch (error) {
      if (isAbort(error)) throw error
      throw block(BLOCKED, `Attestation failed for ${model}: ${message(error)}`, error)
    }

    // The SDK's attestation is authoritative: model attestation present means the
    // NEAR TEE tier. The catalog only labels what is left over.
    const tier: Tier = hasModelAttestation(probe) ? "tee" : options.gatewayOnlyTier(model)
    if (!options.policy.has(tier)) {
      throw block(
        BLOCKED,
        `${model} is ${TIER_LABEL[tier]}. ${TIER_NOTE[tier]} Allowed tiers: ${describePolicy(options.policy)}. ` +
          `To use it anyway, set NEARAI_ALLOW_TIERS to include "${tier}" (tiers: ${TIERS.join(", ")}).`,
      )
    }

    let client = gateway
    let attested = probe
    if (tier === "tee") {
      try {
        client = await options.getClient("e2ee")
        attested = await client.verify(model)
      } catch (error) {
        if (isAbort(error)) throw error
        throw block(BLOCKED, `Attestation failed for ${model}: ${message(error)}`, error)
      }
    }
    options.onAttested?.(model, attested, tier)
    const target = retarget(input, client.getBaseUrl())

    let response: Response
    try {
      response = await client.fetch(target, init)
    } catch (error) {
      if (isAbort(error)) throw error
      if (isSecurityFailure(error)) throw block(BLOCKED, message(error), error)
      throw error
    }

    // Errors carry no signature; hand them to opencode as they are.
    if (!response.ok || !response.body) return response

    const headers = new Headers(response.headers)
    // Body is re-materialised after decryption.
    headers.delete("content-length")
    headers.delete("content-encoding")

    if (mode === "strict") {
      const text = await response.text()
      const id = extractCompletionId(text)
      if (!id) throw block(BLOCKED_RESPONSE, "Response carried no completion id, so it cannot be verified.")
      await verifyOrThrow(client, id)
      return new Response(text, { status: response.status, statusText: response.statusText, headers })
    }

    // deferred: pass chunks through, verify once the stream is complete.
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let seen = ""
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read()
          if (!done) {
            // Only the head is needed to find the id; keep memory bounded.
            if (seen.length < 1_000_000) seen += decoder.decode(value, { stream: true })
            controller.enqueue(value)
            return
          }
          const id = extractCompletionId(seen)
          if (!id) throw block(BLOCKED_RESPONSE, "Response carried no completion id, so it cannot be verified.")
          await verifyOrThrow(client, id)
          controller.close()
        } catch (error) {
          controller.error(error)
        }
      },
      cancel: (reason) => reader.cancel(reason),
    })
    return new Response(stream, { status: response.status, statusText: response.statusText, headers })
  }
}
