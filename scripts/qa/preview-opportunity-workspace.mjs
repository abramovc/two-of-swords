// Loopback-only author fixture; real components, synthetic in-memory persistence.
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
const output = await mkdtemp(join(tmpdir(), "10n-810-preview-"));
await build({
  entryPoints: [resolve("scripts/qa/preview-opportunity-workspace.tsx")],
  outfile: join(output, "app.js"),
  bundle: true,
  platform: "browser",
  jsx: "automatic",
  loader: { ".module.css": "local-css" },
  define: {
    "process.env.NODE_ENV": '"development"',
    __REGISTRATION_RECOVERY_REPORTS__: process.env.OPPORTUNITY_RECOVERY_REPORT_OUTPUT
      ? await readFile(process.env.OPPORTUNITY_RECOVERY_REPORT_OUTPUT, "utf8") : "null",
  },
  plugins: [
    {
      name: "next-test-adapters",
      setup(b) {
        b.onResolve({ filter: /^next\/(navigation|link)$/ }, (args) => ({
          path: args.path,
          namespace: "stub",
        }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents: args.path.endsWith("link")
            ? 'import React from "react"; export default function Link(props){return React.createElement("a",props)}'
            : "export const useRouter=()=>({refresh(){}});",
          loader: "js",
          resolveDir: resolve("node_modules"),
        }));
      },
    },
  ],
});
execFileSync(
  resolve("node_modules/.bin/tailwindcss"),
  ["-i", resolve("app/globals.css"), "-o", join(output, "tailwind.css")],
  { stdio: "pipe" },
);
const routeCss =
  (await readFile(
    ".next/static/css/app/(workspace)/opportunities/[id]/page.css",
    "utf8",
  ).catch(() => "")) + (await readFile(".next/static/css/app/layout.css", "utf8"));
const faces = [...routeCss.matchAll(/@font-face\s*\{[^}]*\}/g)]
  .map((m) => m[0])
  .join("\n");
await writeFile(
  join(output, "index.html"),
  `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/app.css"><style>${faces}:root{--font-fraunces:Fraunces}body{font-family:Inter,Arial,sans-serif;margin:0}.qa-sidebar{position:fixed;inset:0 auto 0 0;width:248px;border-right:1px solid #e5eaf0;padding:24px}.qa-header{height:56px;margin-left:248px;padding:16px;border-bottom:1px solid #eee;font-size:12px}.qa-main{margin-left:248px}@media(max-width:767px){.qa-sidebar{display:none}.qa-header,.qa-main{margin-left:0}}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>`,
);
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    let name = pathname.split("/").pop();
    const asset = ["app.js", "app.css", "tailwind.css"].includes(name);
    const font =
      pathname.startsWith("/_next/static/media/") &&
      /^[\w.-]+\.woff2$/.test(name);
    res.setHeader(
      "Content-Type",
      font
        ? "font/woff2"
        : asset
          ? name.endsWith(".css")
            ? "text/css"
            : "text/javascript"
          : "text/html",
    );
    res.setHeader("Cache-Control", "no-store");
    res.end(
      await readFile(
        font
          ? join(".next/static/media", name)
          : join(output, asset ? name : "index.html"),
      ),
    );
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(
  Number(process.env.OPPORTUNITY_PREVIEW_PORT) || 0,
  "127.0.0.1",
  () =>
    console.log(
      `http://127.0.0.1:${server.address().port}/opportunities/11111111-1111-4111-8111-111111111111 — synthetic only`,
    ),
);
