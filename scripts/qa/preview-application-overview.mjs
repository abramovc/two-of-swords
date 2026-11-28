// Loopback-only rendered parity fixture. All actions/auth are substitutes; no DB/provider access.
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
const root = process.cwd();
const dir = await mkdtemp(join(tmpdir(), "10n-815-preview-"));
await writeFile(
  join(dir, "entry.tsx"),
  `import React,{StrictMode,useState,useEffect} from "react"; import {createRoot} from "react-dom/client";
import {ApplicationOverview} from ${JSON.stringify(resolve(root, "components/applications/application-overview.tsx"))};
import {overviewFixture} from ${JSON.stringify(resolve(root, "scripts/qa/application-overview-fixture.ts"))};
import {setScenario,getNotes} from "qa-actions";
function Fixture(){const [scenario,set]=useState(new URLSearchParams(location.search).get("scenario")||"unsigned"); const [revision,refresh]=useState(0);useEffect(()=>{const f=()=>refresh(n=>n+1);window.addEventListener("qa-refresh",f);return()=>window.removeEventListener("qa-refresh",f)},[]);
const data=overviewFixture(scenario); data.overview.activity=[...getNotes(),...data.overview.activity];
return <><aside>Two of Swords<br/>Synthetic parity fixture</aside><header><label>Scenario <select value={scenario} onChange={e=>{set(e.target.value);setScenario(e.target.value)}}>{["unsigned","added","awaiting","finalizing","available","failed","submitted-unsigned","archived","denied","note-error","promotable","linked-merchant","reveal"].map(s=><option key={s}>{s}</option>)}</select></label> · In-memory actions only</header><div className="workspace"><ApplicationOverview key={scenario} application={data}/></div></>}; createRoot(document.getElementById("root")).render(<StrictMode><Fixture/></StrictMode>);`,
);
const actions = `let scenario="unsigned",notes=[]; export function setScenario(s){scenario=s;notes=[]} export function getNotes(){return notes}
export async function createApplicationNoteAction({body}){if(scenario==="note-error")return {error:"Synthetic save failure"};const note={id:"saved",label:"Note added",actor:"Actual QA actor",occurredAt:new Date().toISOString(),timeLabel:"Just now",body};notes=[note,...notes];return {error:null,note}}
export async function addApplicationSignatureAction(){return {error:"Fixture action: no persisted signature acquisition"}}
export async function updateApplicationStatusAction(){return {error:"Fixture action: no status write"}}
export async function archiveApplicationAction(){return {error:"Fixture action: no archive write"}}
export async function promoteApplicationToMerchantAction(){return {errorCode:"fixture",error:"Fixture action: no promotion write",fieldErrors:{}}}
export async function ensureFullStandardCompletionLinkAction(){return {url:"https://example.test/c/10n-815"}}
export const saveFullStandardPacketSetup=async()=>({error:"fixture"}); export const updateApplicationFiservPricing=async()=>({error:"fixture"}); export const updateApplicationOwnerIdentityField=async()=>({error:"fixture"}); export const updateStandardPreApplicationDraftSection=async()=>({error:"fixture"}); export const saveApplicationOperationalDetailsAction=async()=>({error:"fixture"}); export const reassignApplicationAssigneeAction=async()=>({ok:true}); export const updateApplicationWaitingOnAction=async()=>({ok:true});`;
await writeFile(join(dir, "actions.js"), actions);
await build({
  entryPoints: [join(dir, "entry.tsx")],
  outfile: join(dir, "app.js"),
  bundle: true,
  jsx: "automatic",
  platform: "browser",
  tsconfig: resolve(root, "tsconfig.json"),
  nodePaths: [resolve(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [
    {
      name: "qa-substitutes",
      setup(b) {
        b.onResolve(
          {
            filter:
              /modules\/applications\/actions$|responsibility-actions$|operational-details-actions$|^qa-actions$/,
          },
          () => ({ path: join(dir, "actions.js") }),
        );
        b.onResolve(
          {
            filter:
              /^next\/navigation$|^next\/link$|^next\/font\/google$|^@clerk\/nextjs$|assistant-page-context-provider$|workflow\/client-analytics$|ui\/app-toast$/,
          },
          (args) => ({ path: args.path, namespace: "stub" }),
        );
        b.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
          resolveDir: root,
          contents: path.includes("font")
            ? 'export const Inter=()=>({className:"qa-inter"});'
            : path.includes("navigation")
              ? 'export const useRouter=()=>({refresh:()=>window.dispatchEvent(new Event("qa-refresh")),push:url=>location.assign(url)});export const usePathname=()=>location.pathname;'
              : path.includes("next/link")
                ? 'import React from "react";export default function Link(p){return React.createElement("a",p)}'
                : path.includes("clerk")
                  ? "export const useSession=()=>({session:null,isLoaded:true});export const useUser=()=>({user:null,isLoaded:true});"
                  : path.includes("assistant")
                    ? "export const useAssistantPageContextRegistration=()=>{};"
                    : path.includes("app-toast")
                      ? "export const useAppToast=()=>({showToast:()=>{}});"
                      : "export const captureWorkflowEvent=()=>{};",
        }));
      },
    },
  ],
});
execFileSync(
  resolve(root, "node_modules/.bin/tailwindcss"),
  ["-i", resolve(root, "app/globals.css"), "-o", join(dir, "tailwind.css")],
  { stdio: "pipe" },
);
// Use the app's compiled Inter/Fraunces fonts instead of network fonts.
const css = (
  await Promise.all(
    [
      ".next/static/css/app/layout.css",
      ".next/static/css/app/(workspace)/applications/[id]/page.css",
    ].map((path) => readFile(resolve(root, path), "utf8")),
  )
).join("\n");
const faces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)]
  .map((m) => m[0])
  .join("\n");
const fonts = [
  ...faces.matchAll(/\/\_next\/static\/media\/([^/)]+\.woff2)/g),
].map((m) => m[1]);
for (const font of fonts)
  await writeFile(
    join(dir, font),
    await readFile(resolve(root, ".next/static/media", font)),
  );
await writeFile(
  join(dir, "font.css"),
  faces.replaceAll("/_next/static/media/", "/"),
);
const inter =
  faces.match(/font-family:\s*['"]?([^;'"\n]*Inter[^;'"\n]*)/i)?.[1] ?? "Inter";
const fraunces =
  faces.match(/font-family:\s*['"]?([^;'"\n]*Fraunces[^;'"\n]*)/i)?.[1] ??
  "Georgia";
const shell = `<style>:root{--font-fraunces:'${fraunces}'}body{margin:0;font-family:'${inter}',system-ui,sans-serif}aside{position:fixed;width:248px;height:100vh;border-right:1px solid #e4eaf0;padding:20px;font-size:13px;color:#6b7684}header{margin-left:248px;height:56px;border-bottom:1px solid #e4eaf0;font-size:12px;padding:16px}.workspace{margin-left:248px}.workspace header{margin:0;height:auto;border:0;padding:0}@media(max-width:1023px){aside{display:none}header,.workspace{margin-left:0}}</style>`;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>10N-815 isolated parity fixture</title><link rel="stylesheet" href="/tailwind.css"/><link rel="stylesheet" href="/font.css"/>${shell}</head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = [
    "/app.js",
    "/tailwind.css",
    "/font.css",
    ...fonts.map((f) => "/" + f),
  ].includes(pathname)
    ? pathname.slice(1)
    : null;
  res.setHeader(
    "Content-Type",
    file?.endsWith(".woff2")
      ? "font/woff2"
      : file?.endsWith(".js")
        ? "text/javascript"
        : file?.endsWith(".css")
          ? "text/css"
          : "text/html",
  );
  res.end(file ? await readFile(join(dir, file)) : html);
}).listen(3815, "127.0.0.1", () =>
  console.log(
    "Isolated fixture http://localhost:3815 (in-memory actions only)",
  ),
);
