// Presentation types only; credential identities and status remain the runtime DTO.
export type Confirmation = {kind: "revoke" | "replace"; attemptId: string} | null;
export type Operation = {kind: "issue" | "revoke" | "check"; attemptId: string; predecessorKeyId?: string} | null;
export type NoticeKind = "interrupted" | "delivery-review" | "review" | "revoke-review" | "refresh-failed" | "revoked" | "checked";
export type Secret = {name?: string | null; value: string; keyId?: string | null; predecessorKeyId?: string | null};
const FORMAT = new Intl.DateTimeFormat("en-US", {month: "short", day: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC"});
export const formatCreated = (iso: string) => `${FORMAT.format(new Date(iso))} UTC`;
