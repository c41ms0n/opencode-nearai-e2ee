import { test } from "bun:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { StatusTracker, renderReport, statusPath, STATUS_VERSION, type NearStatus } from "../src/status.ts"

const attested = {
  gateway: {
    signer: { signingAlgo: "ed25519", signingAddress: "0x" + "ab".repeat(20) },
    tcbStatus: "UpToDate",
    tlsBinding: { kind: "attested" },
    deployment: { runtimeMeasurements: { composeHash: "sha256:" + "c".repeat(64) } },
    deploymentProvenance: "not_checked",
  },
  models: [{ signer: { signingAlgo: "ed25519", signingAddress: "k" }, tcbStatus: "UpToDate", gpuEvidence: "verified" }],
  verifiedAt: 1_700_000_000_000,
}

async function tracker() {
  const dir = await mkdtemp(join(tmpdir(), "nearai-status-"))
  const path = join(dir, "nested", "nearai-status.json")
  const t = new StatusTracker({ ohttp: false, mode: "strict", path })
  const read = async () => JSON.parse(await readFile(path, "utf8")) as NearStatus
  return { t, read }
}

test("statusPath honours XDG_STATE_HOME", () => {
  assert.equal(statusPath({ XDG_STATE_HOME: "/x" }), "/x/opencode/nearai-status.json")
})

test("idle -> verified -> failed -> verified, always published atomically", async () => {
  const { t, read } = await tracker()
  t.installGuard()
  await t.publish()
  let s = await read()
  assert.equal(s.v, STATUS_VERSION)
  assert.equal(s.state, "idle")
  assert.equal(s.guarded, true)
  assert.equal(s.pid, process.pid)

  t.attested("m1", attested, "tee")
  t.responseVerified({ id: "chatcmpl-1", signatureKind: "provider_tee" })
  await t.publish()
  s = await read()
  assert.equal(s.state, "verified")
  assert.equal(s.model, "m1")
  assert.equal(s.signatureKind, "provider_tee")
  assert.match(s.report.join("\n"), /UpToDate/)
  assert.match(s.report.join("\n"), /chatcmpl-1/)

  t.blocked("Attestation failed for m1: measurement mismatch")
  await t.publish()
  s = await read()
  assert.equal(s.state, "failed")
  assert.match(s.reason!, /measurement mismatch/)
  assert.match(s.report[0]!, /unverified/)

  t.attested("m2", attested, "tee")
  await t.publish()
  s = await read()
  assert.equal(s.state, "verified")
  assert.equal(s.reason, undefined)
  t.dispose()
})

test("a tracker without the guard installed reports guarded=false", async () => {
  const { t, read } = await tracker()
  await t.publish()
  assert.equal((await read()).guarded, false)
})

test("report is honest about what E2EE does not cover and tolerates missing fields", () => {
  const text = renderReport({ state: "verified", model: "m", attested: {}, ohttp: false, mode: "strict" }).join("\n")
  assert.match(text, /Headers, the model name and request/)
  assert.match(text, /OHTTP is off/)
  assert.match(text, /none reported/)
})

test("a gateway-only tier is reported plainly and never as encrypted", async () => {
  const { t, read } = await tracker()
  t.installGuard()
  t.attested("openai/gpt-5.5", { gateway: attested.gateway, models: [], verifiedAt: 1 }, "incognito")
  await t.publish()
  const s = await read()
  assert.equal(s.tier, "incognito")
  assert.equal(s.e2ee, false)
  assert.match(s.report[0]!, /NOT confidential at the model/)
  const text = s.report.join("\n")
  assert.match(text, /plaintext/)
  assert.match(text, /E2EE to the model: no/)
  t.dispose()
})

test("a tee tier reports E2EE yes", async () => {
  const { t, read } = await tracker()
  t.attested("z-ai/glm-5.3-flash", attested, "tee")
  await t.publish()
  const s = await read()
  assert.equal(s.e2ee, true)
  assert.match(s.report.join("\n"), /E2EE to the model: yes/)
})

test("publishes are serialized: the file always ends in the latest state, never a stale snapshot", async () => {
  const { t, read } = await tracker()
  t.installGuard()
  for (let i = 0; i < 60; i++) {
    // Each call starts its own un-awaited publish, as the guard's callbacks do.
    t.attested(`first-${i}`, attested, "tee")
    t.blocked(`failure ${i}`)
    t.attested(`last-${i}`, attested, "incognito")
    await t.publish()
    const s = await read()
    assert.equal(s.model, `last-${i}`)
    assert.equal(s.state, "verified")
    assert.equal(s.tier, "incognito")
  }
  t.dispose()
})
