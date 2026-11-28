import assert from "node:assert/strict";
import {
  validMerchantOperation,
  merchantWaitingLabel,
  type MerchantOperationInput,
} from "@/modules/merchants/operations";
import { runMerchantOperation } from "@/modules/merchants/operations-write";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
const org = "10000000-0000-4000-8000-000000000001";
const actor = "10000000-0000-4000-8000-000000000002";
const other = "10000000-0000-4000-8000-000000000003";
const input: MerchantOperationInput = {
  merchantId: "10000000-0000-4000-8000-000000000004",
  field: "status",
  value: "live",
  expectedRevision: 1,
};
assert.equal(validMerchantOperation({ ...input, value: "approved" }), false);
assert.equal(validMerchantOperation({ ...input, value: "closed" }), false);
assert.equal(
  validMerchantOperation({ ...input, value: "closed", reason: "Pricing" }),
  false,
);
assert.equal(
  validMerchantOperation({
    ...input,
    value: "closed",
    reason: "Compliance / risk",
  }),
  true,
);
assert.equal(validMerchantOperation({ ...input, reason: "Other" }), false);
for (const value of ["0", "1", "123", "0000123456", "1234567890", "000000000012", "123456789012345678901234567890", null]) {
  assert.equal(validMerchantOperation({ ...input, field: "mid", value }), true, `accept numeric MID ${value}`);
}
for (const value of ["", " ", "12 34", "12-34", "12.34", "abc", "123a", "１２３", "123\n"]) {
  assert.equal(validMerchantOperation({ ...input, field: "mid", value }), false, `reject nonnumeric MID ${JSON.stringify(value)}`);
}
assert.equal(
  validMerchantOperation({ ...input, field: "waitingOn", value: null }),
  true,
);
assert.equal(validMerchantOperation({ ...input, expectedRevision: -1 }), false);

type Scenario = {
  role?: string | null;
  targetActive?: boolean;
  owner?: string;
  revision?: number;
  value?: string | null;
  status?: string | null;
  origin?: "legacy" | "minimal";
  waitingKnown?: boolean;
  commitLoss?: boolean;
  failWrite?: boolean;
  missing?: boolean;
};
async function attempt(change = input, scenario: Scenario = {}) {
  const calls: { text: string; values?: unknown[] }[] = [];
  const database = {
    async query(text: string, values?: unknown[]) {
      calls.push({ text, values });
      if (text.includes("from organization_memberships"))
        return {
          rows:
            scenario.role === null
              ? []
              : [
                  { userId: actor, role: scenario.role ?? "admin" },
                  ...(scenario.targetActive
                    ? [{ userId: other, role: "member" }]
                    : []),
                ],
        };
      if (text.includes("from merchants"))
        return {
          rows: scenario.missing
            ? []
            : [
                {
                  value: scenario.value === undefined ? "boarding" : scenario.value,
                  status: scenario.status === undefined ? "boarding" : scenario.status,
                  origin: scenario.origin ?? "legacy",
                  waiting_known: scenario.waitingKnown ?? false,
                  reason: null,
                  owner: scenario.owner ?? actor,
                  assignee: null,
                  revision: scenario.revision ?? 1,
                },
              ],
        };
      if (text.startsWith("with changed") && scenario.failWrite)
        throw new Error("history unavailable");
      if (text === "commit" && scenario.commitLoss)
        throw new Error("response lost");
      return { rows: [] };
    },
  } as ApplicationPromotionDatabase;
  return {
    result: await runMerchantOperation(
      database,
      { organizationId: org, userId: actor },
      change,
    ),
    calls,
  };
}
async function main() {
  const complete = { ...input, field: "waitingOn" as const, value: null };
  const unknown = { value: null, origin: "minimal" as const };
  assert.equal(merchantWaitingLabel(null, "minimal", false), "Unavailable");
  assert.equal(merchantWaitingLabel(null, "minimal", true), "Complete");
  assert.equal(merchantWaitingLabel(null, "legacy", false), "Complete");
  assert.deepEqual((await attempt(complete, { ...unknown, status: null })).result,
    { ok: false, error: "invalid" }, "Status must be set first");
  const firstComplete = await attempt(complete, unknown);
  assert.deepEqual(firstComplete.result, { ok: true, changed: true });
  const firstAudit = firstComplete.calls.find(c => c.text.startsWith("with changed"))!;
  assert.equal(firstAudit.values![2], null, "explicit Complete stores null");
  assert.equal(firstAudit.values![6], null, "unknown-to-Complete audits null-to-null");
  assert.deepEqual((await attempt(complete, { ...unknown, revision: 2 })).result,
    { ok: false, error: "conflict" }, "first Complete still checks the revision");
  for (const scenario of [{ ...unknown, waitingKnown: true }, { value: null }]) {
    const unchanged = await attempt(complete, scenario);
    assert.deepEqual(unchanged.result, { ok: true, changed: false });
    assert.ok(!unchanged.calls.some(c => c.text.startsWith("with changed")));
  }

  for (const value of ["0", "0000123456", "1234567890", "000000000012", null]) {
    const saved = await attempt({ ...input, field: "mid", value }, { value: "000000000099" });
    assert.deepEqual(saved.result, { ok: true, changed: true });
    const values = saved.calls.find(call => call.text.startsWith("with changed"))!.values!;
    assert.equal(values[2], value, "MID is passed unchanged to storage/history");
    assert.equal(values[6], "000000000099", "History retains the previous exact string");
  }
  const changed = await attempt();
  assert.deepEqual(changed.result, { ok: true, changed: true });
  const write = changed.calls.find((c) => c.text.startsWith("with changed"))!;
  assert.ok(write.text.includes("insert into merchant_operational_history"));
  assert.deepEqual(write.values, [
    input.merchantId,
    org,
    "live",
    null,
    actor,
    "status",
    "boarding",
    null,
  ]);
  for (const scenario of [
    { role: null },
    { role: "member", owner: other },
    { missing: true },
  ]) {
    const denied = await attempt(input, scenario);
    assert.deepEqual(denied.result, { ok: false, error: "denied" });
    assert.ok(!denied.calls.some((c) => c.text.startsWith("with changed")));
  }
  assert.deepEqual((await attempt(input, { role: "member" })).result, {
    ok: true,
    changed: true,
  });
  const stale = await attempt(input, { revision: 2 });
  assert.deepEqual(stale.result, { ok: false, error: "conflict" });
  assert.ok(!stale.calls.some((c) => c.text.startsWith("with changed")));
  const replay = await attempt(input, { revision: 2, value: "live" });
  assert.deepEqual(replay.result, { ok: true, changed: false });
  assert.ok(!replay.calls.some((c) => c.text.startsWith("with changed")));
  for (const field of ["ownerUserId", "assigneeUserId"] as const) {
    const change = { ...input, field, value: other };
    assert.deepEqual(
      (await attempt(change, { role: "member", targetActive: true })).result,
      { ok: false, error: "denied" },
    );
    assert.deepEqual((await attempt(change)).result, {
      ok: false,
      error: "denied",
    });
    assert.deepEqual((await attempt(change, { targetActive: true })).result, {
      ok: true,
      changed: true,
    });
  }
  for (const scenario of [{ commitLoss: true }, { failWrite: true }]) {
    const uncertain = await attempt(input, scenario);
    assert.deepEqual(uncertain.result, { ok: false, error: "unconfirmed" });
    assert.equal(uncertain.calls.at(-1)?.text, "rollback");
  }
  console.log(
    "Merchant validation, active authority, Admin-only responsibility, revision/no-op and atomic history/failure contracts passed (transaction adapter, no database writes).",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
