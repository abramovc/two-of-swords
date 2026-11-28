// Actual inspection loader + queue return effect + subscriber. The hook host,
// token and HTTP response are synthetic; this is not browser/authentication QA.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const compile = (source) => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
} }).outputText;
const read = (path) => fs.readFileSync(path, "utf8");
const queueSource = read("app/dashboard/applications/applications-operational-queue.tsx");
const ast = ts.createSourceFile("queue.tsx", queueSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const returnEffects = [];
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" &&
      node.arguments[0]?.getText(ast).includes("subscribeToApplicationQueueReturns")) returnEffects.push(node.getText(ast));
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(returnEffects.length, 1, "exercise the queue's actual return effect");
const subscriber = { exports: {} };
vm.runInNewContext(compile(read("app/dashboard/applications/application-queue-return.ts")), {
  exports: subscriber.exports, require: () => ({}), setTimeout, clearTimeout
});
const browser = Object.assign(new EventTarget(), { location: { origin: "http://fixture.test" },
  setInterval: () => 1, setTimeout });
const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
const id = "11111111-1111-4111-8111-111111111111";
let state = [], index = 0, effects = [], scheduled = false, stopped = false;
let mounted = false, disposeQueue, rendered, fetches = 0, mounts = 0, unmounts = 0, denied = false;
const equal = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const schedule = () => {
  if (!scheduled && !stopped) { scheduled = true; queueMicrotask(() => { scheduled = false; render(); }); }
};
const hooks = {
  useRef(value) { const i = index++; return state[i] ??= { current: value }; },
  useState(value) {
    const i = index++; if (!(i in state)) state[i] = value;
    return [state[i], next => { next = typeof next === "function" ? next(state[i]) : next;
      if (!Object.is(next, state[i])) { state[i] = next; schedule(); } }];
  },
  useCallback(fn, deps) { const i = index++; if (!equal(state[i]?.deps, deps)) state[i] = { fn, deps }; return state[i].fn; },
  useEffect(fn, deps) { const i = index++; if (!equal(state[i]?.deps, deps)) effects.push(() => {
    state[i]?.cleanup?.(); state[i] = { deps, cleanup: fn() };
  }); }
};
const getToken = async () => "synthetic-token";
const jsx = (type, props) => ({ type, props });
const seams = {
  react: hooks, "react/jsx-runtime": { jsx, jsxs: jsx },
  "@clerk/nextjs": { useAuth: () => ({ isLoaded: true, userId: "user_synthetic", sessionId: "sess_synthetic", orgId: "org_synthetic", getToken }) },
  "next/link": { default: "link" },
  "@/app/dashboard/applications/applications-operational-queue": { ApplicationsOperationalQueue: "queue" },
  "@/components/applications/application-overview": { ApplicationOverview: "overview" },
  "@/components/applications/application-level2": { ApplicationLevel2: "details" },
  "@/components/dashboard/dashboard-shell": { DashboardShell: "shell" },
  "@/components/ui/app-toast": { AppToastProvider: "toast" },
  "@/modules/assistant/session-storage": { clearAssistantSessionStorage() {} },
  "@/lib/datetime": { operationalDayKey: () => "2026-10-29" },
  "@/modules/applications-api/inspection-model": { inspectionQueueRow: x => x },
  "./inspection-presentation": { InspectionPresentationProvider: "provider" }
};
const component = {};
vm.runInNewContext(compile(read("components/partner-access/application-inspection.tsx")), {
  exports: component, require: name => { assert(name in seams, name); return seams[name]; },
  AbortController, URL, window: browser, document: page, clearInterval() {},
  fetch: async () => { assert(++fetches < 10, "queue must not cause a self-sustaining refresh loop");
    return { ok: !denied, status: denied ? 403 : 200, json: async () => ({ applications: [], identity: {
      clerkUserId: "user_synthetic", clerkOrganizationId: "org_synthetic", callerId: id, mode: "partner"
    } }) }; }
});
function find(node, type) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) return node.map(n => find(n, type)).find(Boolean);
  return node.type === type ? node : find(node.props?.children, type);
}
function render() {
  index = 0; effects = [];
  rendered = component.ApplicationInspection({ callerId: id, details: false, mode: "partner" });
  const next = !!find(rendered, "queue");
  if (!next && mounted) { disposeQueue?.(); unmounts++; mounted = false; }
  if (next && !mounted) {
    mounted = true; mounts++;
    const inspection = find(rendered, "provider").props.value;
    vm.runInNewContext(compile(returnEffects[0]), {
      useEffect: fn => { disposeQueue = fn(); }, loading: false, inspection, isInspection: true,
      subscribeToApplicationQueueReturns: subscriber.exports.subscribeToApplicationQueueReturns,
      window: browser, document: page, HTMLElement: class {}, router: { refresh: inspection.refresh },
      setToday() {}, operationalDayKey() {}, returnFocusRef: { current: null }, queueRef: { current: null }
    });
  }
  effects.forEach(fn => fn());
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
(async () => {
  render(); await settle();
  assert.equal(fetches, 1); assert.equal(mounts, 1); assert.equal(unmounts, 0);
  // An unrelated parent render cannot manufacture a new entry refresh.
  render(); await settle(); assert.equal(fetches, 1);
  page.visibilityState = "hidden"; page.dispatchEvent(new Event("visibilitychange"));
  await settle(); assert(!find(rendered, "queue"), "hidden tab clears the old payload");
  page.visibilityState = "visible"; page.dispatchEvent(new Event("visibilitychange"));
  await settle(); assert.equal(fetches, 2); assert.equal(mounts, 2);
  denied = true; find(rendered, "provider").props.value.refresh(); await settle();
  assert.equal(fetches, 3); assert(!find(rendered, "queue"), "denied refresh never retains old rows");
  stopped = true; disposeQueue?.(); state.forEach(value => value?.cleanup?.());
  console.log("Inspection loader/queue integration: stable mount, visibility reload and denied-refresh clearing passed (synthetic hooks/HTTP).");
})().catch(error => { stopped = true; console.error(error); process.exitCode = 1; });
