import assert from "node:assert/strict";
import { PgDialect } from "drizzle-orm/pg-core";
import { readReportedEvidence } from "@/modules/opportunities/reported-evidence-read";
import type { OpportunityDb } from "@/modules/opportunities/queries";
const actor = {
  organizationId: crypto.randomUUID(),
  userId: crypto.randomUUID(),
};
const id = crypto.randomUUID(),
  acquisitionId = crypto.randomUUID(),
  responseId = crypto.randomUUID(),
  businessId = crypto.randomUUID();
const pin = {
  version: 1,
  acquisitionId,
  responseIds: [responseId],
  status: "complete",
  diagnostic: null,
  queryVersion: 1,
  progress: {},
};
const record = {
  id,
  workingRevision: 2,
  operationalRevision: 0,
  research: { settled: true, enrichment: "completed" },
  linkedApplicationId: null,
  upstream: null,
  internal: null,
};
const body = {
  object: "business",
  id: businessId,
  addresses: Array.from({ length: 230 }, (_, i) => ({
    full_address: `${i} Synthetic Street`,
    labels: ["mailing"],
  })),
  people: [
    {
      name: "Synthetic Person",
      titles: [{ title: "Member" }],
      ssn: "PRIVATE_CANARY",
    },
  ],
  registrations: Array.from({ length: 14 }, (_, i) => ({
    id: `reg-${i}`,
    state: "DE",
    status: "active",
  })),
  formation: {
    entity_type: "Corporation",
    formation_date: "2020-01-02",
    formation_state: "DE",
  },
  industry_classification: {
    status: "completed",
    categories: [{ name: "Synthetic activity", naics_codes: ["238990"] }],
  },
  tin: { tin: "PRIVATE_CANARY" },
};
const response = {
  id: responseId,
  surface: "rest",
  body: JSON.stringify(body),
  httpStatus: 200,
  diagnostic: null,
  receivedAt: "2026-10-13T00:00:00Z",
  path: "/synthetic",
  request: {},
};
const dialect = new PgDialect();
async function run(
  mode = "normal",
  request?: Parameters<typeof readReportedEvidence>[3],
) {
  let n = 0;
  const db = {
    execute: async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const sql = dialect.sqlToQuery(query);
      n++;
      assert(
        sql.params.includes(actor.organizationId) &&
          sql.params.includes(actor.userId),
        "Every SQL operation is actor/tenant scoped",
      );
      assert.match(sql.sql, /membership\.status = 'active'/);
      assert.doesNotMatch(
        sql.sql,
        /\b(insert|update|delete)\b/i,
        "Evidence navigation has no writer",
      );
      if (n === 1) return { rows: mode === "denied" ? [] : [record] };
      if (n === 2)
        return {
          rows: [
            {
              id: acquisitionId,
              businessId,
              evidence: {
                version: 2,
                observations: [],
                limitations: ["Observation limit reached"],
                canonical: pin,
              },
            },
          ],
        };
      if (n === 3) {
        assert.match(sql.sql, /execution\.evidence = /);
        assert.match(sql.sql, /acquisition\.account = execution\.account/);
        assert.match(
          sql.sql,
          /acquisition\.environment = execution\.environment/,
        );
        assert.match(
          sql.sql,
          /acquisition\.business_id = execution\.business_id/,
        );
        assert(sql.params.includes(responseId));
        return { rows: mode === "missing" ? [] : [{ ...response, ...(mode === "long-person" ? { body: JSON.stringify({ ...body,
          people: [{ name: "N".repeat(3001), titles: [{ title: "Manager" }] }] }) } : {}) }] };
      }
      assert.equal(n, 4);
      return {
        rows:
          mode === "revoked"
            ? []
            : [{ ...record, workingRevision: mode === "changed" ? 3 : 2 }],
      };
    },
  } as unknown as OpportunityDb;
  const result = await readReportedEvidence(actor, id, db, request);
  return { result, n };
}
async function main() {
  const { result } = await run();
  assert(result);
  assert.equal(result.groups.registrations.total, 14);
  assert.equal(
    result.groups.people.total,
    1,
    "People beyond old 200-observation budget retained",
  );
  assert.equal(result.groups.addresses.total, 230);
  assert.equal(
    result.groups.registrations.notice,
    "",
    "Display-limit diagnostic is not inherited as acquisition failure",
  );
  assert(!JSON.stringify(result).includes("PRIVATE_CANARY"));
  const longPerson = (await run("long-person")).result!;
  assert.match(longPerson.groups.people.notice, /for display/);
  assert.doesNotMatch(longPerson.groups.people.notice, /incomplete|malformed/);
  assert.ok(!JSON.stringify(longPerson).includes("N".repeat(3001)));
  assert(
    !JSON.stringify(result).includes(responseId),
    "Safe display DTO omits raw provenance payload",
  );
  const page = await run("normal", {
    key: result.key,
    group: "registrations",
    offset: 10,
  });
  assert.equal(page.result?.groups.registrations.rows.length, 4);
  assert.equal((await run("denied")).n, 1);
  assert.equal((await run("revoked")).result, null);
  assert.equal((await run("changed")).result, null);
  assert.equal(
    (await run("normal", { key: "a".repeat(64), group: "people", offset: 0 }))
      .result,
    null,
  );
  await assert.rejects(run("missing"), /unavailable/);
  // Supplemental metadata is a separate before/after fence, including a
  // recovery that appears midway through an originally empty metadata read.
  const recoveredId = crypto.randomUUID();
  async function recoveryRead(mode: "normal" | "oversize" | "malformed-role" | "changed" | "appeared" | "wrong-surface" | "before-publication", request?: Parameters<typeof readReportedEvidence>[3]) {
    let metadataReads = 0;
    const receipt = { responseIds: [recoveredId], complete: true, after: null };
    const db = { execute: async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const statement = dialect.sqlToQuery(query);
      assert.doesNotMatch(statement.sql, /\b(insert|update|delete)\b/i);
      if (statement.sql.includes("as progress")) {
        metadataReads++;
        assert.match(statement.sql, /acquisition\.order_id = execution\.order_id/);
        assert.match(statement.sql, /opportunity\.linked_application_id is null/);
        assert.match(statement.sql, /opportunity\.archived_at is null/);
        if (mode === "appeared" && metadataReads === 1) return { rows: [] };
        return { rows: [{ progress: mode === "changed" && metadataReads === 2 ? { ...receipt, after: "changed" } : receipt, publishedAt: "2026-10-13T00:00:00Z" }] };
      }
      if (statement.sql.includes("response.body::text")) return { rows: [response, ...(mode === "appeared" ? [] : [{
        ...response, id: recoveredId, surface: mode === "wrong-surface" ? "rest" : "graphql",
        request: { connection: "registrations" }, receivedAt: mode === "before-publication" ? "2026-10-12T00:00:00Z" : "2026-10-18T00:00:00Z",
        body: JSON.stringify({ data: { business: { id: businessId, registrations: { nodes: [{ id: "recovered-ny", state: "NY", status: "inactive", registrationDate: "2024-03-02", registeredAgent: { name: "Recovered Agent", address: mode === "oversize" ? "X".repeat(2001) : "44 Synthetic Recovery Street", ssn: "RECOVERY_PRIVATE_CANARY" }, officers: [{ name: "Recovered Officer", title: mode === "oversize" ? "Y".repeat(2001) : mode === "malformed-role" ? 42 : "Secretary", email: "RECOVERY_PRIVATE_CANARY" }] }] } } } }),
      }])] };
      if (statement.sql.includes('execution.business_id as "businessId"')) return { rows: [{
        id: acquisitionId, businessId, evidence: { version: 2, observations: [], limitations: [], canonical: { ...pin, status: "partial" } },
      }] };
      return { rows: [record] };
    } } as unknown as OpportunityDb;
    return readReportedEvidence(actor, id, db, request);
  }
  const recovered = await recoveryRead("normal"); assert.ok(recovered);
  assert.equal(recovered.groups.registrations.total, 15);
  const recoveredPage = await recoveryRead("normal", { key: recovered.key, group: "registrations", offset: 10 });
  const recoveredFiling = recoveredPage!.groups.registrations.rows.find(r => r.filing?.identity === "id:recovered-ny")!;
  assert.equal(recoveredFiling.filing?.registeredOn, "2024-03-02");
  assert.equal(recoveredFiling.filing?.agents[0].address, "44 Synthetic Recovery Street");
  assert.equal(recoveredFiling.filing?.officers[0].name, "Recovered Officer");
  assert.match(recoveredFiling.source, /Middesk recovery/);
  assert(!JSON.stringify(recoveredPage).includes("RECOVERY_PRIVATE_CANARY"));
  assert.equal(recovered.groups.people.total, result.groups.people.total, "Recovery roles stay out of People");
  assert.equal(recovered.groups.addresses.total, result.groups.addresses.total, "Recovery does not expand Addresses");
  assert(!JSON.stringify(recovered).includes("RECOVERY_PRIVATE_CANARY"));
  assert.match(recovered.standingConcern!, /inactive/);
  const limitedRecovery = await recoveryRead("oversize");
  assert.match(limitedRecovery!.groups.registrations.notice, /omitted or shortened/);
  assert.equal(limitedRecovery!.groups.people.notice, recovered.groups.people.notice, "Recovery-only limits belong in Registrations");
  assert(!JSON.stringify(limitedRecovery).includes("X".repeat(2001)));
  assert.match((await recoveryRead("malformed-role"))!.groups.registrations.notice, /filing details may be incomplete/);
  assert.equal(await recoveryRead("changed"), null);
  assert.equal(await recoveryRead("appeared"), null);
  await assert.rejects(recoveryRead("wrong-surface"), /unavailable/);
  await assert.rejects(recoveryRead("before-publication"), /unavailable/);
  console.log(
    "PASS: real passive reader with synthetic DB transport: exact pin/target/query guards, high cardinality, bounded pages, sanitized DTO, access/revision fences, stale pin and missing response rejection. Not live database proof.",
  );
}
void main();
