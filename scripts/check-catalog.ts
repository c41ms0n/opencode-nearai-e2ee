import { appendFileSync, writeFileSync } from "node:fs"
import { CATALOG } from "../src/catalog.ts"
import { diffCatalog, hasDrift, parseModels, renderReport } from "./catalog-diff.ts"

// Exit codes: 0 no drift, 1 drift (report in catalog-drift.md), 2 the check itself failed.
// An unexpected crash must not look like drift (a bare Bun/Node crash also exits 1), so it exits 2.
process.on("uncaughtException", (error) => {
  console.error(`catalog check crashed: ${error instanceof Error ? error.stack : String(error)}`)
  process.exit(2)
})

const url = process.env["NEARAI_MODELS_URL"] ?? "https://cloud-api.near.ai/v1/models"

let live
try {
  const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  live = parseModels(await response.json())
} catch (error) {
  console.error(`catalog check failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

const drift = diffCatalog(CATALOG, live)
if (!hasDrift(drift)) {
  console.log(`No drift: ${live.length} live models match the catalog.`)
  process.exit(0)
}

const report = renderReport(drift, new Date().toISOString())
writeFileSync("catalog-drift.md", report)
if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], report)
console.log(report)
process.exit(1)
