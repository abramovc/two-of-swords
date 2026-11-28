/** Bounded prepared-revenue contract. Not a user-configurable mapping system. */
export const STANDARD_ADAPTER = "residual-standard-v1";
export const STANDARD_FIELD = "Payline Residuals";
export const STANDARD_REVENUE_HEADERS = ["Payline Residual", STANDARD_FIELD] as const;
export const STANDARD_FORMATS = ["csv", "xlsx"] as const;
export const STANDARD_PIN = "payline-standard-v1";
export const STANDARD_COLUMNS = [
  "Provider",
  "Reporting Month",
  "Merchant Name",
  "Account ID",
  "External Identifier",
  STANDARD_FIELD,
  "Source File",
  "Source Sheet",
  "Source Row",
  "Source Revenue Field",
] as const;
export const STANDARD_DETAIL_COLUMNS = [
  "Volume",
  "Transactions",
  "Description",
  "Invoice Date",
  "Invoice Number",
  "Quantity",
  "Your Cost",
  "Resale Price",
  "Currency",
] as const;
export const STANDARD_SOURCES: Record<
  string,
  { fields: string[]; periods: string[] }
> = {
  choice: { fields: ["Net Residual"], periods: ["Source Period"] },
  nuvei: { fields: ["Agent Net"], periods: [] },
  "other-processors": { fields: ["Residual"], periods: ["Source Period", "Processor"] },
  cardconnect: { fields: ["Gross Commission"], periods: ["Source Period"] },
  ems: { fields: ["Res. Earned"], periods: [] },
  maverick: { fields: ["Total Net Revenue"], periods: ["Source Period"] },
  nexio: { fields: ["Gross Residual"], periods: ["Source Period"] },
  tsys: { fields: ["STW_total_residual"], periods: ["Source Period"] },
  authnet: {
    fields: ["Residual Amount"],
    periods: ["Collection Month", "Collection Year"],
  },
  nmi: {
    fields: ["Accrued Amount", "Amount"],
    periods: ["Period Start", "Period End", "Currency"],
  },
};
