import assert from "node:assert/strict";

import { selectVerifiedCompanyEmailCodeFactor } from "../../lib/auth/company-email-code-factor";

const companyEmail = {
  emailAddress: "operator@company.example",
  id: "email_company",
  verification: { status: "verified" },
};

const selected = selectVerifiedCompanyEmailCodeFactor({
  emailAddresses: [
    companyEmail,
    {
      emailAddress: "operator@personal.example",
      id: "email_personal",
      verification: { status: "verified" },
    },
  ],
  expectedCompanyEmail: " OPERATOR@COMPANY.EXAMPLE ",
  supportedFirstFactors: [
    { strategy: "password" },
    { strategy: "email_code", emailAddressId: "email_personal" },
    { strategy: "email_code", emailAddressId: "email_company" },
  ],
});

assert.deepEqual(selected, {
  strategy: "email_code",
  emailAddressId: "email_company",
});

assert.equal(
  selectVerifiedCompanyEmailCodeFactor({
    emailAddresses: [companyEmail],
    expectedCompanyEmail: "missing@company.example",
    supportedFirstFactors: [
      { strategy: "email_code", emailAddressId: "email_company" },
    ],
  }),
  null,
);

assert.equal(
  selectVerifiedCompanyEmailCodeFactor({
    emailAddresses: [
      {
        ...companyEmail,
        verification: { status: "unverified" },
      },
    ],
    expectedCompanyEmail: companyEmail.emailAddress,
    supportedFirstFactors: [
      { strategy: "email_code", emailAddressId: "email_company" },
    ],
  }),
  null,
);

assert.equal(
  selectVerifiedCompanyEmailCodeFactor({
    emailAddresses: [companyEmail],
    expectedCompanyEmail: companyEmail.emailAddress,
    supportedFirstFactors: [
      { strategy: "password" },
      { strategy: "phone_code" },
      { strategy: "email_code", emailAddressId: "email_other" },
    ],
  }),
  null,
);

console.log("Verified company-email factor selection: passed");
