import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = new URL("../../docs/openapi/applications-v1.json", import.meta.url);
const destination = new URL("../../docs/developer/openapi/applications-v1.json", import.meta.url);
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
  throw new Error("Usage: node scripts/qa/sync-developer-openapi.mjs [--check]");
}
const canonical = readFileSync(source);
if (args[0] === "--check") {
  let copy;
  try { copy = readFileSync(destination); } catch { /* Report the repair command below. */ }
  if (!copy?.equals(canonical)) {
    throw new Error("Public OpenAPI is missing or stale. Run npm run docs:developer:sync.");
  }
  console.log("Public OpenAPI matches the endpoint-owned definition byte for byte.");
} else {
  mkdirSync(new URL(".", destination), { recursive: true });
  writeFileSync(destination, canonical);
  console.log(`Copied endpoint-owned OpenAPI to ${fileURLToPath(destination)}.`);
}
