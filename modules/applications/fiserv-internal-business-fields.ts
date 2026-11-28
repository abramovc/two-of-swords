/** Existing explicit internal Business editor groups; not a generated form. */
export const FISERV_INTERNAL_BUSINESS_FIELDS = {
  business: [
    "business_legal_name",
    "business_dba",
    "business_tax_id",
    "business_start_date",
    "business_industry",
    "business_email",
    "business_phone",
    "business_website",
    "company_structure",
    "state_filed",
    "products_services_sold",
    "has_additional_owners_25_pct",
  ],
  businessAddress: [
    "business_address",
    "business_city",
    "business_state",
    "business_zip",
  ],
  legalAddress: ["legal_address", "legal_city", "legal_state", "legal_zip"],
  addressControls: ["legal_address_same_as_business", "billing_address_source"],
} as const;
