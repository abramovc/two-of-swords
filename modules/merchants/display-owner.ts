import { uuid } from "./accounts";
export type DisplayOwnerChoice =
  | { kind: "partner" | "user"; id: string }
  | { kind: "company" | "unassigned"; id: null };
export type DisplayOwnerAssignment = {
  operation: "setDisplayOwner";
  requestId: string;
  merchantId: string;
  owner: DisplayOwnerChoice;
  expectedRevision: number;
  expected: {
    kind: string | null;
    partnerId: string | null;
    userId: string | null;
  };
  reason: string;
};
export function validDisplayOwner(i: DisplayOwnerAssignment) {
  return (
    !!i &&
    uuid(i.requestId) &&
    uuid(i.merchantId) &&
    Number.isSafeInteger(i.expectedRevision) &&
    i.expectedRevision >= 0 &&
    !!i.owner &&
    (["partner", "user"].includes(i.owner.kind)
      ? uuid(i.owner.id)
      : ["company", "unassigned"].includes(i.owner.kind) &&
        i.owner.id === null) &&
    !!i.expected &&
    (i.expected.kind === null ||
      ["partner", "user", "company", "unassigned"].includes(i.expected.kind)) &&
    (i.expected.partnerId === null || uuid(i.expected.partnerId)) &&
    (i.expected.userId === null || uuid(i.expected.userId)) &&
    typeof i.reason === "string" &&
    !!i.reason.trim() &&
    i.reason.length <= 2000
  );
}
