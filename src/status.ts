import { randomUUID } from "node:crypto"
import { mkdir, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { TIER_LABEL, TIER_NOTE, type Tier } from "./tier.ts"

/**
 * The server half (the process that owns the verified client and blocks
 * requests) publishes its verdict here; the TUI half only renders it. The TUI
 * never attests on its own: a sidebar that says "verified" while the guard
 * fails closed would be worse than no sidebar. Same contract as Tinfoil's.
 */

export const STATUS_VERSION = 2

export const statusPath = (env: Record<string, string | undefined> = process.env) =>
  join(env["XDG_STATE_HOME"] || join(homedir(), ".local", "state"), "opencode", "nearai-status.json")

export type NearState =
  /** Guard installed, no request has needed verification yet. */
  | "idle"
  /** The last attestation and/or response signature check passed. */
  | "verified"
  /** The last check failed: requests are blocked until one succeeds. */
  | "failed"

export type NearStatus = {
  v: number
  state: NearState
  /**
   * Whether the guarded fetch is actually installed. A verified deployment says
   * nothing if opencode is not routing the provider through us; the sidebar must
   * not claim protection unless both hold.
   */
  guarded: boolean
  reason?: string
  model?: string
  /** Privacy tier of the last attested model (a property of its deployment). */
  tier?: Tier
  /** True only for the `tee` tier: the request is encrypted to the attested model. */
  e2ee: boolean
  signatureKind?: string
  /** Pre-rendered report, so the TUI never needs the SDK to display detail. */
  report: string[]
  at: number
  pid: number
}

/** The fields we read from the SDK's attestation result; everything is optional on purpose. */
type Evidence = {
  signer?: { signingAlgo?: string; signingAddress?: string }
  tcbStatus?: string
  gpuEvidence?: string
  deploymentProvenance?: string
  deployment?: { runtimeMeasurements?: { composeHash?: string; osImageHash?: string } }
  tlsBinding?: { kind?: string }
}
type Attested = { gateway?: Evidence; models?: readonly Evidence[]; verifiedAt?: number }

export const shortHash = (value?: string) => (value ? value.replace(/^sha256:/, "").slice(0, 12) : "unknown")
const shortKey = (value?: string) => (value && value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : (value ?? "unknown"))
const time = (value?: number) => (value ? new Date(value).toISOString() : "unknown")

type Snapshot = {
  state: NearState
  reason?: string
  model?: string
  tier?: Tier
  /** Human-readable allowed tiers, e.g. "Private TEE". */
  policy?: string
  attested?: Attested
  lastResponse?: { id: string; signatureKind?: string; at: number }
  ohttp: boolean
  mode: string
}

const evidenceLines = (label: string, e: Evidence): string[] => [
  `${label}`,
  `  Signer: ${e.signer?.signingAlgo ?? "unknown"} ${shortKey(e.signer?.signingAddress)}`,
  `  CPU TCB status: ${e.tcbStatus ?? "unknown"}`,
  ...(e.tlsBinding ? [`  TLS binding: ${e.tlsBinding.kind ?? "unknown"}`] : []),
  ...(e.gpuEvidence ? [`  GPU evidence: ${e.gpuEvidence}`] : []),
  `  Compose hash: ${shortHash(e.deployment?.runtimeMeasurements?.composeHash)}`,
  `  Image provenance: ${e.deploymentProvenance ?? "unknown"}`,
]

export const HELP_URL = "https://github.com/nearai/inference-sdk/blob/main/js/docs/verification-guide.md"

/** One-line verdict: the sidebar headline and the failure text. */
export function summary(s: Snapshot): string {
  if (s.state === "failed") {
    return `NEAR AI unverified [!] ${s.reason ?? "verification failed"} Requests are blocked. See ${HELP_URL}`
  }
  if (s.state === "idle") return "NEAR AI: waiting for the first request"
  const model = s.model ?? "unknown model"
  if (s.tier === "3p-tee") return `NEAR AI gateway verified [~] ${model} (${TIER_LABEL["3p-tee"]}, not E2EE)`
  if (s.tier === "incognito") return `NEAR AI gateway verified [!] ${model} (${TIER_LABEL.incognito}, NOT confidential at the model)`
  return `NEAR AI verified [✓] ${model}`
}

/** The full document, as `/nearai` renders it. */
export function renderReport(s: Snapshot): string[] {
  if (s.state !== "verified") {
    return [
      summary(s),
      "",
      s.state === "idle"
        ? "Attestation runs per model on the first request, and again when the cache expires."
        : `Reason: ${s.reason ?? "no verification"}`,
      `A later request verifies again. See ${HELP_URL}`,
    ]
  }
  const a = s.attested ?? {}
  return [
    summary(s),
    "",
    "What this means",
    ...(s.tier && s.tier !== "tee"
      ? [`  ${TIER_NOTE[s.tier]}`, "  The gateway's response signature is still verified before opencode sees it."]
      : [
          "  Message contents and tool fields are encrypted on this machine to the",
          "  attested model deployment, and each response's signature is checked",
          "  before opencode sees it. Headers, the model name and request",
          "  parameters are not encrypted.",
        ]),
    ...(s.ohttp
      ? ["  OHTTP is on: the gateway sees the request without your network identity."]
      : ["  OHTTP is off: the gateway sees your network address."]),
    "",
    "Policy",
    `  Privacy tier of this model: ${s.tier ? TIER_LABEL[s.tier] : "unknown"}`,
    `  Allowed tiers: ${s.policy ?? "Private TEE"}`,
    `  E2EE to the model: ${s.tier === "tee" ? "yes" : "no (not available for this tier)"}`,
    `  OHTTP: ${s.ohttp ? "on" : "off"}`,
    `  Response verification: ${s.mode}`,
    "",
    ...(a.gateway ? [...evidenceLines("Gateway attestation", a.gateway), ""] : []),
    ...(a.models?.length
      ? a.models.flatMap((m, i) => [...evidenceLines(`Model attestation ${i + 1}/${a.models!.length}`, m), ""])
      : ["Model attestation", "  none reported", ""]),
    "Last response",
    ...(s.lastResponse
      ? [
          `  Completion: ${s.lastResponse.id}`,
          `  Signature: ${s.lastResponse.signatureKind ?? "unknown"} (verified)`,
          `  At: ${time(s.lastResponse.at)}`,
        ]
      : ["  none yet"]),
    "",
    `Deployment verified at: ${time(a.verifiedAt)}`,
    "Approved measurements: not enforced (no deployment policy configured).",
  ]
}

/** Write via temp file + rename, so a reader never sees a half-written document. */
export async function writeAtomic(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 })
  await rename(temporary, path)
}

const REPUBLISH_MS = 30_000

export class StatusTracker {
  #state: NearState = "idle"
  #guarded = false
  #reason: string | undefined
  #model: string | undefined
  #tier: Tier | undefined
  #attested: Attested | undefined
  #last: { id: string; signatureKind?: string; at: number } | undefined
  #heartbeat: ReturnType<typeof setInterval> | undefined
  #writing: Promise<void> = Promise.resolve()
  readonly #path: string
  readonly #ohttp: boolean
  readonly #mode: string
  readonly #policy: string
  readonly #debug: (text: string) => void

  constructor(options: { ohttp: boolean; mode: string; policy?: string; path?: string; debug?: (text: string) => void }) {
    this.#ohttp = options.ohttp
    this.#mode = options.mode
    this.#policy = options.policy ?? "Private TEE"
    this.#path = options.path ?? statusPath()
    this.#debug = options.debug ?? (() => {})
  }

  snapshot(): NearStatus {
    const base: Snapshot = {
      state: this.#state,
      reason: this.#reason,
      model: this.#model,
      tier: this.#tier,
      policy: this.#policy,
      attested: this.#attested,
      lastResponse: this.#last,
      ohttp: this.#ohttp,
      mode: this.#mode,
    }
    return {
      v: STATUS_VERSION,
      state: this.#state,
      guarded: this.#guarded,
      ...(this.#reason ? { reason: this.#reason } : {}),
      ...(this.#model ? { model: this.#model } : {}),
      ...(this.#tier ? { tier: this.#tier } : {}),
      e2ee: this.#state === "verified" && this.#tier === "tee",
      ...(this.#last?.signatureKind ? { signatureKind: this.#last.signatureKind } : {}),
      report: renderReport(base),
      at: Date.now(),
      pid: process.pid,
    }
  }

  /** Called once opencode is routing NEAR AI requests through the guard. */
  installGuard() {
    if (this.#guarded) return
    this.#guarded = true
    this.#heartbeat = setInterval(() => void this.publish(), REPUBLISH_MS)
    this.#heartbeat.unref?.()
    void this.publish()
  }

  attested(model: string, result: unknown, tier: Tier) {
    this.#state = "verified"
    this.#reason = undefined
    this.#model = model
    this.#tier = tier
    this.#attested = (result && typeof result === "object" ? result : {}) as Attested
    void this.publish()
  }

  responseVerified(info: { id: string; signatureKind?: string }) {
    this.#state = "verified"
    this.#reason = undefined
    this.#last = { ...info, at: Date.now() }
    void this.publish()
  }

  blocked(reason: string) {
    this.#state = "failed"
    this.#reason = reason
    void this.publish()
  }

  /**
   * Writes are serialized, and each one takes its snapshot when it actually runs. The guard's
   * callbacks start un-awaited publishes; if those wrote concurrently, `rename` order is not call
   * order and a stale snapshot could replace a newer one. Queued this way the last write always
   * carries the latest state, and `await publish()` returns once everything queued before it landed.
   */
  publish(): Promise<void> {
    const write = this.#writing.then(async () => {
      try {
        await writeAtomic(this.#path, JSON.stringify(this.snapshot()))
      } catch (error) {
        // A read-only home directory should cost the panel, not the session.
        this.#debug(`could not publish status: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
    this.#writing = write
    return write
  }

  dispose() {
    clearInterval(this.#heartbeat)
  }
}
