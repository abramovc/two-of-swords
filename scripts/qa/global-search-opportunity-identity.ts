import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { opportunities } from "@/db/schema";
import { searchGlobalSearch, type GlobalSearchContext } from "@/modules/global-search/queries";
import { correlatedOpportunityName, opportunityCorrelation } from "@/modules/opportunities/correlation";
import { effectiveOpportunityFields, type WorkingField } from "@/modules/opportunities/working-state";
import { projectOpportunityRow } from "@/modules/opportunities/reference";

// Invoked only by the existing verified Development integration gate. These
// fixtures exercise the actual search service/SQL, not a second matcher.
export async function verifyOpportunitySearchIdentity(db: ReturnType<typeof getDb>, appContext: GlobalSearchContext) {
  const id = randomUUID();
  const marker = `identity-${id.slice(0, 8)}`;
  const oldName = `${marker} Old intake`;
  const newName = `${marker} Current name`;
  const candidateName = `${marker} Candidate`;
  const hidden = `${marker} Pending alternative`;
  const correlation = { candidateReference: marker, selectedCandidate: { name: candidateName } };
  const human = (value: string | null): WorkingField => ({
    current: { value, origin: value === null ? { class: "unresolved" } : { class: "internal", actorName: "QA" } },
    decision: { kind: value === null ? "clear" : "edit", actor: { id: appContext.user.id, name: "QA" }, at: new Date().toISOString() },
    alternatives: [{ id: randomUUID(), field: { value: hidden, origin: { class: "provider", source: "Middesk" } }, context: "Pending", status: "pending" }],
    history: []
  });
  type Fixture = Pick<typeof opportunities.$inferInsert, "intake" | "workingState" | "internalAutocomplete">;
  const base: Fixture = { intake: { business_legal_name: oldName }, workingState: { fields: {} }, internalAutocomplete: correlation };
  const matches = async (query: string) => (await searchGlobalSearch({ db, appContext, query })).filter((row) => row.type === "opportunity");

  try {
    const cases: Array<{ label: string; fixture: Fixture; yes?: string[]; no?: string[]; title: string }> = [
      { label: "intake", fixture: base, yes: [oldName], no: [candidateName], title: oldName },
      { label: "edited name", fixture: { ...base, workingState: { fields: { business_legal_name: human(newName) } } },
        yes: [newName], no: [oldName, candidateName, hidden], title: newName },
      { label: "clear", fixture: { ...base, workingState: { fields: { business_legal_name: human(null) } } },
        no: [oldName, candidateName, hidden], title: "Opportunity" },
      { label: "correlation only", fixture: { ...base, intake: {} }, yes: [candidateName], title: candidateName },
      { label: "unnamed", fixture: { ...base, intake: {}, internalAutocomplete: null }, title: "Opportunity" },
      { label: "DBA and email", fixture: { ...base, workingState: { fields: {
        business_dba: human(`${marker} DBA`), business_email: human(`${marker}@example.test`)
      } } }, yes: [`${marker} DBA`, `${marker}@example.test`], title: oldName },
      { label: "email clear", fixture: { ...base, intake: { business_email: `${marker}@example.test` },
        workingState: { fields: { business_email: human(null) } } }, no: [`${marker}@example.test`], title: candidateName },
      { label: "Business provider name", fixture: { ...base, workingState: { fields: { business_legal_name: {
        current: { value: newName, origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] }, decision: null, alternatives: [], history: []
      } } } }, yes: [newName], no: [oldName], title: newName },
      { label: "literal LIKE punctuation", fixture: { ...base, intake: { business_legal_name: `${marker} 50%_off\\sale` } },
        yes: [`50%_off\\sale`], no: ["50_", "50%sale", "50X_off\\sale"], title: `${marker} 50%_off\\sale` }
    ];
    for (const { label, fixture, yes = [], no = [], title } of cases) {
      // Independent persisted snapshots, not illegal website revision rewinds.
      await db.delete(opportunities).where(eq(opportunities.id, id));
      await db.insert(opportunities).values({ id, organizationId: appContext.organization.id, createdByUserId: appContext.user.id,
        ownerUserId: appContext.user.id, startOperationId: randomUUID(), ...fixture });
      const state = fixture.workingState!;
      const fields = effectiveOpportunityFields({ intake: fixture.intake,
        creatorName: "QA", creatorEmail: "qa@example.test" }, state);
      const referenceTitle = correlatedOpportunityName(projectOpportunityRow("business_legal_name", "", fields.business_legal_name).value,
        !!state.fields.business_legal_name, opportunityCorrelation(null, fixture.internalAutocomplete));
      assert.equal(referenceTitle, title, `${label}: fixture agrees with existing read projection`);
      const byId = await matches(id);
      assert.equal(byId[0]?.title, title, `${label}: search title agrees with existing read projection`);
      assert.deepEqual(Object.keys(byId[0]).sort(), ["destination", "id", "meta", "title", "type"]);
      for (const query of yes) assert.ok((await matches(query)).some((row) => row.id === id), `${label}: finds ${query}`);
      for (const query of no) assert.ok(!(await matches(query)).some((row) => row.id === id), `${label}: excludes ${query}`);
    }

    // Exact > prefix > substring even if recency favors the weaker match.
    const rankedIds = [randomUUID(), randomUUID(), randomUUID()];
    const rankQuery = `${marker} rank`;
    await db.insert(opportunities).values(rankedIds.map((rankId, index) => ({
      id: rankId, organizationId: appContext.organization.id, createdByUserId: appContext.user.id,
      ownerUserId: appContext.user.id, startOperationId: randomUUID(),
      intake: { business_legal_name: [rankQuery, `${rankQuery} prefix`, `substring ${rankQuery}`][index] },
      updatedAt: new Date(Date.now() + index * 1000)
    })));
    try {
      assert.deepEqual((await matches(rankQuery)).map((row) => row.id), rankedIds);
    } finally {
      for (const rankId of rankedIds) await db.delete(opportunities).where(eq(opportunities.id, rankId));
    }
  } finally {
    await db.delete(opportunities).where(eq(opportunities.id, id));
  }
}
