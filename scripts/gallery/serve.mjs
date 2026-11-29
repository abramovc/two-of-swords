// Isolated loopback presentation host. Never imports an environment file or a live service.
import { build } from "esbuild";
import ts from "typescript";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
const root = process.cwd(),
  dir = await mkdtemp(join(tmpdir(), "two-of-swords-gallery-"));
const port = 3847;
const framework = {
  "next/link": `import React from 'react'; export default function Link({prefetch,replace,scroll,...props}){return React.createElement('a',props)}`,
  "next/navigation": `export const unstable_rethrow=()=>{};export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);export const useRouter=()=>({push:u=>location.assign(u),replace:u=>location.replace(u),refresh:()=>location.reload(),back:()=>history.back(),prefetch:async()=>{}});`,
  "next/font/google": `export const Inter=()=>({className:'gallery-inter'});export const Fraunces=()=>({className:'gallery-fraunces'});`,
  "@clerk/nextjs": `const user={id:'demo-user',firstName:'Morgan',lastName:'Ellis',fullName:'Morgan Ellis',imageUrl:null,hasImage:false,primaryEmailAddress:{emailAddress:'morgan@example.test'},emailAddresses:[]};if(location.pathname==='/residuals/statement')Object.assign(user,{id:'demo-partner',firstName:'Rowan',lastName:'Blake',fullName:'Rowan Blake',primaryEmailAddress:{emailAddress:'rowan@northstar.example'}});export const useUser=()=>({user,isLoaded:true,isSignedIn:true});export const useAuth=()=>({userId:'demo-user',sessionId:'demo-session',isLoaded:true});export const useSession=()=>({session:null,isLoaded:true});export const useClerk=()=>({openUserProfile:()=>{},signOut:()=>{}});`,
};
const substitutions = [];
await build({
  entryPoints: [resolve(root, "scripts/gallery/demo.tsx")],
  outfile: join(dir, "app.js"),
  bundle: true,
  platform: "browser",
  jsx: "automatic",
  tsconfig: resolve(root, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [
    {
      name: "isolated-gallery",
      setup(b) {
        b.onResolve(
          { filter: /^(next\/(link|navigation|font\/google)|@clerk\/nextjs)$/ },
          ({ path }) => ({ path, namespace: "gallery-framework" }),
        );
        b.onLoad(
          { filter: /.*/, namespace: "gallery-framework" },
          ({ path }) => ({
            contents: framework[path],
            loader: "jsx",
            resolveDir: root,
          }),
        );
        b.onResolve({ filter: /client-analytics$/ }, ({ path }) => ({
          path,
          namespace: "gallery-analytics",
        }));
        b.onLoad({ filter: /.*/, namespace: "gallery-analytics" }, () => ({
          contents:
            "export const captureWorkflowEvent=()=>{};export const captureAssistantEvent=()=>{};export const getAssistantAnalyticsRouteContext=()=>({});export const getActionKindFromHref=()=>null;export const getLatencyBucket=()=>null;export const getMessageLengthBucket=()=>null;export const getSafeActionHref=()=>null;export const getPublicFormRouteTemplate=()=>null;export const getSizeBucket=()=>null;",
        }));
        b.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => {
          if (path.includes("/node_modules/")) return;
          const source = await readFile(path, "utf8");
          if (!/^\s*["']use server["'];/m.test(source)) return;
          // The framework would execute these on a server. In this isolated display bundle,
          // preserve exports but refuse mutations. No original server dependency is bundled.
          const ast = ts.createSourceFile(
            path,
            source,
            ts.ScriptTarget.Latest,
            true,
          );
          const names = ast.statements
            .filter((n) =>
              n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
            )
            .flatMap((n) =>
              n.name
                ? [n.name.text]
                : ts.isVariableStatement(n)
                  ? n.declarationList.declarations.map((d) =>
                      d.name.getText(ast),
                    )
                  : [],
            );
          if (!names.length)
            throw new Error("Unrecognized server module: " + path);
          substitutions.push(path.slice(root.length + 1));
          return {
            contents:
              `import { service } from ${JSON.stringify(resolve(root, "scripts/gallery/services.ts"))};\n` +
              names
                .map(
                  (n) =>
                    `export const ${n}=(...args)=>service(${JSON.stringify(n)},args);`,
                )
                .join("\n"),
            loader: "ts",
          };
        });
        b.onResolve(
          {
            filter:
              /^(server-only|node:|@neondatabase\/|@clerk\/backend|@sentry\/|posthog-js|openai|resend)/,
          },
          ({ path }) => {
            throw new Error("Unsubstituted service dependency: " + path);
          },
        );
      },
    },
  ],
});
execFileSync(
  resolve(root, "node_modules/.bin/tailwindcss"),
  [
    "-i",
    resolve(root, "app/globals.css"),
    "-o",
    join(dir, "tailwind.css"),
    "--minify",
  ],
  { stdio: "pipe" },
);
// Use font bytes produced by the repository's own credential-free Next build.
const cssFiles = await readdir(join(root, ".next/static/css"));
const compiled = (
  await Promise.all(
    cssFiles
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFile(join(root, ".next/static/css", f), "utf8")),
  )
).join("\n");
const faces = [...compiled.matchAll(/@font-face\s*\{[^}]*\}/g)]
  .map((m) => m[0])
  .join("\n");
const families = [...faces.matchAll(/font-family:([^;}]+)/g)].map((m) => m[1]);
const fraunces = families.find(
  (s) => /Fraunces/i.test(s) && !/Fallback/.test(s),
);
const inter = families.find((s) => /Inter/i.test(s) && !/Fallback/.test(s));
if (!fraunces || !inter)
  throw new Error(
    "Run npm run build first to prepare actual application fonts.",
  );
const fontCss =
  faces
    .replaceAll("../media/", "/fonts/")
    .replaceAll("/_next/static/media/", "/fonts/") +
  `\n:root{--font-fraunces:${fraunces}}.gallery-inter{font-family:${inter}}.gallery-fraunces{font-family:${fraunces}}`;
await writeFile(join(dir, "font.css"), fontCss);
await writeFile(
  join(dir, "substitutions.json"),
  JSON.stringify(substitutions, null, 2),
);
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Two of Swords · synthetic gallery</title><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/font.css"><link rel="stylesheet" href="/app.css"></head><body class="font-sans antialiased"><div id="root"></div><script src="/app.js"></script></body></html>';
const assets = new Map(
  ["/app.js", "/app.css", "/tailwind.css", "/font.css"].map((p) => [
    p,
    join(dir, p.slice(1)),
  ]),
);
for (const name of await readdir(join(root, ".next/static/media")))
  if (name.endsWith(".woff2"))
    assets.set("/fonts/" + name, join(root, ".next/static/media", name));
const escape = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
// This gallery uses only headings, paragraphs, one link and standalone images.
// Render that deliberately small Markdown subset without external dependencies.
const galleryHtml = async () =>
  '<meta charset="utf-8"><title>Two of Swords screenshot gallery</title><style>body{font:16px/1.6 system-ui;max-width:1100px;margin:40px auto;padding:0 24px;color:#172033}img{display:block;width:100%;height:auto;border:1px solid #ddd}h2{margin-top:48px}a{color:#28776f}</style>' +
  (await readFile(join(root, "docs/screenshot-gallery.md"), "utf8"))
    .split(/\n\n+/)
    .map((block) => {
      const heading = block.match(/^(#{1,2}) (.*)$/);
      if (heading)
        return `<h${heading[1].length}>${escape(heading[2])}</h${heading[1].length}>`;
      const picture = block.match(
        /^!\[([^\]]*)\]\((screenshots\/[a-z-]+\.jpg)\)$/,
      );
      if (picture)
        return `<a href="/${picture[2]}"><img alt="${escape(picture[1])}" src="/${picture[2]}"></a>`;
      const link = block
        .trim()
        .match(/^\[([^\]]+)\]\((screenshot-capture\.md)\)$/);
      if (link) return `<p><a href="/${link[2]}">${escape(link[1])}</a></p>`;
      return `<p>${escape(block)}</p>`;
    })
    .join("");
for (const name of await readdir(join(root, "docs/screenshots")))
  if (/^[a-z-]+\.jpg$/.test(name))
    assets.set("/screenshots/" + name, join(root, "docs/screenshots", name));
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:" + port);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'",
    );
    if (
      url.pathname === "/api/developer-settings/credentials" &&
      req.method === "POST"
    ) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) {
          res.writeHead(413);
          return res.end();
        }
      }
      const input = JSON.parse(body);
      if (input.action !== "overview") {
        res.writeHead(403);
        return res.end("Read-only demo");
      }
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify({
          organization: "Two of Swords",
          callerId: "demo-caller",
          environment: input.environment,
          canIssue: true,
          approvalRequired: false,
          apiBaseUrl: "https://api.example.test/v1",
          credentials: [
            {
              attemptId: "demo-attempt",
              keyId: "DUMMY_NOT_A_CREDENTIAL",
              createdAt: "2026-11-02T16:00:00Z",
              state: "delivered",
              status: "Active",
              predecessorKeyId: null,
              scopes: ["applications:read"],
              name: "Fictional storefront",
            },
          ],
          hasMore: false,
        }),
      );
    }
    if (req.method !== "GET") {
      res.writeHead(405);
      return res.end("Read-only gallery");
    }
    const asset = assets.get(url.pathname);
    if (asset) {
      res.setHeader(
        "Content-Type",
        asset.endsWith(".jpg")
          ? "image/jpeg"
          : asset.endsWith(".js")
            ? "text/javascript"
            : asset.endsWith(".css")
              ? "text/css"
              : "font/woff2",
      );
      return res.end(await readFile(asset));
    }
    if (url.pathname === "/gallery") {
      res.setHeader("Content-Type", "text/html");
      return res.end(await galleryHtml());
    }
    if (url.pathname === "/screenshot-capture.md") {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.end(await readFile(join(root, "docs/screenshot-capture.md")));
    }
    if (url.pathname.startsWith("/api/")) {
      res.writeHead(404);
      return res.end("No live API");
    }
    res.setHeader("Content-Type", "text/html");
    res.end(html);
  } catch {
    res.writeHead(500);
    res.end("Gallery asset unavailable");
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`Synthetic gallery http://127.0.0.1:${port}; build: ${dir}`),
);
