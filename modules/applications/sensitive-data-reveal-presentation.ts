import type { SensitiveDataRevealFailure } from "@/modules/applications/sensitive-data-reveal-contract";

export type SensitiveDataRevealFailurePresentation = {
  message: string;
  retryable: boolean;
  title: string;
};

export function getSensitiveDataRevealFailurePresentation(
  response: SensitiveDataRevealFailure
): SensitiveDataRevealFailurePresentation {
  switch (response.code) {
    case "not_authenticated":
      return {
        title: "Session ended",
        message: "Sign in again before revealing sensitive data.",
        retryable: false
      };
    case "not_authorized":
    case "application_ineligible":
      return {
        title: "Sensitive data is unavailable",
        message: "Sensitive data is not available for this Application.",
        retryable: false
      };
    case "protected_data_unavailable":
      return {
        title: "Sensitive data is unavailable",
        message:
          "We couldn’t securely access the saved sensitive data. Please contact an administrator if this continues.",
        retryable: false
      };
    case "invalid_request":
      return {
        title: "Reveal request is unavailable",
        message:
          "Refresh the page before trying to reveal sensitive data again.",
        retryable: false
      };
    case "service_unavailable":
      return {
        title: "Sensitive data is temporarily unavailable",
        message:
          "We couldn’t load the saved sensitive data. Try again in a moment.",
        retryable: true
      };
    case "fresh_auth_required":
      return {
        title: "Recent authentication is required",
        message: "Verify recent access before revealing sensitive data.",
        retryable: false
      };
    case "no_revealable_values":
      return { title: "", message: "", retryable: false };
  }
}
