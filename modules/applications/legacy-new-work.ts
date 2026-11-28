import "server-only";

// Denied action entry points reject stale/direct calls without creating legacy work.
export function rejectLegacyNewWork(): never {
  throw new Error("New work starts from Applications or Online Forms.");
}
