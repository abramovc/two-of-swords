/** Actual component handlers with action boundaries substituted. Persisted writer
 * and browser proof remain independent Profile 3 + 2 verification. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import ts from "typescript";
import * as contracts from "../../modules/residuals/economics-contracts";
import * as calculator from "../../modules/residuals/calculator";
import * as decimal from "../../modules/residuals/decimal";

// Deliberately minimal hook/element host: execute the shipped component and its
// callbacks rather than duplicating recovery logic in a test helper.
/* eslint-disable @typescript-eslint/no-explicit-any */
const compiled = ts.transpileModule(
  readFileSync("components/residuals/draft-allocation.tsx", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
).outputText;
function host(saveResults: any[], calculationResults: any[] = []) {
  const slots: any[] = [];
  let cursor = 0, refreshes = 0;
  const saves: any[] = [], calculations: any[] = [];
  const exports: any = {};
  const jsx = (type: any, props: any) => ({ type, props });
  const imports: Record<string, any> = {
    react: {
      useRef(value: any) { const index = cursor++; return slots[index] ??= { current: value }; },
      useState(value: any) { const index = cursor++; if (!(index in slots)) slots[index] = value; return [slots[index], (next: any) => { slots[index] = next; }]; },
    },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/navigation": { useRouter: () => ({ refresh: () => { refreshes++; } }) },
    "@/modules/residuals/economics-contracts": contracts,
    "@/modules/residuals/calculator": calculator,
    "@/modules/residuals/decimal": decimal,
    "@/modules/residuals/economics-actions": {
      async saveEconomicsAction(request: any) {
        saves.push(request);
        const result = saveResults.shift();
        assert.ok(result, "Unexpected new save operation");
        if (result instanceof Error) throw result;
        return result;
      },
      async calculateDraftAction(request: any) {
        calculations.push(request);
        const result = calculationResults.shift();
        assert.ok(result, "Unexpected calculation operation");
        return result;
      },
    },
    "./allocation-dialog": { EditAllocationDialog: "editor", TermsConflictPanel: "conflict" },
    "./adjustment-form": { AdjustmentForm: "adjustment" },
    "./pinned/dialog": { Dialog: "dialog", DialogContent: "content" },
    "@/components/partners/pinned/term-controls": {},
  };
  runInNewContext(compiled, { exports, crypto: { randomUUID }, require(id: string) {
    assert.ok(id in imports, `Unexpected import: ${id}`); return imports[id];
  } });
  let mode = "allocation";
  const view = {
    merchantId: "merchant", revisionId: "revision", generation: 7,
    name: "Synthetic", month: "2026-10-01", partners: [],
    inputs: { month: "2026-10-01", accounts: [], scopes: [], terms: [], risk: [], changes: [], adjustments: [] },
  };
  function render() {
    cursor = 0;
    const tree = exports.DraftAllocation({ view, mode, onModeChange: (next: string) => { mode = next; } });
    const nodes: any[] = [];
    function visit(node: any) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node || typeof node !== "object") return;
      nodes.push(node); visit(node.props?.children);
    }
    visit(tree);
    return {
      editor: nodes.find(n => n.type === "editor").props,
      buttons: (label: string) => nodes.filter(n => n.type === "button" && n.props.children === label),
    };
  }
  return { render, saves, calculations, view, refreshes: () => refreshes };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const proposal = { scope: "month", allocations: [{ partnerId: "partner", rate: "60" }], reason: "Explicit edit" };

async function main() {
  // A retained-term rejection need not advance the draft's generation. No second
  // write may be sent by recovery, even though a fresh remove would be eligible.
  const rejected = host([{ ok: false, error: "conflict" }]);
  rejected.render().editor.onSave(proposal);
  await settle();
  assert.equal(rejected.saves.length, 1);
  assert.equal(rejected.saves[0].action, "replace");
  assert.equal(rejected.view.generation, 7);
  assert.equal(rejected.render().buttons("Check save and calculation").length, 0);
  rejected.render().buttons("Refresh and review")[0].props.onClick();
  await settle();
  assert.equal(rejected.saves.length, 1, "Refresh must not send remove");
  assert.equal(rejected.calculations.length, 0);
  assert.equal(rejected.refreshes(), 1);

  // Even a previously captured recovery callback becomes inert after rejection.
  const stale = host([{ ok: false, error: "unconfirmed" }, { ok: false, error: "conflict" }]);
  stale.render().editor.onSave(proposal);
  await settle();
  const check = stale.render().buttons("Check save and calculation").at(-1).props.onClick;
  check(); await settle();
  assert.equal(stale.saves.length, 2);
  assert.equal(stale.saves[1], stale.saves[0]);
  check(); await settle();
  assert.equal(stale.saves.length, 2, "Stale recovery callback cannot create a command");

  // Both returned uncertainty and transport failure preserve the original save.
  for (const uncertainty of [{ ok: false, error: "unconfirmed" }, new Error("response lost")]) {
    const uncertain = host([uncertainty, { ok: true, value: { generation: 8 } }], [
      { ok: false, error: "unconfirmed" }, { ok: true },
    ]);
    uncertain.render().editor.onSave(proposal); await settle();
    uncertain.render().buttons("Check save and calculation").at(-1).props.onClick(); await settle();
    assert.equal(uncertain.saves.length, 2);
    assert.equal(uncertain.saves[1], uncertain.saves[0], "Same request object, ID, rows and action");
    assert.equal(uncertain.saves[1].action, "replace");
    uncertain.render().buttons("Check save and calculation").at(-1).props.onClick(); await settle();
    assert.equal(uncertain.saves.length, 2, "Calculation recovery cannot resave allocation");
    assert.equal(uncertain.calculations[1], uncertain.calculations[0], "Same calculation/preparation IDs");
    assert.equal(uncertain.refreshes(), 1);
  }

  const remove = host([{ ok: true, value: { generation: 8 } }], [{ ok: true }]);
  remove.render().editor.onSave(null); await settle();
  assert.equal(remove.saves.length, 1);
  assert.equal(remove.saves[0].action, "remove", "Explicit Remove change remains available");
  console.log("PASS: definite rejection recovery sends no write; stale recovery inert; uncertain save/calculation IDs retained; explicit removal preserved.");
}
void main();
