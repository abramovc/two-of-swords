type CompanyEmailAddress = {
  emailAddress: string;
  id: string;
  verification?: {
    status?: string | null;
  } | null;
};

type FirstFactor =
  | {
      emailAddressId: string;
      strategy: "email_code";
    }
  | {
      strategy: string;
    };

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function selectVerifiedCompanyEmailCodeFactor({
  emailAddresses,
  expectedCompanyEmail,
  supportedFirstFactors,
}: {
  emailAddresses: CompanyEmailAddress[];
  expectedCompanyEmail: string;
  supportedFirstFactors: FirstFactor[];
}) {
  const expectedEmailAddress = emailAddresses.find(
    (emailAddress) =>
      normalizeEmail(emailAddress.emailAddress) ===
        normalizeEmail(expectedCompanyEmail) &&
      emailAddress.verification?.status === "verified",
  );

  if (!expectedEmailAddress) {
    return null;
  }

  const factor = supportedFirstFactors.find(
    (candidate): candidate is Extract<FirstFactor, { strategy: "email_code" }> =>
      candidate.strategy === "email_code" &&
      "emailAddressId" in candidate &&
      candidate.emailAddressId === expectedEmailAddress.id,
  );

  return factor ?? null;
}
