import { uuid } from "@/modules/merchants/accounts";
export type PartnerKind = "agent" | "referral";
export type Contact = {
  name: string;
  email: string | null;
  phone: string | null;
  businessName: string | null;
};
export type Rates = { low: string; moderate: string; high: string };
export type AgreementEvidence = {
  type: "Agreement" | "Amendment";
  signedOn: string;
  termIds: string[];
};
export type PartnerMutation =
  | ({
      operation: "createPartner";
      kind: PartnerKind;
      initialEffectiveMonth?: string;
      rates: Rates | null;
      referralRate?: string | null;
    } & Contact)
  | ({
      operation: "editPartner";
      payeeId: string;
      expectedStamp: string;
    } & Contact)
  | {
      operation: "linkPartnerUser";
      payeeId: string;
      expectedStamp: string;
      userId: string | null;
      reason: string;
    }
  | {
      operation: "extendPartnerAgreement";
      payeeId: string;
      expectedGeneration: number;
      firstTermVersionId: string;
      effectiveMonth: string;
      reason: string;
    }
  | {
      operation: "savePartnerTerms";
      payeeId: string;
      expectedGeneration: number;
      effectiveMonth: string;
      replacesTermVersionId: string | null;
      rates: Rates | null;
      rate: string | null;
      reason: string;
    }
  | {
      operation: "prepareAgreement";
      payeeId: string;
      evidence: AgreementEvidence;
      checksum: string;
      sizeBytes: string;
      filename: string;
    }
  | { operation: "commitAgreement"; artifactId: string }
  | { operation: "abandonAgreement"; artifactId: string }
  | { operation: "confirmAgreementCleanup"; artifactId: string };
export type PartnerInput = { requestId: string } & PartnerMutation;
export type PartnerFormInput = Exclude<
  PartnerInput,
  {
    operation:
      | "prepareAgreement"
      | "commitAgreement"
      | "abandonAgreement"
      | "confirmAgreementCleanup";
  }
>;
export const partnerOperations = [
  "createPartner",
  "editPartner",
  "linkPartnerUser",
  "savePartnerTerms",
  "extendPartnerAgreement",
  "prepareAgreement",
  "commitAgreement",
  "abandonAgreement",
  "confirmAgreementCleanup",
];
const text = (v: unknown, max = 200) =>
  typeof v === "string" && !!v.trim() && v.length <= max;
const nullable = (v: unknown) => v === null || text(v);
export const percent = (v: unknown): v is string =>
  typeof v === "string" &&
  /^(?:\d{1,3}(\.\d{1,18})?|\.\d{1,18})$/.test(v) &&
  (Number(v.split(".")[0]) < 100 ||
    (Number(v.split(".")[0]) === 100 && !/[1-9]/.test(v.split(".")[1] ?? "")));
export const validRates = (v: Rates | null) =>
  !!v && percent(v.low) && percent(v.moderate) && percent(v.high);
export function validEvidence(v: AgreementEvidence): boolean {
  return (
    !!v &&
    ["Agreement", "Amendment"].includes(v.type) &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.signedOn) &&
    !Number.isNaN(Date.parse(v.signedOn)) &&
    new Date(v.signedOn).toISOString().slice(0, 10) === v.signedOn &&
    Array.isArray(v.termIds) &&
    v.termIds.length <= 100 &&
    v.termIds.every(uuid) &&
    new Set(v.termIds).size === v.termIds.length
  );
}
export function validPartnerInput(v: PartnerInput): boolean {
  if (!v || !uuid(v.requestId)) return false;
  if (
    v.operation === "commitAgreement" ||
    v.operation === "abandonAgreement" ||
    v.operation === "confirmAgreementCleanup"
  )
    return uuid(v.artifactId);
  if (v.operation !== "createPartner" && !uuid(v.payeeId)) return false;
  if (v.operation === "prepareAgreement")
    return (
      validEvidence(v.evidence) &&
      /^[a-f0-9]{64}$/.test(v.checksum) &&
      /^[1-9]\d{0,8}$/.test(v.sizeBytes) &&
      text(v.filename, 120)
    );
  if (v.operation === "linkPartnerUser")
    return (
      text(v.expectedStamp, 80) &&
      (v.userId === null || uuid(v.userId)) &&
      text(v.reason, 2000)
    );
  if (v.operation === "extendPartnerAgreement")
    return (
      Number.isSafeInteger(v.expectedGeneration) &&
      v.expectedGeneration > 0 &&
      uuid(v.firstTermVersionId) &&
      /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v.effectiveMonth) &&
      text(v.reason, 2000)
    );
  if (v.operation === "savePartnerTerms")
    return (
      Number.isSafeInteger(v.expectedGeneration) &&
      v.expectedGeneration >= 0 &&
      /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v.effectiveMonth) &&
      (v.replacesTermVersionId === null || uuid(v.replacesTermVersionId)) &&
      text(v.reason, 2000) &&
      (validRates(v.rates) || percent(v.rate))
    );
  if (v.operation !== "createPartner" && v.operation !== "editPartner")
    return false;
  if (
    !text(v.name) ||
    !nullable(v.businessName) ||
    !nullable(v.phone) ||
    !(
      v.email === null ||
      (typeof v.email === "string" &&
        v.email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))
    )
  )
    return false;
  return v.operation === "editPartner"
    ? text(v.expectedStamp, 80)
    : !!v.email &&
        (v.initialEffectiveMonth === undefined ||
          /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v.initialEffectiveMonth)) &&
        ((v.kind === "agent" &&
          validRates(v.rates) &&
          v.referralRate == null) ||
          (v.kind === "referral" &&
            v.rates === null &&
            (v.referralRate == null || percent(v.referralRate))));
}
export type PartnerRow = Contact & {
  id: string;
  kind: PartnerKind;
  stamp: string;
  userId: string | null;
  access: string | null;
  merchantCount: number;
};
export type TermRow = {
  id: string;
  scheduleId: string;
  month: string;
  generation: number;
  low: string | null;
  moderate: string | null;
  high: string | null;
  rate: string | null;
  status: "Current" | "Scheduled" | "Past" | "Superseded" | "Cancelled";
  actor: string;
  reason: string;
  cancellationReason: string | null;
};
export type DocumentRow = {
  id: string;
  filename: string;
  evidence: AgreementEvidence;
  actor: string;
  status: string;
  own: boolean;
  requestId: string;
};
export type PartnerDetail = {
  partner: PartnerRow;
  admin: boolean;
  month: string;
  scheduleId: string | null;
  generation: number;
  terms: TermRow[];
  documents: DocumentRow[];
  candidates: { id: string; name: string; email: string }[];
  merchants: {
    canOpenMerchant: boolean;
    id: string;
    name: string;
    accounts: {
      id: string;
      provider: string;
      kind: string;
      identifier: string;
      namespace: string;
    }[];
  }[];
};

export function isPartnerMutation(v: { operation: string }): v is PartnerInput {
  return partnerOperations.includes(v.operation);
}
