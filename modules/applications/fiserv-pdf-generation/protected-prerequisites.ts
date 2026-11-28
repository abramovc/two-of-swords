import "server-only";

import { getPublicSubmissionBankAccountRawValues } from "@/modules/online-forms/bank-account-records";
import { getPublicSubmissionOwnerIdentityRawValue } from "@/modules/online-forms/owner-identity-records";

export type FiservProtectedPrerequisiteCode =
  | "PUBLIC_SESSION_MISSING"
  | "BANK_MISSING"
  | "BANK_UNREADABLE"
  | "BANK_INCOMPLETE"
  | "DOB_MISSING"
  | "DOB_UNREADABLE"
  | "SSN_MISSING"
  | "SSN_UNREADABLE"
  | "PROTECTED_DATA_CONFIG_UNAVAILABLE";

export type FiservProtectedPrerequisiteField = "bank" | "dob" | "ssn";

export type FiservProtectedPrerequisiteStatus =
  | "readable"
  | "missing"
  | "unreadable"
  | "incomplete";

export type FiservProtectedPrerequisiteIssue = {
  code: FiservProtectedPrerequisiteCode;
  field: FiservProtectedPrerequisiteField | "public_session" | "config";
  message: string;
  status: 400 | 503;
};

export type FiservProtectedPrerequisiteSafeStatus = {
  bank: FiservProtectedPrerequisiteStatus;
  dob: FiservProtectedPrerequisiteStatus;
  ssn: FiservProtectedPrerequisiteStatus;
  issues: FiservProtectedPrerequisiteIssue[];
  ready: boolean;
};

export type FiservProtectedDraftValues = {
  bank: {
    bankName: string;
    accountType: "checking" | "savings";
    routingNumber: string;
    accountNumber: string;
  };
  ownerDateOfBirth: string;
  ownerSsn: string;
};

export type FiservProtectedPrerequisiteResult = FiservProtectedPrerequisiteSafeStatus & {
  values: FiservProtectedDraftValues | null;
};

function isSensitiveConfigError(error: unknown) {
  return (
    error instanceof Error &&
    error.message.includes("FORM_SENSITIVE_DATA_KEY")
  );
}

function isBlank(value: string) {
  return value.trim().length === 0;
}

function makeIssue(
  code: FiservProtectedPrerequisiteCode,
  field: FiservProtectedPrerequisiteIssue["field"],
  message: string,
  status: 400 | 503 = 400,
): FiservProtectedPrerequisiteIssue {
  return {
    code,
    field,
    message,
    status,
  };
}

export function getPrimaryFiservProtectedPrerequisiteIssue(
  result: FiservProtectedPrerequisiteSafeStatus,
) {
  return result.issues[0] ?? null;
}

export function getSafeFiservProtectedPrerequisiteStatus(
  result: FiservProtectedPrerequisiteResult,
): FiservProtectedPrerequisiteSafeStatus {
  return {
    bank: result.bank,
    dob: result.dob,
    ssn: result.ssn,
    issues: result.issues,
    ready: result.ready,
  };
}

export async function loadFiservProtectedDraftPrerequisites({
  organizationId,
  publicSubmissionSessionId,
}: {
  organizationId: string;
  publicSubmissionSessionId: string | null | undefined;
}): Promise<FiservProtectedPrerequisiteResult> {
  if (!publicSubmissionSessionId) {
    const issue = makeIssue(
      "PUBLIC_SESSION_MISSING",
      "public_session",
      "A linked public submission session is required before protected Standard Application values can be read.",
    );

    return {
      bank: "missing",
      dob: "missing",
      ssn: "missing",
      issues: [issue],
      ready: false,
      values: null,
    };
  }

  const issues: FiservProtectedPrerequisiteIssue[] = [];
  let bank: FiservProtectedDraftValues["bank"] | null = null;
  let ownerDateOfBirth: string | null = null;
  let ownerSsn: string | null = null;
  let bankStatus: FiservProtectedPrerequisiteStatus = "missing";
  let dobStatus: FiservProtectedPrerequisiteStatus = "missing";
  let ssnStatus: FiservProtectedPrerequisiteStatus = "missing";

  try {
    bank = await getPublicSubmissionBankAccountRawValues({
      organizationId,
      publicSubmissionSessionId,
    });
    if (!bank) {
      issues.push(
        makeIssue(
          "BANK_MISSING",
          "bank",
          "Bank details are required before generating the Standard Application draft.",
        ),
      );
    } else if (
      isBlank(bank.bankName) ||
      isBlank(bank.routingNumber) ||
      isBlank(bank.accountNumber)
    ) {
      bankStatus = "incomplete";
      issues.push(
        makeIssue(
          "BANK_INCOMPLETE",
          "bank",
          "Saved Bank details are incomplete. Re-enter Bank details through the protected flow.",
        ),
      );
    } else {
      bankStatus = "readable";
    }
  } catch (error) {
    bankStatus = "unreadable";
    issues.push(
      isSensitiveConfigError(error)
        ? makeIssue(
            "PROTECTED_DATA_CONFIG_UNAVAILABLE",
            "config",
            "Protected data configuration is unavailable. Try again after environment configuration is restored.",
            503,
          )
        : makeIssue(
            "BANK_UNREADABLE",
            "bank",
            "Saved Bank details could not be read securely. Re-enter Bank details through the protected flow.",
          ),
    );
  }

  try {
    ownerDateOfBirth = await getPublicSubmissionOwnerIdentityRawValue({
      organizationId,
      publicSubmissionSessionId,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
    });
    if (!ownerDateOfBirth) {
      issues.push(
        makeIssue(
          "DOB_MISSING",
          "dob",
          "Owner date of birth is required before generating the Standard Application draft.",
        ),
      );
    } else {
      dobStatus = "readable";
    }
  } catch (error) {
    dobStatus = "unreadable";
    issues.push(
      isSensitiveConfigError(error)
        ? makeIssue(
            "PROTECTED_DATA_CONFIG_UNAVAILABLE",
            "config",
            "Protected data configuration is unavailable. Try again after environment configuration is restored.",
            503,
          )
        : makeIssue(
            "DOB_UNREADABLE",
            "dob",
            "Saved owner date of birth could not be read securely. Re-enter it through the protected flow.",
          ),
    );
  }

  try {
    ownerSsn = await getPublicSubmissionOwnerIdentityRawValue({
      organizationId,
      publicSubmissionSessionId,
      ownerIndex: 0,
      fieldKey: "ssn",
    });
    if (!ownerSsn) {
      issues.push(
        makeIssue(
          "SSN_MISSING",
          "ssn",
          "Owner SSN is required before generating the Standard Application draft.",
        ),
      );
    } else {
      ssnStatus = "readable";
    }
  } catch (error) {
    ssnStatus = "unreadable";
    issues.push(
      isSensitiveConfigError(error)
        ? makeIssue(
            "PROTECTED_DATA_CONFIG_UNAVAILABLE",
            "config",
            "Protected data configuration is unavailable. Try again after environment configuration is restored.",
            503,
          )
        : makeIssue(
            "SSN_UNREADABLE",
            "ssn",
            "Saved owner SSN could not be read securely. Re-enter it through the protected flow.",
          ),
    );
  }

  const ready =
    issues.length === 0 && Boolean(bank && ownerDateOfBirth && ownerSsn);

  return {
    bank: bankStatus,
    dob: dobStatus,
    ssn: ssnStatus,
    issues,
    ready,
    values:
      ready && bank && ownerDateOfBirth && ownerSsn
        ? {
            bank,
            ownerDateOfBirth,
            ownerSsn,
          }
        : null,
  };
}
