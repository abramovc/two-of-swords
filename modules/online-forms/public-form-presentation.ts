import type { PublicFormShellProps } from "@/components/online-forms/public-form-shell";
import {
  getFiservPricingDataFromSnapshot,
  getMerchantFiservPricingData,
} from "./public-fiserv-pricing";

/** Project before JSX: Development RSC can serialize server-component props too. */
export function getMerchantPublicForm(
  form: PublicFormShellProps["form"],
): PublicFormShellProps["form"] {
  return {
    slug: form.slug,
    name: form.name,
    publicTitle: form.publicTitle,
    productType: form.productType,
    packetPackage: form.packetPackage,
    pricingMode: form.pricingMode,
    selectedPricingTemplateKey: form.selectedPricingTemplateKey,
    pricingData:
      form.packetPackage === "fiserv"
        ? getMerchantFiservPricingData(form.pricingData)
        : form.pricingData,
    signatureRequired: form.signatureRequired,
    isApplicationDetailFullStandard: form.isApplicationDetailFullStandard,
    applicationReference: form.applicationReference,
    publicContact: form.publicContact,
    initialStartEmail: form.initialStartEmail,
    canonicalOnlineEntry: form.canonicalOnlineEntry,
  };
}

export function getMerchantPublicFormSession(
  session: PublicFormShellProps["currentSession"],
): PublicFormShellProps["currentSession"] {
  if (!session) return null;
  const autosaveData = { ...session.autosaveData };
  // Ordinary answers/review and their stale-save authority remain unchanged.
  delete autosaveData.fiservSetup;
  const accepted = session.acceptedSubmission;
  return {
    status: session.status,
    email: session.email,
    firstName: session.firstName,
    lastName: session.lastName,
    submittedAt: session.submittedAt,
    autosaveData,
    // Only these snapshot fields participate in public routing/disclosure.
    formSnapshot: {
      fiservApplicationFieldContractVersion:
        session.formSnapshot.fiservApplicationFieldContractVersion,
      pricing: {
        pricingData: getMerchantFiservPricingData(
          getFiservPricingDataFromSnapshot(session.formSnapshot),
        ),
      },
    },
    applicationPricingData: getMerchantFiservPricingData(
      session.applicationPricingData,
    ),
    acceptedSubmission: accepted
      ? {
          id: accepted.id,
          applicationId: accepted.applicationId,
          submittedAt: accepted.submittedAt,
          actor: accepted.actor,
          actorSessionId: accepted.actorSessionId,
          firstName: accepted.firstName,
          lastName: accepted.lastName,
          email: accepted.email,
        }
      : accepted,
  };
}
