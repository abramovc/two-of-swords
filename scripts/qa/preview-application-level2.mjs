// Author-only fixture: real view/reveal modal with in-memory actions and stub auth/transport.
// Binds loopback only. Never imports a database client, credentials or real writers.
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
const root = process.cwd();
const dir = await mkdtemp(join(tmpdir(), "10n-816-preview-"));
await writeFile(
  join(dir, "entry.tsx"),
  `import React, {StrictMode,useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {ApplicationLevel2} from ${JSON.stringify(resolve(root, "components/applications/application-level2.tsx"))};
import {level2Fixture,opportunityLevel2Fixture} from ${JSON.stringify(resolve(root, "scripts/qa/application-level2-fixture.ts"))};
import {setScenario, finishPendingSave} from "qa-actions";
window.fetch=async (url)=>{if(!String(url).endsWith("/sensitive-data-reveal")) throw Error("External requests disabled in this fixture"); window.dispatchEvent(new Event("qa-reveal-request")); return new Response(JSON.stringify({ok:false,code:"not_authorized"}),{status:403});};
function Fixture() {const [scenario,set]=useState("editable"); const [revealRequests,setRevealRequests]=useState(0); useEffect(()=>{const count=()=>setRevealRequests(n=>n+1); window.addEventListener("qa-reveal-request",count); return()=>window.removeEventListener("qa-reveal-request",count)},[]); const data=structuredClone(scenario.startsWith("opportunity")?opportunityLevel2Fixture:level2Fixture);
if(scenario==="opportunity-submitted") {data.statusLabel="Submitted";data.acceptedSubmissionId="synthetic-submitted";}
if(scenario==="restricted") {data.showBankTab=false;data.showPricingTab=false;data.isFiserv=false;}
if(scenario==="readonly") data.canEditApplicationAnswers=false;
if(scenario==="reveal-lifecycle") data.canOfferSensitiveDataReveal=true;
if(scenario==="signed") data.signedInputsLocked=true;
if(scenario==="archived") {data.archivedAt=new Date(); data.completionLink=null;}
if(scenario==="submitted") {data.statusLabel="Submitted";data.acceptedSubmissionId="synthetic-submitted";}
return <><aside>Two of Swords<br/>Synthetic parity fixture</aside><header><label>Scenario <select value={scenario} onChange={e=>{set(e.target.value);setScenario(e.target.value)}}>{["editable","opportunity","opportunity-submitted","submitted","signed","archived","readonly","restricted","pending","validation","failure","conflict","reveal-lifecycle"].map(s=><option key={s}>{s}</option>)}</select></label> — in-memory saves only<button onClick={finishPendingSave}>Finish pending save</button><button onClick={()=>{sessionStorage.removeItem("level2-navigation-probe"); for(const name of ["beforeunload","popstate"]) window.addEventListener(name,(event)=>sessionStorage.setItem("level2-navigation-probe",JSON.stringify({event:name,prevented:event.defaultPrevented,legacyReturnValue:event.returnValue,activated:navigator.userActivation.hasBeenActive})),{once:true});}}>Observe next navigation</button><output>{sessionStorage.getItem("level2-navigation-probe")}</output><output>Stub reveal requests: {revealRequests}</output></header><main><ApplicationLevel2 key={scenario} application={data}/></main></>}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture/></StrictMode>);`,
);
await writeFile(
  join(dir, "actions.ts"),
  `import {level2Fixture,opportunityLevel2Fixture} from ${JSON.stringify(resolve(root, "scripts/qa/application-level2-fixture.ts"))};
let scenario="editable"; let stored=structuredClone(level2Fixture);
let releasePending=()=>{}; export function finishPendingSave(){releasePending();}
export function setScenario(value:string){scenario=value; stored=structuredClone(value.startsWith("opportunity")?opportunityLevel2Fixture:level2Fixture)}
export async function saveApplicationLevel2Section(input:any){
 if(scenario==="pending") await new Promise<void>(resolve=>{releasePending=resolve});
 if(scenario==="failure") throw new Error("Synthetic response failure");
 if(scenario==="conflict") return {error:"Equipment or signing authority changed while you were editing. Reload and try again.",fieldErrors:{}};
 if(scenario==="validation") return {error:null,fieldErrors:{business_tax_id:"Enter a valid nine-digit Tax ID."}};
 if(input.subject==="Equipment") stored.fiservSetup={...stored.fiservSetup,equipment:input.equipment};
 else if(input.subject==="Pricing") stored.pricingSnapshot={...stored.pricingSnapshot,pricingData:input.pricing.pricingData};
 else {const section=input.subject.toLowerCase();stored.rows[section]=stored.rows[section].map(row=>({...row,value:input.rows.find(next=>next.fieldKey===row.fieldKey)?.value??row.value}));}
 return {error:null,fieldErrors:{},data:structuredClone(stored)};
}`,
);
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
          { filter: /application-level2-actions$|^qa-actions$/ },
          () => ({ path: join(dir, "actions.ts") }),
        );
        b.onResolve({ filter: /^@clerk\/nextjs$/ }, () => ({
          path: "clerk",
          namespace: "stub",
        }));
        b.onResolve({ filter: /^next\/navigation$/ }, () => ({
          path: "navigation",
          namespace: "stub",
        }));
        b.onResolve({ filter: /^next\/font\/google$/ }, () => ({
          path: "font",
          namespace: "stub",
        }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents:
            args.path === "font"
              ? 'export const Inter=()=>({className:"qa-inter"});'
              : args.path === "navigation"
                ? "export const usePathname=()=>location.pathname;"
                : "const session={getToken:async()=>'synthetic-token'}; const user={}; export const useSession=()=>({session,isLoaded:true}); export const useUser=()=>({user,isLoaded:true});",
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
const fontRoot = process.env.QA_FONT_ROOT ?? root;
const fontSource = await readFile(
  resolve(
    fontRoot,
    ".next/static/css/app/(workspace)/applications/[id]/details/page.css",
  ),
  "utf8",
);
const fontFaces = [...fontSource.matchAll(/@font-face\s*\{[^}]*\}/g)]
  .map((match) => match[0])
  .join("\n");
const fonts = [
  ...fontFaces.matchAll(/\/\_next\/static\/media\/([^/)]+\.woff2)/g),
].map((match) => match[1]);
for (const font of fonts)
  await writeFile(
    join(dir, font),
    await readFile(resolve(fontRoot, ".next/static/media", font)),
  );
await writeFile(
  join(dir, "font.css"),
  fontFaces.replaceAll("/_next/static/media/", "/"),
);
const shell = `<style>body{margin:0;font-family:Inter,system-ui,sans-serif}aside{position:fixed;width:248px;height:100vh;border-right:1px solid #e4eaf0;padding:20px;font-size:13px;color:#6b7684}header{margin-left:248px;height:56px;border-bottom:1px solid #e4eaf0;font-size:12px;padding:16px}main{margin-left:248px}@media(max-width:1023px){aside{display:none}header,main{margin-left:0}}</style>`;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>10N-816 isolated browser fixture</title><link rel="stylesheet" href="/tailwind.css"/><link rel="stylesheet" href="/app.css"/><link rel="stylesheet" href="/font.css"/>${shell}</head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
createServer(async (req, res) => {
  if (req.url === "/applications/10n-816-synthetic") {
    res.setHeader("content-type", "text/html");
    res.end(
      '<h1>Synthetic Overview</h1><a href="/details">Review details</a><pre id="probe"></pre><script>document.getElementById("probe").textContent=sessionStorage.getItem("level2-navigation-probe")</script>',
    );
    return;
  }
  const file = [
    "/app.js",
    "/app.css",
    "/tailwind.css",
    "/font.css",
    ...fonts.map((font) => "/" + font),
  ].includes(req.url)
    ? req.url.slice(1)
    : null;
  res.setHeader(
    "content-type",
    file?.endsWith(".woff2")
      ? "font/woff2"
      : file?.endsWith(".js")
        ? "text/javascript"
        : file?.endsWith(".css")
          ? "text/css"
          : "text/html",
  );
  res.end(file ? await readFile(join(dir, file)) : html);
}).listen(3816, "127.0.0.1", () =>
  console.log(
    "Isolated fixture http://localhost:3816/details (no database or real actions). Output: " +
      dir,
  ),
);
