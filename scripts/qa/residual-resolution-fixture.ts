import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import type { ResolutionCommand } from "@/modules/residuals/resolution-contracts";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import {
  replacementFixture,
  replacementCsv,
} from "./residual-replacement-fixture";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { readIntake } from "@/modules/residuals/intake-queries";
/** Caller verifies Development identity, exact-catalog namespace and private QA prefix. */
export async function resolutionFixture(
  db: Database,
  org: string,
  user: string,
  setupOnly = false,
) {
  const actor = { organizationId: org, userId: user },
    f = await replacementFixture(db, org, user, true);
  await db.query(
    `update merchants set display_name='Cedar & Stone Market' where id=$1`,
    [f.merchant],
  );
  const ok = async (i: ResidualMutation) => {
    const x = await runResidualMutation(db, actor, i);
    assert.ok(x.ok, JSON.stringify(x));
    return x.value;
  };
  const result = async () => {
    const v = (await readMonthResults(db, actor, f.month))?.draft;
    assert.ok(v);
    return v;
  };
  const recalc = async () => {
    const r = await result();
    const saved = await calculateDraft(db, actor, {
      requestId: randomUUID(),
      preparationRequestId: randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
    });
    assert.ok(saved.ok, JSON.stringify(saved));
    return result();
  };
  let r = await result();
  await ok({
    operation: "addIntakeScope",
    requestId: randomUUID(),
    revisionId: f.revisionId,
    expectedGeneration: r.generation,
    catalogId: "authnet",
    provider: "Authorize.Net",
    reportScope: "955 exception evidence",
    role: "revenue",
    format: "csv",
  });
  const view = (await readIntake(db, actor, f.month))!.view!.draft!,
    source = view.sources.find(
      (s) => s.reportScope === "955 exception evidence",
    )!;
  const bytes = Buffer.from(
    replacementCsv(f.month, "000955ZERO", "0").toString() +
      replacementCsv(f.month, "000955MISSING", "")
        .toString()
        .split("\r\n")
        .slice(1)
        .join("\r\n") +
      replacementCsv(f.month, "000955LINK", "7.123456")
        .toString()
        .split("\r\n")
        .slice(1)
        .join("\r\n"),
  );
  assert.ok(
    (
      await uploadOriginal(db, actor, f.month, {
        requestId: randomUUID(),
        revisionId: f.revisionId,
        expectedGeneration: view.generation,
        sourceId: source.id,
        filename: "955-exceptions.csv",
        bytes,
      })
    ).ok,
  );
  const draft = (await readIntake(db, actor, f.month))!.view!.draft!;
  assert.ok(
    (
      await normalizeOriginal(db, actor, f.month, {
        requestId: randomUUID(),
        revisionId: f.revisionId,
        expectedGeneration: draft.generation,
        sourceId: source.id,
      })
    ).ok,
  );
  if (setupOnly) return { ...f, sourceId: source.id };
  r = await result();
  assert.equal(r.current, true);
  assert.equal(r.readiness.ready, false);
  assert.equal(r.summary.unknownRevenueCount, 1);
  assert.ok(
    r.summary.issues.some(
      (i) =>
        r.evidence.find((l) => l.id === i.contributionId)?.identifier ===
        "000955ZERO",
    ),
  );
  const original = (
    await db.query(
      `select * from residual_contributions where revision_id=$1 order by id`,
      [f.revisionId],
    )
  ).rows;
  const cmd = async (id: string, action: ResolutionCommand["action"]) => {
    const r = await result();
    return {
      operation: "resolveResidual" as const,
      requestId: randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
      dependencyDigest: r.dependencyDigest,
      contributionIds: [id],
      reason: "955 synthetic evidence",
      action,
    } as ResolutionCommand;
  };
  const line = r.evidence.find((l) => l.identifier === "000954A")!;
  const exclude = await cmd(line.id, "exclude_allocation");
  await ok(exclude);
  assert.deepEqual(
    await runResidualMutation(db, actor, exclude),
    await runResidualMutation(db, actor, exclude),
  );
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from residual_decisions where contribution_id=$1`,
        [line.id],
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(
    await runResidualMutation(db, actor, {
      ...exclude,
      requestId: randomUUID(),
    }),
    { ok: false, error: "conflict" },
  );
  assert.deepEqual(
    await runResidualMutation(db, actor, {
      ...exclude,
      reason: "altered retry",
    }),
    { ok: false, error: "conflict" },
  );
  r = await recalc();
  assert.equal(r.summary.knownRevenue, "7.131456");
  assert.ok(r.recipients.some((p) => p.availability === "partial"));
  assert.ok(
    r.recipients
      .flatMap((p) => p.detail.lines)
      .some(
        (l) => l.contributionId === line.id && l.amount === null && l.excluded,
      ),
  );
  await ok(await cmd(line.id, "exclude_revenue"));
  r = await recalc();
  assert.equal(r.summary.knownRevenue, "7.129456");
  // Allocation and revenue decisions coexist; clearing one never clears the other.
  await ok(await cmd(line.id, "clear_revenue"));
  r = await result();
  assert.ok(
    r.decisions.some(
      (d) => d.contribution_id === line.id && d.evidence.scope === "allocation",
    ),
  );
  assert.equal(r.summary.knownRevenue, "7.131456");
  const missing = r.evidence.find((l) => l.identifier === "000955MISSING")!;
  await ok({
    ...(await cmd(missing.id, "amount")),
    action: "amount",
    amount: "-1.25",
  });
  r = await recalc();
  assert.equal(r.summary.unknownRevenueCount, 0);
  assert.equal(r.summary.knownRevenue, "5.881456");
  assert.ok(r.summary.issues.some((i) => i.contributionId === missing.id));
  const link = r.evidence.find((l) => l.identifier === "000955LINK")!,
    merchant = r.merchants.find((m) => m.id === f.merchant)!;
  const linkCommand: ResolutionCommand = {
    ...(await cmd(link.id, "link")),
    action: "link",
    account: {
      merchant: { id: f.merchant!, expectedRevision: merchant.revision },
    },
    earnings: "merchant-terms",
  };
  // Lose the acknowledgement after an actual commit, then retry the identical command.
  let lose = true;
  const ambiguous: Database = {
    query: async <
      Row extends import("@neondatabase/serverless").QueryResultRow,
    >(
      sql: string,
      params?: unknown[],
    ) => {
      const answer = await db.query<Row>(sql, params);
      if (lose && String(sql).toLowerCase() === "commit") {
        lose = false;
        throw Error("Synthetic lost COMMIT acknowledgement");
      }
      return answer;
    },
  };
  assert.deepEqual(await runResidualMutation(ambiguous, actor, linkCommand), {
    ok: false,
    error: "unconfirmed",
  });
  await ok(linkCommand);
  r = await recalc();
  assert.equal(
    r.evidence.find((l) => l.id === link.id)?.merchantId,
    f.merchant,
  );
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from merchant_accounts where organization_id=$1 and identifier='000955LINK'`,
        [org],
      )
    ).rows[0].n,
    1,
  );
  // Rejected commands leave the original state, receipts and decisions unchanged.
  const before = (
    await db.query(
      `select * from residual_decisions where revision_id=$1 order by id`,
      [f.revisionId],
    )
  ).rows;
  const rollbackCommand = {
    ...(await cmd(missing.id, "amount")),
    action: "amount" as const,
    amount: "12.00",
  };
  let fail = true;
  const interrupted: Database = {
    query: async (sql, params) => {
      if (fail && String(sql).startsWith("insert into residual_decisions")) {
        fail = false;
        throw Error("Synthetic persistence failure");
      }
      return db.query(sql, params);
    },
  };
  assert.deepEqual(
    await runResidualMutation(interrupted, actor, rollbackCommand),
    { ok: false, error: "unconfirmed" },
  );
  assert.deepEqual(
    (
      await db.query(
        `select * from residual_decisions where revision_id=$1 order by id`,
        [f.revisionId],
      )
    ).rows,
    before,
  );
  // Actual membership boundary, receipt replay and readback deny missing/cross-org authority.
  const absent = { organizationId: org, userId: randomUUID() },
    foreign = { organizationId: randomUUID(), userId: user };
  for (const denied of [absent, foreign]) {
    assert.equal(await readMonthResults(db, denied, f.month), null);
    assert.deepEqual(await runResidualMutation(db, denied, linkCommand), {
      ok: false,
      error: "denied",
    });
  }
  await db.query(
    `update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2`,
    [org, user],
  );
  assert.equal(await readMonthResults(db, actor, f.month), null);
  assert.deepEqual(await runResidualMutation(db, actor, linkCommand), {
    ok: false,
    error: "denied",
  });
  await db.query(
    `update organization_memberships set status='active' where organization_id=$1 and user_id=$2`,
    [org, user],
  );
  r = await result();
  const stale = await cmd(missing.id, "exclude_allocation");
  await db.query(
    `update merchants set intake_risk_tier='low',operational_revision=operational_revision+1 where id=$1`,
    [f.merchant],
  );
  assert.deepEqual(await runResidualMutation(db, actor, stale), {
    ok: false,
    error: "conflict",
  });
  assert.equal((await result()).current, false);
  await ok(await cmd(missing.id, "exclude_allocation"));
  const zero = (await result()).evidence.find(
    (l) => l.identifier === "000955ZERO",
  )!;
  await ok(await cmd(zero.id, "exclude_allocation"));
  r = await result();
  for (const s of r.sources.filter(
    (s) => s.role === "revenue" && s.disposition === "awaiting",
  )) {
    const fresh = await result();
    await ok({
      operation: "setSourceDisposition",
      requestId: randomUUID(),
      revisionId: f.revisionId,
      expectedGeneration: fresh.generation,
      sourceId: s.id,
      excluded: true,
      reason: "Not expected in synthetic month",
    });
  }
  r = await recalc();
  assert.equal(r.readiness.ready, true);
  assert.equal(r.readiness.partial, true);
  assert.ok(r.package);
  assert.ok(r.history.some((h) => h.input.requestId === linkCommand.requestId));
  const recipientRows = (
    await db.query(
      `select payee_id,rounded_cents::text from residual_recipient_results where revision_id=$1`,
      [f.revisionId],
    )
  ).rows;
  for (const row of recipientRows)
    assert.equal(
      r.recipients.find((p) => p.payeeId === row.payee_id)?.roundedCents,
      row.rounded_cents,
    );
  assert.deepEqual(
    (
      await db.query(
        `select * from residual_contributions where revision_id=$1 order by id`,
        [f.revisionId],
      )
    ).rows,
    original,
  );
  return {
    ...f,
    checks: [
      "allocation exclusion retains known revenue and unavailable earnings",
      "revenue exclusion removes included amount independently",
      "month-only signed amount preserves allocation issue and original precision",
      "persistent link actual commit-loss replay creates one account",
      "stale generation and changed retry rejected",
      "actual rollback after decision deletion restores state",
      "missing, cross-org and revoked Admin deny read/write/replay",
      "dependency change fences stale command",
      "reasoned source exclusions reuse941; ready remains Partial",
      "coherent package uses actual persisted recipient cents; all original contributions unchanged",
    ],
  };
}
