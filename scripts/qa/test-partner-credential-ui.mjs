import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ModuleKind, JsxEmit, transpileModule } from "typescript";

// Actual component control flow through explicit React/network seams. These
// regressions do not substitute for independent rendered product-path evidence.
const source = transpileModule(readFileSync("components/dashboard/developer-settings-modal.tsx", "utf8"), {
  compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.ReactJSX },
}).outputText;
const callerId = "11111111-1111-4111-8111-111111111111";
const attemptId = "33333333-3333-4333-8333-333333333333";
const syntheticSecret = "SYNTHETIC_NOT_A_REAL_SECRET";

async function scenario(mode) {
  const timers = [], calls = [];
  const rootFrame = { values: [] };
  let contentFrame, contentKey, frame = rootFrame;
  let cursor = 0, effects = [], changed = true, tree, failMetadata = false;
  let sessionId = "sess_fixture", userId = "user_fixture", releaseIssue;
  const delayed = mode === "environment-switch" || mode === "session-switch";
  const pendingIssue = delayed ? new Promise(resolve => { releaseIssue = resolve; }) : null;
  const equal = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    useState(initial) {
      const values = frame.values, i = cursor++;
      if (!(i in values)) values[i] = initial;
      return [values[i], value => { values[i] = typeof value === "function" ? value(values[i]) : value; changed = true; }];
    },
    useRef(initial) { const values = frame.values, i = cursor++; return values[i] ?? (values[i] = { current: initial }); },
    useCallback(fn, deps) {
      const values = frame.values, i = cursor++;
      if (!values[i] || !equal(values[i].deps, deps)) values[i] = { fn, deps };
      return values[i].fn;
    },
    useEffect(fn, deps) {
      const values = frame.values, i = cursor++;
      if (!values[i] || !equal(values[i].deps, deps)) {
        const previous = values[i], entry = { deps }; values[i] = entry;
        effects.push(() => { previous?.cleanup?.(); entry.cleanup = fn(); });
      }
    },
  };
  const overview = { organization: "Fixture", callerId, environment: "sandbox", canIssue: true, credentials: [], hasMore: false };
  const document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  const response = value => ({ status: 200, ok: true, json: async () => structuredClone(value) });
  const fetch = async (_url, options = {}) => {
    const action = options.body ? JSON.parse(options.body).action : "GET";
    calls.push(action);
    if (action === "issue") return pendingIssue ?? response({ status: "issued", attemptId, secret: syntheticSecret });
    if (action === "acknowledge") {
      overview.credentials = [{ attemptId, keyId: "ak_fixture", state: "delivered", status: "Active",
        createdAt: new Date().toISOString(), scopes: ["applications:read"] }];
      if (mode === "hidden") document.visibilityState = "hidden";
      if (mode === "metadata-failure") failMetadata = true;
      if (mode === "lost-ack") throw new Error("Simulated lost acknowledgment");
      return response({ status: mode === "ambiguous" ? "review" : "complete" });
    }
    if (action === "revoke") {
      overview.credentials[0].state = "revoked"; overview.credentials[0].status = "Revoked";
      return response({ status: "complete" });
    }
    if (failMetadata) { failMetadata = false; throw new Error("Simulated metadata outage"); }
    return response(overview);
  };
  const jsx = (type, props, key) => ({ type, props, key });
  const seams = { react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "@clerk/nextjs": { useAuth: () => ({ sessionId, userId }) },
    "lucide-react": { Copy: "Copy", Loader2: "Loader2" }, "./settings-modal": { SettingsModal: "SettingsModal" } };
  for (const [path, name] of [["button", "Button"], ["input", "Input"], ["label", "Label"],
    ["badge", "Badge"], ["card", "Card"], ["separator", "Separator"]]) seams[`@/components/ui/${path}`] = { [name]: name };
  const componentModule = { exports: {} };
  runInNewContext(source, { exports: componentModule.exports, require: name => { assert.ok(name in seams, name); return seams[name]; },
    fetch, document, window: { location: { origin: "https://fixture.test" } }, crypto: { randomUUID: () => attemptId },
    AbortSignal,AbortController, setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {} });
  const render = () => {
    frame = rootFrame; cursor = 0; changed = false;
    const content = componentModule.exports.DeveloperSettingsModal({ ...(delayed ? {} : { callerId }), open: true, onClose() {}, returnFocusRef: { current: null } });
    assert.equal(typeof content.type, "function", "Execute the real nested credential component");
    if (!contentFrame || contentKey !== content.key) {
      contentFrame?.values.forEach(value => value?.cleanup?.());
      contentFrame = { values: [] }; contentKey = content.key;
    }
    frame = contentFrame; cursor = 0;
    tree = content.type(content.props);
    const pending = effects; effects = []; pending.forEach(fn => fn());
  };
  const flush = async () => {
    for (let i = 0; i < 40; i++) { if (changed) render(); await Promise.resolve(); }
  };
  const nodes = node => !node ? [] : Array.isArray(node) ? node.flatMap(nodes) :
    typeof node === "object" ? [node, ...nodes(node.props?.children)] : [];
  const button = label => nodes(tree).find(node => node.type === "Button" && node.props.children === label);
  const shown = () => nodes(tree).some(node => node.type === "Input" && node.props.value === syntheticSecret);
  await flush();
  assert.equal(button("Issue credential").props.disabled, false);
  button("Issue credential").props.onClick(); await flush();
  if (delayed) {
    if (mode === "environment-switch") button("Production").props.onClick();
    else { sessionId = "sess_other"; userId = "user_other"; changed = true; }
    await flush();
    releaseIssue(response({ status: "issued", attemptId, secret: syntheticSecret }));
    await flush();
    assert.equal(shown(), false, "A previous environment/identity response must not display its secret");
    assert.equal(calls.filter(action => action === "acknowledge").length, 0, "A stale response must not acknowledge delivery");
    assert.equal(button("Issue credential").props.disabled, false, "New context has independent loading state");
  } else if (mode === "metadata-failure" || mode === "normal") {
    assert.equal(shown(), true, "Metadata failure must not clear the show-once secret");
    button("Done").props.onClick(); await flush();
    assert.equal(shown(), false);
  } else {
    document.visibilityState = "visible";
    timers.splice(0).forEach(fn => fn()); render(); await flush();
    assert.equal(shown(), false);
    assert.equal(button("Issue credential").props.disabled, true);
    assert.ok(button("Check status"), "Unknown delivery must retain recovery even for a delivered ledger row");
    assert.equal(button("Check status").props.disabled, false);
    button("Check status").props.onClick(); await flush();
    assert.equal(calls.filter(action => action === "revoke").length, 1, "Confirmed unshown key must be discarded before fresh issue");
    assert.equal(button("Issue credential").props.disabled, false);
    assert.equal(shown(), false);
  }
  assert.equal(calls.filter(action => action === "issue").length, 1, "Recovery cannot blindly reissue");
}
for (const mode of ["hidden", "ambiguous", "lost-ack", "metadata-failure", "normal", "environment-switch", "session-switch"]) await scenario(mode);
console.log("906 component regressions passed: hidden/ambiguous/lost acknowledgment recovery, show-once metadata failure, and late responses across keyed identity/environment resets; rendered runtime remains independent QA.");
