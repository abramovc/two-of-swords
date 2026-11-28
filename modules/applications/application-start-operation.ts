import "server-only";

import { createHash } from "node:crypto";

/** Creation receipt only; Resume and mutation guards never accept this value. */
export function applicationStartReference(operationId: string, scope: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      operationId,
    )
  ) {
    throw new Error("Invalid Application Start operation.");
  }
  return `application-start:${createHash("sha256").update(`${scope}:${operationId.toLowerCase()}`).digest("hex")}`;
}
