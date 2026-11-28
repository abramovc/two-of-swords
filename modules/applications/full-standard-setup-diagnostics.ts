const SAFE_DATABASE_CODES = new Set([
  "23503",
  "23505",
  "23514",
  "40001",
  "40P01",
  "55P03",
]);

const SAFE_DATABASE_CONSTRAINTS = new Set([
  "application_packet_setups_application_id_idx",
  "application_packet_setups_primary_signer_recipient_scope_fk",
  "application_packet_setups_configured_owner_count_check",
  "application_recipients_application_sort_order_idx",
  "application_recipients_id_application_organization_idx",
]);

export type SafeFullStandardSetupPersistenceDiagnostic = {
  errorClass: string;
  databaseCode?: string;
  databaseConstraint?: string;
};

export function getSafeFullStandardSetupPersistenceDiagnostic(
  error: unknown,
): SafeFullStandardSetupPersistenceDiagnostic {
  const candidateClass =
    error instanceof Error ? error.constructor.name : "UnknownError";
  const errorClass = /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(candidateClass)
    ? candidateClass
    : "UnknownError";
  const diagnostic: SafeFullStandardSetupPersistenceDiagnostic = { errorClass };
  const seen = new Set<unknown>();
  let current = error;

  for (let depth = 0; depth < 3; depth += 1) {
    if (!current || typeof current !== "object" || seen.has(current)) {
      break;
    }

    seen.add(current);
    const currentError = current as {
      cause?: unknown;
      code?: unknown;
      constraint?: unknown;
      constraint_name?: unknown;
    };

    if (
      !diagnostic.databaseCode &&
      typeof currentError.code === "string" &&
      SAFE_DATABASE_CODES.has(currentError.code)
    ) {
      diagnostic.databaseCode = currentError.code;
    }

    const constraint = currentError.constraint ?? currentError.constraint_name;
    if (
      !diagnostic.databaseConstraint &&
      typeof constraint === "string" &&
      SAFE_DATABASE_CONSTRAINTS.has(constraint)
    ) {
      diagnostic.databaseConstraint = constraint;
    }

    current = currentError.cause;
  }

  return diagnostic;
}
