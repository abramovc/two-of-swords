export const FISERV_PDF_TRANSFORM_IDS = [
  "text",
  "phone",
  "state_code",
  "zip",
  "url",
  "ein_digits",
  "ssn_digits",
  "date_iso_to_pdf_date",
  "date_iso_to_month_year",
  "currency",
  "monthly_currency_to_annual_currency",
  "percentage",
  "full_name",
  "company_structure_pdf_option",
  "refund_policy_pdf_option",
  "fulfillment_timing_pdf_option",
  "transaction_method_split",
  "checkbox_yes",
  "radio_option",
  "pricing_currency",
  "pricing_percent",
  "metadata_only",
] as const;

export type FiservPdfTransformId = (typeof FISERV_PDF_TRANSFORM_IDS)[number];

export const FISERV_PDF_TRANSFORM_DESCRIPTIONS: Record<
  FiservPdfTransformId,
  string
> = {
  text: "Pass through normalized text.",
  phone: "Format the current phone value for the PDF target.",
  state_code: "Use the two-letter state code.",
  zip: "Use the normalized ZIP or ZIP+4 string.",
  url: "Use the normalized website URL.",
  ein_digits: "Use the normalized EIN digits in the PDF tax-ID format.",
  ssn_digits:
    "Use the protected SSN through a future artifact-generation accessor only.",
  date_iso_to_pdf_date: "Convert an ISO date string to the PDF date format.",
  date_iso_to_month_year: "Convert an ISO date string to month/year.",
  currency: "Format a currency amount for the PDF target.",
  monthly_currency_to_annual_currency:
    "Convert a monthly currency amount to an annual currency amount before formatting.",
  percentage: "Format a percentage value for the PDF target.",
  full_name: "Compose first and last name for a full-name destination.",
  company_structure_pdf_option:
    "Map the application company structure to the approved PDF company-type option.",
  refund_policy_pdf_option:
    "Map refund-policy answers to PDF options after product approval.",
  fulfillment_timing_pdf_option:
    "Map fulfillment timing to PDF options after product approval.",
  transaction_method_split:
    "Apply the approved four-source to six-target transaction allocation.",
  checkbox_yes: "Set a checkbox target when the canonical field is true.",
  radio_option: "Select the matching PDF radio option.",
  pricing_currency: "Format a pricing currency amount for the agreement or PDF target.",
  pricing_percent: "Format a pricing percentage for the agreement or PDF target.",
  metadata_only: "Carry contract metadata without retrieving or rendering a value.",
};

export function isFiservPdfTransformId(
  transformId: string,
): transformId is FiservPdfTransformId {
  return FISERV_PDF_TRANSFORM_IDS.includes(
    transformId as FiservPdfTransformId,
  );
}
