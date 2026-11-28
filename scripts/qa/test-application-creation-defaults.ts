import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

import { getApplicationResponsibilityDefaults } from "@/modules/applications/responsibility";

const createdByUserId = "63ae3325-d4e8-46c4-ad53-48f0a5c5528d";

assert.deepEqual(getApplicationResponsibilityDefaults(createdByUserId), {
  ownerUserId: createdByUserId,
  assigneeUserId: createdByUserId,
  waitingOn: "payline",
});

const repositoryRoot = process.cwd();
const productionRoots = ["app", "components", "lib", "modules"];
const sourceExtensions = new Set([".ts", ".tsx"]);

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      return listSourceFiles(entryPath);
    }

    return sourceExtensions.has(path.extname(entry.name)) ? [entryPath] : [];
  });
}

function isApplicationsInsert(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "insert" &&
    node.arguments.length === 1 &&
    ts.isIdentifier(node.arguments[0]) &&
    node.arguments[0].text === "applications"
  );
}

function hasCanonicalDefaultsSpread(insertCall: ts.CallExpression, creator: string) {
  const valuesAccess = insertCall.parent;
  const valuesCall = valuesAccess.parent;

  if (
    !ts.isPropertyAccessExpression(valuesAccess) ||
    valuesAccess.name.text !== "values" ||
    !ts.isCallExpression(valuesCall) ||
    valuesCall.arguments.length !== 1 ||
    !ts.isObjectLiteralExpression(valuesCall.arguments[0])
  ) {
    return false;
  }

  const properties = valuesCall.arguments[0].properties;
  const spreads = properties.filter(ts.isSpreadAssignment);
  const creatorProperties = properties.filter(
    (property) => ts.isPropertyAssignment(property) &&
      !ts.isComputedPropertyName(property.name) && property.name.text === "createdByUserId",
  );
  // These four writers use direct object literals. Reject extra spreads or
  // computed keys rather than silently accepting a later responsibility override.
  return spreads.length === 1 && creatorProperties.length === 1 &&
    ts.isPropertyAssignment(creatorProperties[0]) &&
    creatorProperties[0].initializer.getText() === creator &&
    properties.every((property) => ts.isSpreadAssignment(property) || (
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      !ts.isComputedPropertyName(property.name) &&
      !["ownerUserId", "assigneeUserId", "waitingOn"].includes(property.name.text)
    )) && spreads.some(
    (property) =>
      ts.isSpreadAssignment(property) &&
      ts.isCallExpression(property.expression) &&
      ts.isIdentifier(property.expression.expression) &&
      property.expression.expression.text === "getApplicationResponsibilityDefaults" &&
      property.expression.arguments.length === 1 &&
      property.expression.arguments[0].getText() === creator,
  );
}

// Both internal Start (with a receipt) and the direct Full Standard branch,
// canonical Online Start, and the explicitly guarded protected-value fixture.
const ormWriterInventory = {
  "modules/applications/full-standard-draft-write.ts": { creator: "userId", inserts: 2 },
  "modules/online-forms/canonical-online-start.ts": { creator: "form.createdByUserId", inserts: 1 },
  "modules/applications/fiserv-pdf-fixtures/protected-value-fixture.server.ts": { creator: "appContext.user.id", inserts: 1 },
};
const observedInventory: Record<string, number> = {};
const applicationInsertLocations: string[] = [];

for (const sourcePath of productionRoots.flatMap((root) =>
  listSourceFiles(path.join(repositoryRoot, root)),
)) {
  const sourceText = readFileSync(sourcePath, "utf8");
  const relativePath = path.relative(repositoryRoot, sourcePath);
  const rawInserts = sourceText.match(/\binsert\s+into\s+(?:(?:"public"|public)\.)?(?:"applications"|applications)(?:\s|\()/gi) ?? [];
  // 761's guarded INSERT SELECT lives only in the canonical Full Standard
  // writer. Its current Opportunity responsibilities intentionally override the
  // creator defaults independently; the executed statement and fallback params
  // are also checked in test-opportunity-materialization.ts. Every pre-existing
  // insert keeps the original defaults-spread assertion below.
  if (relativePath === "modules/applications/full-standard-draft-write.ts") {
    assert.equal(rawInserts.length, 1);
    const opportunityWriter = sourceText.slice(sourceText.indexOf("export async function writeFullStandardOpportunityFoundation("));
    assert.match(opportunityWriter, /const defaults = getApplicationResponsibilityDefaults\(actor.userId\)/);
    assert.match(opportunityWriter, /insert into applications \(id, organization_id, created_by_user_id, owner_user_id, assignee_user_id,\s*waiting_on, product_type, processor_target, status, draft_data\)\s*select \$\{applicationId\}::uuid, \$\{actor.organizationId\}::uuid, \$\{actor.userId\}::uuid,\s*coalesce\(eligible.owner_user_id, \$\{defaults.ownerUserId\}::uuid\),\s*coalesce\(eligible.assignee_user_id, \$\{defaults.assigneeUserId\}::uuid\),\s*\$\{defaults.waitingOn\}::application_waiting_on/);
    assert.match(opportunityWriter, /from eligible\s*`/);
  } else {
    assert.equal(rawInserts.length, 0, `${path.relative(repositoryRoot, sourcePath)} must not bypass the canonical Application writer with raw insert SQL.`);
  }
  const sourceFile = ts.createSourceFile(
    sourcePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    sourcePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  function visit(node: ts.Node) {
    if (isApplicationsInsert(node)) {
      const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      const location = `${path.relative(repositoryRoot, sourcePath)}:${position.line + 1}`;
      applicationInsertLocations.push(location);
      const writer = ormWriterInventory[relativePath as keyof typeof ormWriterInventory];
      assert.ok(writer, `${location} is not in the supported Application writer inventory.`);
      observedInventory[relativePath] = (observedInventory[relativePath] ?? 0) + 1;
      assert.equal(
        hasCanonicalDefaultsSpread(node, writer.creator),
        true,
        `${location} must use creator-derived defaults without responsibility overrides.`,
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

assert.deepEqual(
  observedInventory,
  Object.fromEntries(Object.entries(ormWriterInventory).map(([file, writer]) => [file, writer.inserts])),
  "Reconcile changed Application creation seams with the supported writer inventory.",
);

console.log(
  `Application creation defaults and ${applicationInsertLocations.length} canonical insert seams passed.`,
);
