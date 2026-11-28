import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  onlineFormSlugBase,
  onlineFormSlugCandidate,
  validateFormNames,
  type FormNamingInput,
  type FormNamingState,
} from "../../modules/online-forms/form-naming";

assert.deepEqual(validateFormNames({ internalName: "  ", publicTitle: "" }), {
  internalName: "Internal form name is required.",
  publicTitle: "Public form title is required.",
});
assert.deepEqual(
  validateFormNames({
    internalName: " Retail — Spring! ",
    publicTitle: "Apply",
  }),
  {},
);
assert.equal(onlineFormSlugBase(" Retail — Spring! "), "retail-spring");
assert.equal(onlineFormSlugBase("!@#$ / 🪙"), "");
assert.equal(onlineFormSlugBase("A".repeat(71) + " / extra"), "a".repeat(71));
assert.equal(onlineFormSlugBase("A".repeat(100)).length, 72);
assert.equal(onlineFormSlugCandidate("retail", 1), "retail");
assert.equal(onlineFormSlugCandidate("retail", 2), "retail-2");

// Exercise the actual server-action orchestration. Ambient auth/cache and the
// database boundary are substitutes: this does NOT prove database atomicity.
const source = ts.transpileModule(
  readFileSync("modules/online-forms/form-naming-actions.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const input: FormNamingInput = {
  id: "synthetic",
  intent: "first_publish",
  expectedRevision: "old",
  internalName: "Retail",
  publicTitle: "Apply",
};
const committed: FormNamingState = {
  id: "synthetic",
  internalName: "Retail",
  publicTitle: "Apply",
  slug: "retail",
  status: "published",
  revision: "new",
};
async function scenario({
  writeFails = false,
  cacheFails = false,
  readFails = false,
  state = committed,
  request = input,
} = {}) {
  let writes = 0,
    reads = 0;
  const exports = {};
  runInNewContext(source, {
    exports,
    require: (name: string) => {
      if (name === "next/cache")
        return {
          revalidatePath() {
            if (cacheFails) throw new Error("cache lost");
          },
        };
      if (name === "@/lib/app-context")
        return {
          getCurrentAppContext: async () => ({
            organization: { id: "authorized" },
          }),
        };
      if (name === "./canonical-form-naming")
        return {
          async writeCanonicalFormNaming() {
            writes++;
            if (writeFails) throw new Error("response lost");
            return { state };
          },
          async readCanonicalFormNaming() {
            reads++;
            if (readFails) throw new Error("offline");
            return state;
          },
        };
      throw new Error(`unexpected import ${name}`);
    },
  });
  const result = await (
    exports as typeof import("../../modules/online-forms/form-naming-actions")
  ).saveCanonicalFormNaming(request);
  assert.equal(
    writes,
    1,
    "an uncertain result never blindly retries the write",
  );
  return { result, reads };
}

async function main() {
  let proof = await scenario({ cacheFails: true });
  assert.equal(proof.result.state?.slug, "retail");
  assert.equal(proof.reads, 0);
  proof = await scenario({ writeFails: true });
  assert.equal(proof.result.state?.slug, "retail");
  assert.equal(proof.result.reconciled, true);
  proof = await scenario({
    writeFails: true,
    state: { ...committed, status: "draft", internalName: "Later edit" },
  });
  assert.equal(
    proof.result.state?.status,
    "draft",
    "recovery preserves later unpublish",
  );
  assert.equal(proof.result.state?.internalName, "Later edit");
  proof = await scenario({
    writeFails: true,
    request: { ...input, intent: "edit" },
    state: { ...committed, internalName: "Another editor" },
  });
  assert.match(proof.result.error!, /This form changed/);
  assert.equal(proof.result.state, undefined);
  proof = await scenario({ writeFails: true, readFails: true });
  assert.match(proof.result.error!, /couldn't confirm/);
  assert.equal(proof.result.state, undefined);
  console.log(
    "PASS: naming validation, slug normalization, post-commit cache failure, reconciliation and stale-response orchestration (no database writes)",
  );
}
void main();
