/** Real correlation SQL on ephemeral PostgreSQL using the existing local PGlite
 * QA installation. No shared database or provider calls; not browser proof.
 * Run with OPPORTUNITY_QA_PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite
 * NODE_OPTIONS=--conditions=react-server npx tsx scripts/qa/test-opportunity-correlation-local.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { annotateCorrelations, type OpportunityDb } from "@/modules/opportunities/queries";
import type { BusinessCorrelation } from "@/modules/opportunities/correlation";

async function main() {
  const modulePath = process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  assert.ok(modulePath?.startsWith("/"), "Set OPPORTUNITY_QA_PGLITE_MODULE to a local PGlite installation");
  const { PGlite } = createRequire(import.meta.url)(modulePath!);
  const pg = new PGlite(), dialect = new PgDialect();
  const db = { execute: async (statement: SQL) => {
    const query = dialect.sqlToQuery(statement);
    return pg.query(query.sql, query.params);
  } } as OpportunityDb;
  try {
    const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8"));
    for (const entry of journal.entries) await pg.exec(readFileSync(`db/migrations/${entry.tag}.sql`, "utf8"));
    const org = randomUUID(), otherOrg = randomUUID(), caller = randomUUID();
    const owner = randomUUID(), assignee = randomUUID(), admin = randomUUID(), unrelated = randomUUID(), disabled = randomUUID();
    for (const id of [org, otherOrg]) {
      await pg.query("insert into organizations(id,name,slug) values($1,'Synthetic correlation',$2)", [id, `qa800-${id}`]);
    }
    for (const id of [owner, assignee, admin, unrelated, disabled]) {
      await pg.query("insert into users(id,clerk_user_id,email,name) values($1,$2,$3,'Synthetic correlation')",
        [id, `user_${id}`, `qa800-${id}@example.test`]);
      await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,$4)",
        [org, id, id === admin || id === disabled ? "admin" : "standard", id === disabled ? "disabled" : "active"]);
    }
    await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [otherOrg, owner]);
    await pg.query("insert into opportunity_intake_callers(id,organization_id,clerk_organization_id) values($1,$2,'org_qa800')", [caller, org]);
    const selection: BusinessCorrelation = { candidateReference: "synthetic-800", selectedCandidate: { name: "Synthetic LLC", address: "123 Example St" } };
    const create = async (archived: boolean, upstream = false, organizationId = org, candidate = selection) => {
      const id = randomUUID();
      await pg.query(`insert into opportunities(id,organization_id,created_by_user_id,created_by_intake_caller_id,
        owner_user_id,assignee_user_id,source,start_operation_id,upstream_autocomplete,internal_autocomplete,archived_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, organizationId, upstream ? null : owner, upstream ? caller : null, owner, organizationId === org ? assignee : owner,
        upstream ? "payline_website" : "internal_manual", randomUUID(), upstream ? JSON.stringify(candidate) : null,
        upstream ? null : JSON.stringify(candidate), archived ? "2026-10-01T00:00:00Z" : null]);
      return id;
    };
    const read = (userId = owner, candidates = [selection], organizationId = org) =>
      annotateCorrelations({ organizationId, userId }, candidates, db);
    const active = await create(false);
    await create(true);
    await create(true, true);
    await create(false, false, otherOrg);
    await create(false, false, org, { ...selection, candidateReference: "same-name-different-business" });
    const matches = await read();
    assert.deepEqual(matches.map(m => m.existing?.id), [active], "Only the active identity match survives archived, cross-org and same-name distractors");
    assert.deepEqual(matches[0].selection, selection);
    assert.equal(matches[0].existing?.owner, "Synthetic correlation");
    assert.ok(matches[0].existing?.opened);
    assert.deepEqual(await read(assignee), matches, "Assigned users retain visibility");
    assert.deepEqual(await read(admin), matches, "Admins also exclude archived matches");
    assert.deepEqual(await read(unrelated), [{ selection }], "Unrelated membership grants no annotation");
    assert.deepEqual(await read(disabled), [{ selection }], "Disabled admin membership grants no annotation");
    assert.deepEqual(await read(assignee, [selection], otherOrg), [{ selection }], "Missing membership grants no annotation");

    const secondActive = await create(false, true);
    const multiple = await read();
    assert.deepEqual(multiple.map(m => m.existing?.id).sort(), [active, secondActive].sort(), "Distinct active internal and upstream matches remain explicit choices");
    assert.ok(multiple.every(m => JSON.stringify(m.selection) === JSON.stringify(selection)));
    await pg.query("update opportunities set archived_at=now() where id in ($1,$2)", [active, secondActive]);
    assert.deepEqual(await read(), [{ selection }], "Archived-only matches preserve the ordinary provider candidate");
    const unmatched = { ...selection, candidateReference: "provider-only" };
    assert.deepEqual(await read(owner, [selection, unmatched]), [{ selection }, { selection: unmatched }], "Distinct provider identities and order survive without local annotations");
    assert.deepEqual(await read(owner, []), []);
    console.log("PASS: actual correlation SQL excludes internal/upstream archives, preserves multiple active matches and provider-only candidates, and retains membership/organization visibility. Ephemeral PostgreSQL only.");
  } finally {
    await pg.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
