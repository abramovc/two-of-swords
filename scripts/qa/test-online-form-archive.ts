import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Execute production functions with substituted database/Next boundaries.
// These are author control-flow checks, not independent-session database proof.
function load(path: string, ambient: Record<string, unknown>, names?: string[]) {
  let text = readFileSync(path, "utf8");
  if (names) {
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    text = source.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text ?? ""))
      .map(n => n.getText(source)).join("\n");
  }
  const exports: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  runInNewContext(ts.transpileModule(text, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText, { exports, Date, process: { env: {} }, ...ambient });
  return exports;
}

async function main() {
  let pools = 0, ends = 0, lock = "", writes = 0;
  let row: Record<string, unknown> | null = { id: "form", slug: "source", status: "published", archivedAt: null };
  let scope: unknown;
  const db = {
    select: () => ({ from: () => ({ where: (value: unknown) => {
      scope = value;
      return { for: async (value: string) => { lock = value; return row ? [row] : []; } };
    } }) }),
    update: () => ({ set: (value: Record<string, unknown>) => ({ where: async () => {
      writes++; row = { ...row, ...value };
    } }) }),
  };
  const imports: Record<string, unknown> = {
    "server-only": {},
    "node:async_hooks": { AsyncLocalStorage },
    "@neondatabase/serverless": { Pool: class { constructor() { pools++; } on() {} async end() { ends++; } } },
    "drizzle-orm/neon-serverless": { drizzle: () => ({ transaction: async (run: (db: unknown) => Promise<unknown>) => run(db) }) },
    "drizzle-orm": { and: (...terms: unknown[]) => terms, eq: (column: string, value: string) => [column, value] },
    "@/db/schema": { onlineApplicationForms: { id: "id", organizationId: "organization", slug: "slug" } },
    "@/lib/visibility": { isAdmin: (context: { membership: { role: string } }) => context.membership.role === "admin" },
    "./public-paths": { isPacketCompletionContextKey: (slug: string) => /^packet\/[\w-]+$/.test(slug) },
  };
  const require = (name: string) => { assert.ok(name in imports, name); return imports[name]; };
  const writer = load("modules/online-forms/form-archive.ts", { require }).archiveOnlineFormForContext;
  const context = { membership: { role: "admin" }, organization: { id: "org" } };
  assert.ok("error" in (await writer({ ...context, membership: { role: "standard" } }, "form") as object));
  assert.equal(pools, 0); assert.equal(writes, 0);
  await writer(context, "form");
  assert.equal(lock, "update");
  assert.deepEqual(JSON.parse(JSON.stringify(scope)), [["id", "form"], ["organization", "org"]]);
  assert.equal(row?.status, "archived"); assert.equal(writes, 1);
  const originalArchive = row?.archivedAt;
  await writer(context, "form");
  assert.equal(writes, 1); assert.equal(row?.archivedAt, originalArchive);
  row = null;
  assert.ok("error" in (await writer(context, "foreign-or-missing") as object));
  assert.equal(writes, 1); assert.equal(pools, ends);

  // Simulate a stale publication read followed by archive winning the write lock.
  // Assert both actions carry fresh archive predicates on the UPDATE itself.
  const columns = { id: "id", organizationId: "organization", archivedAt: "archivedAt", status: "status" };
  let mutation: Record<string, unknown> = {};
  let returningRows: object[] = [];
  let revalidations = 0;
  const publication = load("modules/online-forms/actions.ts", {
    onlineApplicationForms: columns,
    getCurrentAppContext: async () => context,
    getRequiredFormText: () => "form",
    getOnlineFormVisibilityWhere: () => "visible",
    and: (...terms: unknown[]) => terms,
    eq: (column: string, value: string) => [column, "=", value],
    ne: (column: string, value: string) => [column, "!=", value],
    isNull: (column: string) => [column, "is null"],
    revalidatePath: () => { revalidations++; },
    getDb: () => ({
      select: () => ({ from: () => ({ where: async () => [{ id: "form", name: "Form", publicTitle: "Title", slug: "source" }] }) }),
      update: () => ({ set: (value: Record<string, unknown>) => {
        mutation = value;
        return { where: (value: unknown) => { scope = value; return { returning: async () => returningRows }; } };
      } }),
    }),
  }, ["publishOnlineApplicationForm", "unpublishOnlineApplicationForm"]);
  for (const action of Object.values(publication)) {
    await assert.rejects(() => action(new FormData()), /Archived Online Forms/);
    assert.deepEqual(JSON.parse(JSON.stringify(scope)), [
      ["id", "=", "form"], ["organization", "=", "org"], ["archivedAt", "is null"], ["status", "!=", "archived"],
    ]);
    assert.ok(!("archivedAt" in mutation), "Publication must never clear archive authority.");
    assert.equal(revalidations, 0);
  }
  returningRows = [{ id: "form" }];
  for (const action of Object.values(publication)) await action(new FormData());
  assert.equal(revalidations, 6, "Nonarchived publication keeps its existing refresh behavior.");

  // 746 removes source-share admission: every legacy source now denies access.
  // test-legacy-completion-retirement executes the replacement resolver/action/upload denial boundaries.

  // Retained ordering is critical: source eligibility must not precede receipt recovery.
  const start = readFileSync("modules/online-forms/canonical-online-start.ts", "utf8");
  assert.ok(start.indexOf("if (existing)") < start.indexOf('form.status !== "published"'));
  assert.match(start, /sessionToken: null/);
  const naming = readFileSync("modules/online-forms/canonical-form-naming.ts", "utf8");
  assert.ok(naming.indexOf('row.form.status === "archived"') < naming.indexOf('input.intent === "first_publish" && form.slug'));
  console.log("Online Form archive author checks passed: scoped/idempotent writer, publication guards and canonical receipt ordering. Database concurrency remains Thread B proof.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
