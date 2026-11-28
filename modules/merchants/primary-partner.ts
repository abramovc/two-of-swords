import { uuid } from "./accounts";

export type PrimaryPartnerAssignment = {
  operation: "setPrimaryPartner";
  requestId: string;
  merchantId: string;
  partnerId: string | null;
  expectedPartnerId: string | null;
  expectedRevision: number;
  reason: string;
};

export function validPrimaryPartnerAssignment(input: PrimaryPartnerAssignment) {
  return !!input && uuid(input.requestId) && uuid(input.merchantId)
    && (input.partnerId === null || uuid(input.partnerId))
    && (input.expectedPartnerId === null || uuid(input.expectedPartnerId))
    && Number.isSafeInteger(input.expectedRevision) && input.expectedRevision >= 0
    && typeof input.reason === "string" && input.reason.trim().length > 0
    && input.reason.length <= 2000;
}
