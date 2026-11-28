/** Validate against a separately acquired first-party introspection schema.
 * No network, credentials or provider orders. Tools may be installed in /tmp. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { businessConnections, snapshotQuery } from "@/modules/opportunities/middesk-snapshot-query";

const modulePath = process.env.OPPORTUNITY_QA_GRAPHQL_MODULE;
const schemaPath = process.env.OPPORTUNITY_QA_MIDDESK_SCHEMA;
assert.ok(modulePath?.startsWith("/") && schemaPath?.startsWith("/"));
const { buildClientSchema, parse, validate, visit } = createRequire(import.meta.url)(modulePath!);
const schemaBytes = readFileSync(schemaPath!, "utf8");
const schema = buildClientSchema(JSON.parse(schemaBytes));
const queries = [undefined, ...businessConnections].map(connection => ({ name: connection ?? "business", query: snapshotQuery(connection) }));
for (const { name, query } of queries) assert.deepEqual(validate(schema, parse(query)), [], `${name} must validate against Middesk`);
const fixture = JSON.parse(readFileSync("scripts/qa/fixtures/prior-snapshot-v1/v1-traffic.json", "utf8"));
const request = fixture.statements.flatMap((s: { params: unknown[] }) => s.params).flatMap((p: unknown) => {
  if (typeof p !== "string") return [];
  try { const value = JSON.parse(p); return value?.query?.includes("SnapshotBusiness") ? [value] : []; } catch { return []; }
})[0];
assert.equal(request.queryVersion, 1);
assert.ok(validate(schema, parse(request.query)).some((e: { message: string }) => /traffic/.test(e.message)), "Actual prior query reproduces provider schema failure");
// Compare the complete field paths, including nested JSON/object selections.
// Preserve every supported original field; policy results now live in a connection.
const fields = (query: string) => {
  const paths: string[] = [], path: string[] = [];
  visit(parse(query), { Field: {
    enter(node: { name: { value: string } }) { path.push(node.name.value); paths.push(path.join(".")); },
    leave() { path.pop(); },
  } });
  return paths;
};
const oldFields = fields(request.query).filter(path => path !== "business.website" && !path.startsWith("business.website."));
const newFields = new Set([...fields(snapshotQuery()), ...fields(snapshotQuery("policyResults"))
  .filter(path => path.startsWith("business.policyResults.nodes."))
  .map(path => path.replace("business.policyResults.nodes.", "business.policyResults.")), "business.policyResults"]);
assert.deepEqual([...newFields].sort(), [...new Set(oldFields)].sort(), "Only the unsupported top-level website selection disappears; policy fields remain in their paginated query");
console.log(JSON.stringify({ schemaSha256: createHash("sha256").update(schemaBytes).digest("hex"), queries: queries.map(({ name, query }) => ({ name, sha256: createHash("sha256").update(query).digest("hex"), errors: 0 })), priorQueryTrafficRejected: true, supportedFieldsPreserved: true }, null, 2));
