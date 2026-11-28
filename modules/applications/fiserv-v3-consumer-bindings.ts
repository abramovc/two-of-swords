import type {
  FiservV3ConsumerBinding,
  FiservV3ConsumerSurface,
} from "./fiserv-v3-consumer-conformance";
import type { FiservValueType } from "./fiserv-v2-field-contract";

/**
 * Explicit current-v3 consumer acceptance inventory. These are references, not
 * field definitions. The test checks these against real controls/projections,
 * production internal page/editors and signed read model, draft round trips,
 * mapping entries and actual adapter output. Internal protected participation is
 * a safe summary, including when ordinary fields are being edited.
 * Merchant target: step section + input name (protected identity uses input ID). Internal target: row fieldKey.
 * Review target: independent row or aggregate (its members each enroll here).
 * PDF/signing target: buildFiservCanonicalValues key, including source-selection
 * dependencies and metadata-only keys. Printed targets remain in the PDF contract.
 */
type ConsumerReference = readonly [
  fieldId: string,
  merchantControl: string,
  accepts: FiservValueType,
  boundary: "normal_packet_data" | "owner_identity" | "bank",
  reviewRowOrAggregate: string,
  artifactKeysOrDependencies: readonly string[],
];

// Keep the finite reference table legible as one field per line.
// prettier-ignore
const REFERENCES: readonly ConsumerReference[] = [
  ["business_legal_name","business:legalName","text","normal_packet_data","business_legal_name",["business.legalName","business.taxFilingName"]],
  ["business_dba","business:dba","text","normal_packet_data","business_dba",["business.merchantName"]],
  ["business_tax_id","business:taxId","ein","normal_packet_data","business_tax_id",["business.taxId","business.taxIdType.ein"]],
  ["business_start_date","business:businessStartDate","date","normal_packet_data","business_start_date",["business.startDate"]],
  ["business_industry","business:industry","select","normal_packet_data","business_industry",["business.industry"]],
  ["business_email","business:businessEmail","email","normal_packet_data","business_email",["business.email"]],
  ["business_phone","business:phone","phone","normal_packet_data","business_phone",["business.phone"]],
  ["business_website","business:website","url","normal_packet_data","business_website",["business.website"]],
  ["company_structure","business:companyStructure","select","normal_packet_data","company_structure",["business.companyStructure.sole","business.companyStructure.llc","business.companyStructure.partnership","business.companyStructure.nonprofit","business.companyStructure.publicCorporation","business.companyStructure.privateCorporation"]],
  ["state_filed","business:stateFiled","state","normal_packet_data","state_filed",["business.stateFiled"]],
  ["products_services_sold","business:productsServicesSold","text","normal_packet_data","products_services_sold",["business.productsServicesDescription"]],
  ["has_additional_owners_25_pct","business:hasAdditionalOwners25Pct","select","normal_packet_data","has_additional_owners_25_pct",["ownerMeta.hasAdditionalOwners25Percent"]],
  ["business_address","business:businessAddressStreet","text","normal_packet_data","business_address_aggregate",["business.address.street"]],
  ["business_city","business:businessAddressCity","text","normal_packet_data","business_address_aggregate",["business.address.city"]],
  ["business_state","business:businessAddressState","state","normal_packet_data","business_address_aggregate",["business.address.state"]],
  ["business_zip","business:businessAddressZip","zip","normal_packet_data","business_address_aggregate",["business.address.zip"]],
  ["legal_address_same_as_business","business:legalAddressSameAsBusiness","boolean","normal_packet_data","legal_address_aggregate",["business.legalAddress.sameAsBusiness"]],
  ["legal_address","business:legalAddressStreet","text","normal_packet_data","legal_address_aggregate",["business.billingAddress.street"]],
  ["legal_city","business:legalAddressCity","text","normal_packet_data","legal_address_aggregate",["business.billingAddress.city"]],
  ["legal_state","business:legalAddressState","state","normal_packet_data","legal_address_aggregate",["business.billingAddress.state"]],
  ["legal_zip","business:legalAddressZip","zip","normal_packet_data","legal_address_aggregate",["business.billingAddress.zip"]],
  ["billing_address_source","business:billingAddressSource","select","normal_packet_data","billing_address_source",["business.billingAddress.source","business.billingAddress.street","business.billingAddress.city","business.billingAddress.state","business.billingAddress.zip"]],
  ["owner_first_name","owner:firstName","text","normal_packet_data","owner_first_name",["owner[].firstName"]],
  ["owner_last_name","owner:lastName","text","normal_packet_data","owner_last_name",["owner[].lastName"]],
  ["owner_email","owner:email","email","normal_packet_data","owner_email",["owner[].email"]],
  ["owner_phone","owner:phone","phone","normal_packet_data","owner_phone",["owner[].phone"]],
  ["owner_home_address","owner:homeAddress","text","normal_packet_data","owner_home_address",["owner[].homeAddress.street"]],
  ["owner_home_city","owner:city","text","normal_packet_data","owner_home_address",["owner[].homeAddress.city"]],
  ["owner_home_state","owner:state","state","normal_packet_data","owner_home_address",["owner[].homeAddress.state"]],
  ["owner_home_zip","owner:zip","zip","normal_packet_data","owner_home_address",["owner[].homeAddress.zip"]],
  ["owner_title","owner:title","text","normal_packet_data","owner_title",["owner[].title"]],
  ["owner_ownership_pct","owner:ownershipPct","percent","normal_packet_data","owner_ownership_pct",["owner[].ownershipPercent"]],
  ["owner_date_of_birth","owner:ownerIdentityDateOfBirth","date","owner_identity","owner_date_of_birth",["owner[].dateOfBirth"]],
  ["owner_ssn","owner:ownerIdentitySsn","text","owner_identity","owner_ssn",["business.taxIdType.ssn","owner[].ssn"]],
  ["card_acceptance_method","processing:cardAcceptanceMethod","select","normal_packet_data","card_acceptance_method",["processing.transactionMethod.swiped","processing.transactionMethod.keyed","processing.transactionMethod.pos","processing.transactionMethod.mail","processing.transactionMethod.phone","processing.transactionMethod.internet"]],
  ["processing_average_ticket","processing:averageTicket","currency","normal_packet_data","processing_average_ticket",["processing.averageTicket"]],
  ["currently_processing_credit_cards","processing:currentlyProcessesCreditCards","boolean","normal_packet_data","currently_processing_credit_cards",["processing.currentProcessor"]],
  ["current_processor","processing:currentProcessor","text","normal_packet_data","current_processor",["processing.currentProcessor"]],
  ["gross_monthly_sales_volume","processing:grossMonthlySalesVolume","currency","normal_packet_data","gross_monthly_sales_volume",["processing.annualSales","processing.networkAnnualVolume.mcVisa","processing.networkAnnualVolume.discover","processing.networkAnnualVolume.amex"]],
  ["highest_ticket_amount","processing:highestTicketAmount","currency","normal_packet_data","highest_ticket_amount",["processing.highestTicketAmount"]],
  ["transaction_to_delivery_timeframe","processing:averageTransactionToDeliveryTimeframe","select","normal_packet_data","transaction_to_delivery_timeframe",["processing.fulfillment.zeroToSeven","processing.fulfillment.eightToFourteen","processing.fulfillment.fifteenToThirty","processing.fulfillment.thirtyOneToNinety"]],
  ["refund_policy_type","processing:refundPolicyType","select","normal_packet_data","refund_policy_type",["processing.refund.none","processing.refund.exchange","processing.refund.full"]],
  ["bank_name","bank:bankName","text","bank","bank_name",["bank.name"]],
  ["bank_account_type","bank:accountType","select","bank","bank_account_type",["bank.accountType"]],
  ["bank_routing_number","bank:routingNumber","routingNumber","bank","bank_routing_number",["bank.routingNumber"]],
  ["bank_account_number","bank:accountNumber","bankAccountNumber","bank","bank_account_number",["bank.accountNumber"]],
];

// Assertions for specialized enum adapters: changing options requires re-proof.
const ADAPTER_OPTIONS: Record<string, readonly string[]> = {
  company_structure: [
    "Sole Proprietor",
    "LLC",
    "Private Corporation",
    "Public Corporation",
    "Partnership",
    "Non-profit",
    "Association / Estate",
    "Medical / Legal Corporation",
  ],
  billing_address_source: ["business", "legal"],
  card_acceptance_method: [
    "in_person_only",
    "phone_or_manually_keyed_only",
    "online_ecommerce_only",
    "in_person_and_phone_or_manually_keyed",
  ],
  transaction_to_delivery_timeframe: [
    "0-7 days",
    "8-14 days",
    "15-30 days",
    "31+ days",
  ],
  refund_policy_type: [
    "No refunds",
    "Exchange only",
    "Store credit",
    "Refund within 30 days",
    "Other",
  ],
};

export const FISERV_V3_CONSUMER_BINDINGS: readonly FiservV3ConsumerBinding[] =
  REFERENCES.flatMap(([fieldId, control, accepts, boundary, review, keys]) => {
    const protectedValue = boundary !== "normal_packet_data";
    const condition = [
      "legal_address",
      "legal_city",
      "legal_state",
      "legal_zip",
      "billing_address_source",
    ].includes(fieldId)
      ? "legal_address_differs"
      : fieldId === "current_processor"
        ? "currently_processing"
        : "always";
    const targetBySurface: Record<FiservV3ConsumerSurface, readonly string[]> =
      {
        merchant: [control],
        internal: [fieldId],
        internal_edit: [fieldId],
        merchant_review: [review],
        signed_review: [review],
        pdf: keys,
        signing: protectedValue
          ? [
              ...keys,
              `protected:${fieldId === "owner_date_of_birth" ? "owner_0_date_of_birth" : fieldId === "owner_ssn" ? "owner_0_ssn" : fieldId}`,
            ]
          : keys,
      };
    return (
      Object.entries(targetBySurface) as [
        FiservV3ConsumerSurface,
        readonly string[],
      ][]
    ).map(([surface, targets]) => ({
      fieldId,
      surface,
      targets,
      accepts,
      unit: accepts === "currency" || accepts === "percent" ? accepts : null,
      options:
        surface === "pdf" || surface === "signing"
          ? ADAPTER_OPTIONS[fieldId]
          : undefined,
      condition,
      access: protectedValue
        ? [
            "internal",
            "internal_edit",
            "merchant_review",
            "signed_review",
          ].includes(surface)
          ? "safe_summary"
          : "protected_boundary"
        : "ordinary",
      ...(surface === "pdf" && fieldId === "has_additional_owners_25_pct"
        ? {
            targets: [],
            exclusion:
              "Additional-owner placement is deferred; no guarantor output.",
          }
        : {}),
    }));
  });
