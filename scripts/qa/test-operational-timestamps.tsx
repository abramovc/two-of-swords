import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import * as datetime from "@/lib/datetime";
import { ActivityLog } from "@/components/activity/activity-log";
import type { WorkspaceActivityRow } from "@/modules/activity/read-model";
import type { OperationalEmailViewModel } from "@/lib/email/operational";

const require = createRequire(import.meta.url);

// Execute the named production formatting/filter functions without invoking their
// database writers. This is focused semantic proof, not route or browser proof.
function functionsFrom(file: string, names: string[], globals: Record<string, unknown> = {}) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const functions = source.statements.filter((node) =>
    ts.isFunctionDeclaration(node) && node.name && names.includes(node.name.text),
  );
  assert.equal(functions.length, names.length);
  const js = ts.transpileModule(functions.map((node) => node.getText(source)).join("\n"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return runInNewContext(`${js}\n({${names.join(",")}})`, { ...datetime, DAY_MS: 86_400_000, Date, Intl, ...globals });
}

const activity = functionsFrom("components/activity/activity-log.tsx", [
  "keyOf", "dayKeyToTime", "fmtDay", "getDayLabel", "inDateWindow", "formatTimeShort",
]);
const signed = [
  functionsFrom("modules/online-forms/fiserv-signed-execution.ts", ["formatSignedAt"]),
  functionsFrom("modules/applications/fiserv-final-artifacts/completed-copy.ts", ["formatSignedAt"]),
];
const applicationEmail = functionsFrom("lib/email/application-submitted.ts", ["formatSubmittedAt"]);
const documentEmail = functionsFrom("lib/email/document-request-completed.ts", ["formatCompletedAt"]);
const dashboard = functionsFrom("components/dashboard/canonical-dashboard.tsx", ["formatDate", "formatEligibilityDate"]);

function row(id: string, occurredAt: string): WorkspaceActivityRow {
  return {
    id, occurredAt, actorKind: "internal", actorDisplay: "Synthetic Agent",
    activityLabel: id, recordKey: "application:synthetic", recordLabel: "Synthetic Application",
    destination: "/applications/synthetic", sourceType: "application_created", result: null,
  };
}

const asOf = "2026-09-01T08:00:00.000Z";
const items = [
  row("Yesterday event", "2026-09-01T06:59:59.999Z"),
  row("Today event", "2026-09-01T07:00:00.000Z"),
  row("Before seven days", "2026-08-26T06:59:59.999Z"),
  row("Seven day edge", "2026-08-26T07:00:00.000Z"),
  row("Before thirty days", "2026-08-03T06:59:59.999Z"),
  row("Thirty day edge", "2026-08-03T07:00:00.000Z"),
];
const originalItems = JSON.stringify(items);
const originalZone = process.env.TZ;
let firstMarkup: string | undefined;
try {
  for (const zone of ["UTC", "America/Phoenix", "America/New_York", "Asia/Tokyo"]) {
    process.env.TZ = zone;
    assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
    for (const [instant, day, label] of [
      ["2026-01-01T06:59:59.999Z", "2025-12-31", "Dec 31, 2025, 11:59 PM MST"],
      ["2026-01-01T07:00:00.000Z", "2026-01-01", "Jan 1, 2026, 12:00 AM MST"],
      ["2026-09-01T06:59:59.999Z", "2026-08-31", "Aug 31, 2026, 11:59 PM MST"],
      ["2026-09-01T07:00:00.000Z", "2026-09-01", "Sep 1, 2026, 12:00 AM MST"],
      ["2026-03-08T10:00:00.000Z", "2026-03-08", "Mar 8, 2026, 3:00 AM MST"],
      ["2026-11-01T09:00:00.000Z", "2026-11-01", "Nov 1, 2026, 2:00 AM MST"],
    ]) {
      const date = new Date(instant);
      assert.equal(datetime.operationalDayKey(date), day);
      assert.equal(datetime.formatOperationalTimestamp(date), label);
      assert.equal(date.toISOString(), instant, "Formatting must not mutate source dates.");
    }
    const compactInstant = new Date("2026-09-01T06:30:00.000Z");
    assert.equal(datetime.formatOperationalTimestamp(compactInstant, undefined, {
      includeZoneSuffix: false,
    }), "Aug 31, 2026, 11:30 PM");
    assert.equal(datetime.formatOperationalTimestamp(compactInstant, {
      month: "short", day: "numeric",
    }, { includeZoneSuffix: false }), "Aug 31");
    assert.equal(datetime.formatOperationalTimestamp(compactInstant, undefined, {}),
      "Aug 31, 2026, 11:30 PM MST");
    assert.equal(compactInstant.toISOString(), "2026-09-01T06:30:00.000Z");
    assert.equal(datetime.formatCompactOperationalTimestamp("2026-10-09T23:48:59Z"), "Oct 9, 4:48 PM");
    assert.equal(datetime.formatCompactOperationalTimestamp("2026-10-10T04:40:00Z"), "Oct 9, 9:40 PM");
    assert.equal(datetime.formatCompactOperationalTimestamp(compactInstant), "Aug 31, 11:30 PM");
    assert.equal(datetime.formatCompactOperationalTimestamp(compactInstant.getTime()), "Aug 31, 11:30 PM");
    assert.equal(datetime.formatCompactOperationalTimestamp(0), "Dec 31, 5:00 PM");
    for (const absent of [null, undefined, "", " ", "invalid", new Date(NaN), NaN, Infinity, {}, false]) {
      assert.equal(datetime.formatCompactOperationalTimestamp(absent), null);
    }
    assert.equal(compactInstant.toISOString(), "2026-09-01T06:30:00.000Z");
    assert.equal(datetime.formatCalendarDate("2026-09-01"), "Sep 1, 2026");
    assert.equal(datetime.formatCalendarDate("2024-02-29"), "Feb 29, 2024");
    assert.throws(() => datetime.formatCalendarDate("2026-02-29"), RangeError);
    assert.throws(() => datetime.formatCalendarDate(asOf), RangeError);

    const anchorKey = activity.keyOf(asOf);
    const membership = (preset: string, from = "", to = "") => items.filter((item) =>
      activity.inDateWindow({ anchorDay: activity.dayKeyToTime(anchorKey), item, preset, from, to }),
    ).map((item) => item.id);
    assert.deepEqual(membership("today"), ["Today event"]);
    assert.deepEqual(membership("7d"), ["Yesterday event", "Today event", "Seven day edge"]);
    assert.deepEqual(membership("30d"), items.filter((item) => item.id !== "Before thirty days").map((item) => item.id));
    assert.deepEqual(membership("custom", "2026-08-31", "2026-08-31"), ["Yesterday event"]);
    assert.equal(activity.getDayLabel(activity.keyOf(items[0].occurredAt), anchorKey), "Yesterday");
    assert.equal(activity.getDayLabel(activity.keyOf(items[1].occurredAt), anchorKey), "Today");
    assert.equal(activity.formatTimeShort({ anchorKey, asOf, occurredAt: items[0].occurredAt }), "11:59 PM MST");
    assert.equal(activity.formatTimeShort({ anchorKey, asOf, occurredAt: items[1].occurredAt }), "1h ago");
    assert.equal(activity.getDayLabel("2025-12-31", "2026-01-01"), "Yesterday");

    const markup = renderToStaticMarkup(createElement(ActivityLog, { asOf, items, isTruncated: false }));
    if (firstMarkup === undefined) firstMarkup = markup;
    else assert.equal(markup, firstMarkup, `Activity initial markup differs in ${zone}`);
    assert.match(markup, /Yesterday/);
    assert.match(markup, /Aug 31, 2026, 11:59 PM MST/);
    assert.doesNotMatch(markup, /Before thirty days/);
    assert.equal(JSON.stringify(items), originalItems);

    for (const formatter of signed) {
      assert.equal(formatter.formatSignedAt(new Date("2026-09-01T06:30:00.000Z"), "America/New_York"), "August 31, 2026 at 11:30 PM MST");
    }
    assert.throws(() => signed[0].formatSignedAt(new Date(asOf), "Invalid/Zone"));
    assert.equal(signed[1].formatSignedAt(new Date(asOf), "Invalid/Zone"), null);
    assert.equal(applicationEmail.formatSubmittedAt(new Date("2026-09-01T06:30:00Z")), "Aug 31, 2026, 11:30 PM MST");
    assert.equal(documentEmail.formatCompletedAt(new Date("2026-09-01T06:30:00Z")), "Aug 31, 2026, 11:30 PM MST");
    assert.equal(applicationEmail.formatSubmittedAt(new Date("invalid")), null);
    assert.equal(dashboard.formatDate("2026-09-01T06:30:00Z"), "Aug 31 MST");
    assert.equal(dashboard.formatEligibilityDate("2026-09-01T06:30:00Z"), "Aug 31, 2026 MST");
    for (const [now, day] of [["2026-01-01T06:59:59Z", "2025-12-31"], ["2026-01-01T07:00:00Z", "2026-01-01"]]) {
      class FixedDate extends Date {
        constructor() { super(now); }
      }
      const draft = functionsFrom("modules/applications/fiserv-pdf-generation/application-draft.ts", ["makeDraftFilename"], { Date: FixedDate });
      assert.equal(draft.makeDraftFilename({ merchantLegalName: "Synthetic" }), `fiserv-draft-synthetic-${day}.pdf`);
    }
  }
} finally {
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
}

// Render actual email content/templates without importing server-only delivery.
function emailModule(file: string, dependencies: Record<string, unknown> = {}) {
  const exports = {};
  const js = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(js, {
    exports,
    require(id: string) {
      if (["server-only", "@/lib/email/config", "@/lib/email/resend"].includes(id)) return {};
      return dependencies[id] ?? require(id);
    },
  });
  return exports;
}
const operational = emailModule("lib/email/operational.ts");
const dependencies = { "@/lib/email/operational": operational };
const { PanelOperationalEmail } = emailModule("lib/email/templates/panel-operational-email.tsx", dependencies) as typeof import("@/lib/email/templates/panel-operational-email");
const { renderOperationalEmailText } = emailModule("lib/email/templates/text.ts", dependencies) as typeof import("@/lib/email/templates/text");
for (const type of ["application_submitted", "document_request_completed"] as const) {
  const viewModel: OperationalEmailViewModel = {
    type, applicationId: "synthetic", reviewUrl: "https://example.test/applications/synthetic",
    eventAt: type === "application_submitted"
      ? applicationEmail.formatSubmittedAt(new Date("2026-09-01T06:30:00Z"))
      : documentEmail.formatCompletedAt(new Date("2026-09-01T06:30:00Z")),
    timeZoneLabel: "MST",
  };
  const html = renderToStaticMarkup(createElement(PanelOperationalEmail, { viewModel }));
  const text = renderOperationalEmailText(viewModel);
  for (const rendered of [html, text]) {
    assert.match(rendered, /Aug 31, 2026, 11:30 PM MST/);
    assert.doesNotMatch(rendered, /MST MST|UTC/);
  }
}
console.log("Operational timestamp, Activity membership/render, signed-label and email-render checks passed.");
