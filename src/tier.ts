import { catalogEntry } from "./catalog.ts"

/**
 * NEAR AI privacy tiers (https://docs.near.ai/cloud/models). This is a property of
 * the *deployment* serving a model, not of the model: the same open-weight model
 * can be offered in more than one tier (e.g. Kimi K3.1 Pro on NEAR's TEEs, Kimi K3
 * on a third party), which is what issue #71548 section 4 asks to keep apart.
 *
 *  tee        Runs in NEAR AI's own TEE. Model attestation exists, so the SDK can
 *             bind E2EE to the attested model.
 *  3p-tee     Runs in a third party's TEE. The SDK verifies the NEAR AI Gateway only;
 *             the model deployment is the provider's to prove. No client E2EE.
 *  incognito  Runs at the provider, outside a TEE. The Gateway hides your account.
 *             The provider sees the plaintext.
 */
export type Tier = "tee" | "3p-tee" | "incognito"

export const TIERS: readonly Tier[] = ["tee", "3p-tee", "incognito"]

export const TIER_LABEL: Record<Tier, string> = {
  tee: "Private TEE",
  "3p-tee": "Private 3P TEE",
  incognito: "Incognito",
}

/** What a tier does and does not give you, in one sentence. Shown in errors and reports. */
export const TIER_NOTE: Record<Tier, string> = {
  tee: "End-to-end encrypted to the attested model deployment on NEAR AI's TEEs.",
  "3p-tee":
    "Only the NEAR AI Gateway is attested. The request is not end-to-end encrypted to the model, and the " +
    "third-party provider's enclave is not verified by this plugin.",
  incognito:
    "Only the NEAR AI Gateway is attested. The model runs outside a TEE at the upstream provider, which " +
    "receives your prompts, code and tool output in plaintext.",
}

export const DEFAULT_POLICY: ReadonlySet<Tier> = new Set<Tier>(["tee"])

/**
 * `NEARAI_ALLOW_TIERS=tee,3p-tee,incognito`. Default: `tee` only. Unknown words are
 * ignored and can only narrow the result, never widen it. An empty or fully
 * unknown value falls back to the default rather than to "allow everything".
 */
export function parsePolicy(value: string | undefined): ReadonlySet<Tier> {
  const wanted = (value ?? "")
    .split(/[\s,]+/)
    .map((word) => word.trim().toLowerCase())
    .filter((word): word is Tier => (TIERS as readonly string[]).includes(word))
  return wanted.length ? new Set(wanted) : DEFAULT_POLICY
}

/**
 * Tier of a model the SDK reports as having no NEAR model attestation. The SDK
 * cannot say whether such a model is a third-party TEE or an Incognito one, so the
 * catalog snapshot decides the label. Anything unknown, and anything the catalog
 * claims is a NEAR TEE model but that came back without attestation, gets the
 * weakest label: the plugin never guesses upward.
 */
export function gatewayOnlyTier(model: string): Tier {
  const listed = catalogEntry(model)?.tier
  return listed === "3p-tee" ? "3p-tee" : "incognito"
}

export const describePolicy = (policy: ReadonlySet<Tier>) =>
  TIERS.filter((tier) => policy.has(tier))
    .map((tier) => TIER_LABEL[tier])
    .join(", ")
