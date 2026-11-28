import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  formatFiservVisibleSignedDate,
} from "../../modules/applications/fiserv-final-artifacts/signed-date.ts";

function assertCrossArtifactInvariant({ completedAt, timezone, expectedDate, expectedRule }) {
  const formatted = formatFiservVisibleSignedDate({ completedAt, timezone });

  assert.equal(formatted.date, expectedDate, "PDF composition should use the shared date");
  assert.equal(
    formatted.displayRule,
    expectedRule,
    "Certificate generation should use the shared display rule",
  );
}

test("formats signed date in evidence timezone across a UTC date boundary", () => {
  assertCrossArtifactInvariant({
    completedAt: new Date("2026-07-12T06:30:00.000Z"),
    timezone: "America/Phoenix",
    expectedDate: "2026-07-11",
    expectedRule: "evidence timezone: America/Phoenix",
  });
});

test("keeps same-date timestamps stable when local and UTC dates match", () => {
  assertCrossArtifactInvariant({
    completedAt: new Date("2026-07-12T18:30:00.000Z"),
    timezone: "America/Phoenix",
    expectedDate: "2026-07-12",
    expectedRule: "evidence timezone: America/Phoenix",
  });
});

test("uses UTC fallback for invalid timezone strings", () => {
  assertCrossArtifactInvariant({
    completedAt: new Date("2026-07-12T06:30:00.000Z"),
    timezone: "Not/A_Timezone",
    expectedDate: "2026-07-12",
    expectedRule: "UTC fallback",
  });
});

test("uses UTC fallback for missing timezone values", () => {
  assertCrossArtifactInvariant({
    completedAt: new Date("2026-07-12T06:30:00.000Z"),
    timezone: "",
    expectedDate: "2026-07-12",
    expectedRule: "UTC fallback",
  });
});

test("PDF composition and certificate payload use the shared formatter", () => {
  const pdfComposition = readFileSync(
    new URL("../../modules/applications/fiserv-final-artifacts/pdf-composition.ts", import.meta.url),
    "utf8",
  );
  const certificate = readFileSync(
    new URL("../../modules/applications/fiserv-final-artifacts/certificate.ts", import.meta.url),
    "utf8",
  );

  assert.match(pdfComposition, /formatFiservVisibleSignedDate/);
  assert.match(certificate, /formatFiservVisibleSignedDate/);
  assert.match(certificate, /visibleSignedDate\.date/);
  assert.match(certificate, /visibleSignedDate\.displayRule/);
});
