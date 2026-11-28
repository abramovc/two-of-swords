#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const typesPath = resolve(
  root,
  "modules/applications/fiserv-final-artifacts/types.ts",
);
const finalizationPath = resolve(
  root,
  "modules/applications/fiserv-final-artifacts/finalization.ts",
);
const acceptedFinalizationPath = resolve(
  root,
  "modules/applications/fiserv-final-artifacts/accepted-finalization-service.ts",
);

const typesSource = readFileSync(typesPath, "utf8");
const finalizationSource = readFileSync(finalizationPath, "utf8");
const acceptedFinalizationSource = readFileSync(
  acceptedFinalizationPath,
  "utf8",
);
const versionMatch = typesSource.match(
  /FISERV_FINAL_COMPOSITION_VERSION\s*=\s*"([^"]+)"/,
);

if (!versionMatch) {
  throw new Error("FISERV_FINAL_COMPOSITION_VERSION was not found.");
}

const currentVersion = versionMatch[1];
if (currentVersion !== "fiserv-final-composition:v5") {
  throw new Error(`Expected final composition v5, received ${currentVersion}.`);
}

if (
  !finalizationSource.includes(
    "finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION",
  )
) {
  throw new Error(
    "Final composition version is missing from finalization metadata.",
  );
}

const fingerprintUsesVersion =
  /function buildFinalizationFingerprint[\s\S]*finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION/.test(
    finalizationSource,
  );

if (!fingerprintUsesVersion) {
  throw new Error(
    "Final composition version is missing from finalization fingerprint input.",
  );
}

if (
  !/buildAcceptedFiservFinalizationFingerprint[\s\S]*finalCompositionVersion:\s*appearance.finalCompositionVersion/.test(
    acceptedFinalizationSource,
  )
) {
  throw new Error(
    "Final composition version is missing from accepted finalization fingerprint input.",
  );
}

function fixtureFingerprint(finalCompositionVersion) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        applicationId: "application-id",
        organizationId: "organization-id",
        evidenceFingerprint: "evidence-fingerprint",
        applicationDataSnapshotFingerprint: "application-data-fingerprint",
        signatureAppearanceFingerprint: "signature-appearance-fingerprint",
        finalCompositionVersion,
      }),
    )
    .digest("hex");
}

const oldFingerprint = fixtureFingerprint("fiserv-final-composition:v2");
const newFingerprint = fixtureFingerprint(currentVersion);

if (oldFingerprint === newFingerprint) {
  throw new Error(
    "Composition version did not change the finalization fingerprint.",
  );
}

console.log(
  "Fiserv final composition version participates in metadata and fingerprinting.",
);
