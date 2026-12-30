// Types only; opencode injects the runtime (same approach as tinfoilsh/opencode-provider).
import type { Plugin, PluginModule } from "@opencode-ai/plugin"
import type { Plugin as PluginV2 } from "@opencode/plugin/promise/plugin"
import type { InferenceClient } from "@nearai/inference-sdk/node"
import {
  BLOCKED,
  BLOCKED_RESPONSE,
  SENTINEL_BASE_URL,
  createGuardedFetch,
  type ClientKind,
  type ResponseVerification,
  type VerifiedClient,
} from "./guard.ts"
import { describePolicy, gatewayOnlyTier, parsePolicy } from "./tier.ts"
import { HELP_URL, StatusTracker } from "./status.ts"

export type { NearStatus } from "./status.ts"

/**
 * NEAR AI provider plugin for opencode.
 *
 * models.dev already describes the `nearai` provider and its models, so this
 * plugin adds no catalog. It replaces the *transport* of that provider with the
 * official @nearai/inference-sdk client:
 *
 *   attestation (gateway + model) -> E2EE to the attested model [-> OHTTP]
 *   -> signature verification of every response, before opencode sees it.
 *
 * Fails closed. A model that supports E2EE always gets it; gateway-only tiers (no model
 * attestation, so no E2EE possible) are refused unless NEARAI_ALLOW_TIERS opts into them.
 *
 * Environment:
 *   NEARAI_API_KEY                    key for headless use (else `opencode auth login`)
 *   NEARAI_ALLOW_TIERS                "tee" (default) | any of tee,3p-tee,incognito. Models in a
 *                                     tier that is not allowed are refused before anything is sent.
 *                                     3p-tee and incognito have no end-to-end encryption to the model.
 *   NEARAI_OHTTP=1                    also encapsulate requests in OHTTP (Ed25519 only)
 *   NEARAI_RESPONSE_VERIFICATION      "strict" (default) | "deferred"  (see guard.ts)
 *   NEARAI_DEBUG=1                    log to stderr
 */

// TODO: confirm against models.dev (packages/.../nearai.ts) that this is the provider id.
const PROVIDER_ID = "nearai"

/**
 * `file://` specifier on purpose: opencode 2 rewrites the bare
 * `aisdk:@ai-sdk/openai-compatible` to its native transport when the user config
 * has a provider entry, and the native transport never calls the `sdk` hook that
 * installs the guard. (Same reasoning as the Tinfoil plugin.)
 */
const SDK_PACKAGE = `aisdk:${import.meta.resolve("@ai-sdk/openai-compatible")}`
/** Base URL opencode 2 reports for every request on the AI SDK route. */
const AISDK_PLACEHOLDER_URL = "https://ai-sdk.local"

const debug = (text: string) => {
  if (process.env["NEARAI_DEBUG"]) console.error(`[nearai] ${text}`)
}

const mode = (): ResponseVerification =>
  process.env["NEARAI_RESPONSE_VERIFICATION"] === "deferred" ? "deferred" : "strict"

const ohttp = () => process.env["NEARAI_OHTTP"] === "1"

// One tracker per process: it publishes what this process verified for the TUI half.
const policy = () => parsePolicy(process.env["NEARAI_ALLOW_TIERS"])

let tracker: StatusTracker | undefined
const status = () =>
  (tracker ??= new StatusTracker({ ohttp: ohttp(), mode: mode(), policy: describePolicy(policy()), debug }))

// One verified client per API key and kind. Failures are not cached: a later request retries.
const clients = new Map<string, Promise<VerifiedClient>>()

const clientFor = (apiKey: string | undefined, kind: ClientKind): Promise<VerifiedClient> => {
  if (!apiKey) {
    return Promise.reject(
      new Error(`${BLOCKED} No NEAR AI API key. Run \`opencode auth login\` or set NEARAI_API_KEY.`),
    )
  }
  const key = `${kind}:${apiKey}`
  let client = clients.get(key)
  if (!client) {
    client = import("@nearai/inference-sdk/node").then(
      ({ InferenceClient }) =>
        new InferenceClient({
          apiKey,
          // "e2ee" encrypts Chat to an attested model. It is only ever used for models
          // the SDK reports as having model attestation (the Private TEE tier). The
          // "gateway" client is used only when the user's tier policy allows a
          // gateway-only model; the guard never switches to it by itself.
          e2ee: kind === "e2ee",
          ohttp: ohttp(),
        }) as unknown as VerifiedClient,
    )
    client.catch(() => clients.delete(key))
    clients.set(key, client)
  }
  return client
}

const guardFor = (apiKey: () => string | undefined) =>
  createGuardedFetch({
    getClient: (kind) => clientFor(apiKey(), kind),
    policy: policy(),
    gatewayOnlyTier,
    mode: mode(),
    onAttested: (model, result, tier) => {
      debug(`attested ${model} (${tier})`)
      status().attested(model, result, tier)
    },
    onVerified: (info) => {
      debug(`verified ${info.signatureKind ?? "?"} signature for ${info.id}`)
      status().responseVerified(info)
    },
    onBlocked: (reason) => {
      debug(`blocked: ${reason}`)
      status().blocked(reason)
    },
  })

/** OpenCode 1.x: options.fetch + sentinel base URL, key from the auth loader. */
export const NearAIProvider: Plugin = async () => {
  let storedKey: string | undefined
  const guarded = guardFor(() => storedKey ?? process.env["NEARAI_API_KEY"])
  return {
    async config(config) {
      const providers = ((config as Record<string, any>)["provider"] ??= {})
      const entry = (providers[PROVIDER_ID] ??= {})
      const options = (entry.options ??= {})
      options.fetch = guarded
      // Otherwise the base URL is the real host, and a request that skipped our
      // fetch would reach it as ordinary (non-E2EE) HTTPS.
      options.baseURL = SENTINEL_BASE_URL
      status().installGuard()
    },
    auth: {
      provider: PROVIDER_ID,
      methods: [{ type: "api", label: "NEAR AI API key" }],
      async loader(auth) {
        try {
          const stored = await auth()
          if (stored?.type === "api") storedKey = stored.key
        } catch (error) {
          debug(`could not read stored auth: ${error instanceof Error ? error.message : error}`)
        }
        status().installGuard()
        return { ...(storedKey ? { apiKey: storedKey } : {}), baseURL: SENTINEL_BASE_URL, fetch: guarded }
      },
    },
    dispose: async () => tracker?.dispose(),
  }
}

/** OpenCode 2: setup() owns provider/model transforms and the AI SDK hook. */
const plugin: PluginV2 & PluginModule = {
  id: PROVIDER_ID,
  server: NearAIProvider,
  async setup(ctx) {
    // Everything a NEAR AI model ends up with is this SDK, pinned to the sentinel,
    // with the guard as its only transport.
    await ctx.aisdk.hook(
      "sdk",
      async (event) => {
        if (event.model.providerID !== PROVIDER_ID) return
        const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible")
        const apiKey = (event.options.apiKey as string | undefined) ?? process.env["NEARAI_API_KEY"]
        event.sdk = createOpenAICompatible({
          ...event.options,
          name: PROVIDER_ID,
          baseURL: SENTINEL_BASE_URL,
          includeUsage: event.options.includeUsage !== false,
          // @ai-sdk/openai-compatible types `fetch` as `typeof fetch`, which under Bun's types also
          // carries `preconnect`. The SDK only ever calls it as a function.
          fetch: guardFor(() => apiKey) as typeof fetch,
        })
      },
      { providerID: PROVIDER_ID },
    )

    // opencode 2 retries unknown provider errors forever. A rejected attestation or
    // signature must reach the user instead; the next request re-verifies.
    await ctx.session.hook("retry", (event) => {
      const text = event.error.message
      if (text.startsWith(BLOCKED) || text.startsWith(BLOCKED_RESPONSE)) event.decision = { retry: false }
    })

    // The native transport cannot be guarded. On the AI SDK route baseURL is a fixed
    // placeholder, so anything else means a request is about to go out natively.
    await ctx.session.hook(
      "model.request",
      (event) => {
        if (event.baseURL === undefined || event.baseURL === AISDK_PLACEHOLDER_URL) return
        event.baseURL = SENTINEL_BASE_URL
        throw new Error(
          `${BLOCKED} opencode routed it around the NEAR AI plugin's encrypted transport, so it would ` +
            `not be E2EE. Remove any "package" override for the ${PROVIDER_ID} provider. See ${HELP_URL}`,
        )
      },
      { providerID: PROVIDER_ID },
    )

    // Pin on the provider, every model and every variant, overwriting user config:
    // a base URL that is not the sentinel is a destination that skips the guard.
    const pin = (target: { package?: string; settings?: Record<string, any>; variants?: any[] }) => {
      target.package = SDK_PACKAGE
      target.settings = { ...target.settings, baseURL: SENTINEL_BASE_URL }
      for (const variant of target.variants ?? []) {
        if (variant?.settings && "baseURL" in variant.settings) variant.settings.baseURL = SENTINEL_BASE_URL
      }
    }

    await ctx.provider.transform((editor) => {
      if (!editor.get(PROVIDER_ID)) {
        debug(`provider "${PROVIDER_ID}" not found in the catalog; nothing to guard`)
        return
      }
      editor.update(PROVIDER_ID, pin as any)
    })

    // Final pass on the model collection, which user config or a later plugin can still edit.
    await ctx.model.transform((editor) => {
      for (const model of editor.list(PROVIDER_ID)) editor.update(PROVIDER_ID, String(model.id), pin as any)
    })

    status().installGuard()
    return () => tracker?.dispose()
  },
}

export default plugin
export type { InferenceClient }
