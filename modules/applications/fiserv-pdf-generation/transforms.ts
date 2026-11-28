import type { FiservPdfCanonicalValue } from "./types";

function hasValue(value: FiservPdfCanonicalValue): value is string | number | boolean {
  return value !== null && value !== undefined && String(value).trim().length > 0;
}

function digits(value: FiservPdfCanonicalValue) {
  return hasValue(value) ? String(value).replace(/\D/g, "") : "";
}

function decimalParts(value: FiservPdfCanonicalValue) {
  if (!hasValue(value)) return null;
  const normalized = String(value).trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) throw new Error("Invalid decimal value.");
  return { whole: match[1], fraction: match[2] ?? "" };
}

function scaledInteger(value: FiservPdfCanonicalValue, scale: number) {
  const parts = decimalParts(value);
  if (!parts) return null;
  const padded = `${parts.fraction}${"0".repeat(scale + 1)}`;
  const retained = padded.slice(0, scale);
  const roundDigit = padded[scale] ?? "0";
  let result = BigInt(`${parts.whole}${retained}` || "0");
  if (roundDigit >= "5") result += BigInt(1);
  return result;
}

function formatScaledInteger(value: bigint, scale: number) {
  const raw = value.toString().padStart(scale + 1, "0");
  if (scale === 0) return raw;
  return `${raw.slice(0, -scale)}.${raw.slice(-scale)}`;
}

export function formatFiservCurrency(value: FiservPdfCanonicalValue) {
  const amount = scaledInteger(value, 2);
  return amount === null ? "" : formatScaledInteger(amount, 2);
}

export function annualizeFiservCurrency(value: FiservPdfCanonicalValue) {
  const monthly = scaledInteger(value, 2);
  return monthly === null ? "" : formatScaledInteger(monthly * BigInt(12), 2);
}

export function allocateFiservAnnualNetworkVolumes(
  monthlyValue: FiservPdfCanonicalValue,
) {
  const monthly = scaledInteger(monthlyValue, 2);
  if (monthly === null) {
    return { annual: "", mcVisa: "", discover: "", amex: "" };
  }
  const annual = monthly * BigInt(12);
  const roundedShare = (percent: bigint) =>
    (annual * percent + BigInt(50)) / BigInt(100);
  const discover = roundedShare(BigInt(5));
  const amex = roundedShare(BigInt(10));
  const mcVisa = annual - discover - amex;
  return {
    annual: formatScaledInteger(annual, 2),
    mcVisa: formatScaledInteger(mcVisa, 2),
    discover: formatScaledInteger(discover, 2),
    amex: formatScaledInteger(amex, 2),
  };
}

export function formatFiservPercentage(value: FiservPdfCanonicalValue) {
  const parts = decimalParts(value);
  if (!parts) return "";
  const whole = parts.whole.replace(/^0+(?=\d)/, "");
  const fraction = parts.fraction.replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function formatCurrency(value: FiservPdfCanonicalValue) {
  try {
    return formatFiservCurrency(value);
  } catch {
    throw new Error("Invalid currency value.");
  }
}

function formatPercentage(value: FiservPdfCanonicalValue) {
  try {
    return formatFiservPercentage(value);
  } catch {
    throw new Error("Invalid percentage value.");
  }
}

function formatDate(value: FiservPdfCanonicalValue) {
  if (!hasValue(value)) {
    return "";
  }
  const [year, month, day] = String(value).split("-");
  if (!year || !month || !day) {
    throw new Error("Invalid ISO date value.");
  }
  return `${month}/${day}/${year}`;
}

function formatMonthYear(value: FiservPdfCanonicalValue) {
  if (!hasValue(value)) {
    return "";
  }
  const [year, month] = String(value).split("-");
  if (!year || !month) {
    throw new Error("Invalid ISO date value.");
  }
  return `${month}/${year}`;
}

export function transformFiservPdfValue(
  transformId: string,
  value: FiservPdfCanonicalValue,
): string {
  switch (transformId) {
    case "phone": {
      const valueDigits = digits(value);
      if (valueDigits.length === 10) {
        return `${valueDigits.slice(0, 3)}-${valueDigits.slice(3, 6)}-${valueDigits.slice(6)}`;
      }
      return String(value ?? "");
    }
    case "ein_digits": {
      const valueDigits = digits(value);
      if (valueDigits.length === 9) {
        return `${valueDigits.slice(0, 2)}-${valueDigits.slice(2)}`;
      }
      return valueDigits;
    }
    case "ssn_digits": {
      const valueDigits = digits(value);
      if (valueDigits.length === 9) {
        return `${valueDigits.slice(0, 3)}-${valueDigits.slice(3, 5)}-${valueDigits.slice(5)}`;
      }
      return valueDigits;
    }
    case "date_iso_to_pdf_date":
      return formatDate(value);
    case "date_iso_to_month_year":
      return formatMonthYear(value);
    case "currency":
    case "pricing_currency":
      return formatCurrency(value);
    case "monthly_currency_to_annual_currency": {
      try {
        return annualizeFiservCurrency(value);
      } catch {
        throw new Error("Invalid monthly currency value.");
      }
    }
    case "percentage":
    case "pricing_percent":
    case "transaction_method_split":
      return formatPercentage(value);
    case "state_code":
      return String(value ?? "").trim().toUpperCase().slice(0, 2);
    case "zip":
    case "url":
    case "text":
    case "full_name":
    case "checkbox_yes":
      return String(value ?? "").trim();
    default:
      return String(value ?? "").trim();
  }
}

export function summarizeFiservPdfValue(
  value: FiservPdfCanonicalValue,
  sensitivity: string,
  generationMode: string = "recognizable_synthetic",
) {
  if (!hasValue(value)) {
    return null;
  }
  if (sensitivity === "protected") {
    if (generationMode === "application_draft") {
      return "protected value supplied";
    }

    const tail = digits(value).slice(-4);
    return tail
      ? `synthetic protected value supplied; ending ${tail}`
      : "synthetic protected value supplied";
  }
  return "present";
}
