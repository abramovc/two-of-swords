import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation } from "@/modules/residuals/foundation";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { readIntake } from "@/modules/residuals/intake-queries";
import { CATALOG } from "@/modules/residuals/intake-contracts";
import type { ReplacementSummary } from "@/modules/residuals/replacement-contracts";
import { stageReplacement, confirmReplacement } from "@/modules/residuals/replacement";
import { STANDARD_SOURCES } from "@/modules/residuals/standard-upload";
import {
  standardRows,
  standardCsv,
  standardXlsx,
} from "./residual-standard-fixture-data";

// Caller owns verified Development namespace and Blob cleanup, as for 953/954.
export async function standardUploadFixture(
  db: Database,
  org: string,
  admin: string,
  format?: "csv" | "xlsx",
) {
  const actor = { organizationId: org, userId: admin },
    month = "2026-10-01";
  const started = await runResidualMutation(db, actor, {
    operation: "startIntake",
    requestId: randomUUID(),
    month,
    change: false,
  });
  assert(started.ok);
  const revisionId = String(started.value.revisionId);
  const view = async () => (await readIntake(db, actor, month))!.view!.draft!;
  const other = CATALOG.find(c => c.id === "other-processors")!;
  assert((await runResidualMutation(db, actor, {
    operation: "addIntakeScope", requestId: randomUUID(), revisionId,
    expectedGeneration: (await view()).generation, role: "revenue",
    catalogId: other.id, provider: other.provider, reportScope: other.scope, format: format ?? "xlsx",
  })).ok);
  const results = [];
  for (const [index, family] of Object.keys(STANDARD_SOURCES).entries()) {
    const source = (await view()).sources.find(
      (s) => s.mapping.catalogId === family,
    )!;
    const csv = format ? format === "csv" : ["maverick", "authnet"].includes(family),
      rows = standardRows(family, month, ["12.1234567890123456789", "0", ""]);
    for (const row of rows.slice(1)) row[rows[0].indexOf("Account ID")] = `000989${index}`;
    const uploaded = await uploadOriginal(db, actor, month, {
      revisionId,
      sourceId: source.id,
      expectedGeneration: (await view()).generation,
      requestId: randomUUID(),
      filename: `983-${family}.${csv ? "csv" : "xlsx"}`,
      bytes: csv ? standardCsv(rows) : standardXlsx(rows),
    });
    assert(uploaded.ok, JSON.stringify(uploaded));
    const input = {
      revisionId,
      sourceId: source.id,
      expectedGeneration: (await view()).generation,
      requestId: randomUUID(),
    };
    const first = await normalizeOriginal(db, actor, month, input);
    assert(first.ok, JSON.stringify(first));
    assert.equal(first.value.calculated, true);
    assert.deepEqual(await normalizeOriginal(db, actor, month, input), first);
    const persisted = (
      await db.query(
        `select c.raw_amount,c.amount::text,c.source_payout_raw,c.adapter_version,d.version,d.mapping->>'field' field from residual_contributions c join residual_revision_sources s on s.id=c.source_id join residual_report_definitions d on d.id=s.definition_id where s.id=$1 order by c.coordinate`,
        [source.id],
      )
    ).rows;
    assert.equal(persisted.length, 3);
    assert.deepEqual(
      persisted.map((r) => r.amount),
      ["12.1234567890123456789", "0", null],
    );
    assert(
      persisted.every(
        (r) =>
          r.version === 3 &&
          r.field === "Payline Residuals" &&
          r.adapter_version === "residual-standard-v1" &&
          r.source_payout_raw === null,
      ),
    );
    const denied = await normalizeOriginal(
      db,
      { ...actor, organizationId: randomUUID() },
      month,
      input,
    );
    assert(!denied.ok);
    if (format) {
      const previous = (await db.query("select * from residual_contributions where source_id=$1 order by coordinate", [source.id])).rows;
      const definition = (await db.query("select * from residual_report_definitions where id=$1", [source.definitionId])).rows;
      const replacementRows = rows.map((row,i) => i === 0 ? row.map(v => v === "Payline Residuals" ? "Payline Residual" : v) : row.map((v,j) => i === 1 && rows[0][j] === "Payline Residuals" ? "17.1234567890123456789" : v));
      const staged = await stageReplacement(db, actor, month, { revisionId, sourceId: source.id, expectedGeneration: (await view()).generation, requestId: randomUUID() }, {
        filename: `989-${family}-replacement.${format}`, bytes: csv ? standardCsv(replacementRows) : standardXlsx(replacementRows),
      });
      assert(staged.ok && staged.value.comparison, JSON.stringify(staged));
      const comparison = staged.value.comparison as ReplacementSummary;
      assert.equal(comparison.revenueDelta, "5");
      assert.equal((await db.query("select count(*)::int n from residual_contributions where source_id=$1", [comparison.candidateId])).rows[0].n, 0);
      const confirmation = { revisionId, sourceId: source.id, expectedGeneration: comparison.generation, preparationId: comparison.preparationId, requestId: randomUUID() };
      const confirmed = await confirmReplacement(db, actor, month, confirmation);
      assert(confirmed.ok && confirmed.value.calculated, JSON.stringify(confirmed));
      assert.deepEqual(await confirmReplacement(db, actor, month, confirmation), confirmed);
      assert.deepEqual((await db.query("select * from residual_contributions where source_id=$1 order by coordinate", [source.id])).rows, previous);
      assert.deepEqual((await db.query("select * from residual_report_definitions where id=$1", [source.definitionId])).rows, definition);
      const selected = (await view()).sources.find(s => s.id === comparison.candidateId)!;
      assert.equal(selected.previous.length, 1);
      const after = (await db.query("select raw_amount,amount::text from residual_contributions where source_id=$1 order by coordinate", [selected.id])).rows;
      assert.deepEqual(after.map(r => r.amount), ["17.1234567890123456789", "0", null]);
      results.push({ family, format, initialRows: persisted.length, replacementRows: after.length, replay: true, retainedHistory: true, calculated: true });
    }
  }
  return {
    revisionId,
    month,
    rows: 30,
    results,
    checks: [
      "Ten actual prepared-original normalization paths; immutable v3 definitions and actual adapter version",
      "Exact decimal/zero/unknown, no synthesized payout",
      "Receipt replay adds no rows; cross-org request denied",
    ],
  };
}
