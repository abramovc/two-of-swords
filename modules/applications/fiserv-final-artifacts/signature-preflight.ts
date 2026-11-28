import "server-only";

import {
  ALLURA_SIGNATURE_APPEARANCE_VERSION,
  FALLBACK_SIGNATURE_APPEARANCE_VERSION,
  signatureAppearanceProfile,
} from "./appearance-profile";
import { runFiservPythonHelper } from "./python";

export class FiservSignatureNotRenderableError extends Error {
  constructor() {
    super("The complete name cannot be rendered legibly in the signature area.");
    this.name = "FiservSignatureNotRenderableError";
  }
}

// The same pinned worker geometry selects before acceptance and renders after it.
// Store only the selected immutable version, never a current deployment default.
export async function selectFiservSignatureAppearance(text: string): Promise<string> {
  if (text.length > 512) throw new FiservSignatureNotRenderableError();
  const result = await runFiservPythonHelper({
    script: "scripts/fiserv-pdf/preflight-signature.py",
    payload: { schemaVersion: "fiserv-signature-preflight:v1", text },
    fallbackError: "Signature appearance verification failed.",
    maxRequestBytes: 4096,
    maxResponseBytes: 1024,
    responseContentType: "application/json",
  });
  if (!result.ok) throw new Error("Signature appearance verification failed.");
  const decision = JSON.parse(result.bytes.toString("utf8"));
  if (decision?.canRender === false) throw new FiservSignatureNotRenderableError();
  if (decision?.canRender !== true || ![
    ALLURA_SIGNATURE_APPEARANCE_VERSION, FALLBACK_SIGNATURE_APPEARANCE_VERSION,
  ].includes(decision.signatureAppearanceVersion)) {
    throw new Error("Invalid signature appearance verification.");
  }
  const profile = signatureAppearanceProfile(decision.signatureAppearanceVersion);
  if (profile.fontIdentity !== decision.fontIdentity) {
    throw new Error("Signature font verification failed.");
  }
  return decision.signatureAppearanceVersion;
}
