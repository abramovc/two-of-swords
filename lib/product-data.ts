export type ProductKey = "pp" | "ach" | "capital" | "fx" | "card" | "inv";

export type ProductMeta = {
  key: ProductKey;
  short: string;
  name: string;
  hint: string;
  chipClass: string;
};

export const PRODUCTS: Record<ProductKey, ProductMeta> = {
  pp: {
    key: "pp",
    short: "PP",
    name: "Payment Processing",
    hint: "Card & payment acceptance",
    chipClass: "bg-[#EAF6F4] text-[#0F766E] border-[#CDE6E1]"
  },
  ach: {
    key: "ach",
    short: "ACH",
    name: "ACH",
    hint: "Bank transfers & eCheck",
    chipClass: "bg-[#EEF2FB] text-[#3A5699] border-[#D6DFF1]"
  },
  capital: {
    key: "capital",
    short: "$",
    name: "Business Capital",
    hint: "Working capital & advances",
    chipClass: "bg-[#FAF2E2] text-[#946215] border-[#EEDFBF]"
  },
  fx: {
    key: "fx",
    short: "FX",
    name: "International Payments",
    hint: "Cross-border payments",
    chipClass: "bg-[#EEF0F8] text-[#454F7C] border-[#D7DDEC]"
  },
  card: {
    key: "card",
    short: "CARD",
    name: "Card Issuing",
    hint: "Issue branded cards",
    chipClass: "bg-[#EFF2F5] text-[#54637A] border-[#DEE4EC]"
  },
  inv: {
    key: "inv",
    short: "INV",
    name: "Invoicing",
    hint: "Billing & invoicing",
    chipClass: "bg-[#F3F1ED] text-[#6A6157] border-[#E5E0D8]"
  }
};

export const PRODUCT_ORDER: ProductKey[] = ["pp", "ach", "capital", "fx", "card", "inv"];

export const PRODUCT_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "All", label: "All products" },
  ...PRODUCT_ORDER.map((key) => ({ value: key, label: PRODUCTS[key].name }))
];

export function getProductKeyForApplicationProductType(
  productType: string | null | undefined
): ProductKey | null {
  switch (productType) {
    case "payment_processing":
      return "pp";
    case "ach":
      return "ach";
    case "business_capital":
      return "capital";
    case "international_payments":
      return "fx";
    case "card_issuing":
      return "card";
    case "invoicing":
      return "inv";
    default:
      return null;
  }
}
