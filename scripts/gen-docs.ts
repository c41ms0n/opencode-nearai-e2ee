import { writeFileSync } from "node:fs"
import { renderModelsDoc } from "../src/modelsdoc.ts"

writeFileSync(new URL("../docs/models.md", import.meta.url), renderModelsDoc())
console.log("wrote docs/models.md")
