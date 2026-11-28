import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Render an exact disposable copy of the public site, including the approved assets.
const source = new URL("../../docs/developer/", import.meta.url);
const preview = mkdtempSync(join(tmpdir(), "payline-developer-docs-"));
cpSync(fileURLToPath(source), preview, { recursive: true });
console.log(preview);
