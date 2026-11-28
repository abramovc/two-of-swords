import { getMerchantPublicForm, getMerchantPublicFormSession } from "@/modules/online-forms/public-form-presentation";
import { ensureReissuedPacketBrowserAccess } from "@/modules/online-forms/reissued-packet-access";
import { headers } from "next/headers";
import { CompleteStartOperation } from "@/components/online-forms/complete-start-operation";
import { redirect } from "next/navigation";
import { PublicFormShell } from "@/components/online-forms/public-form-shell";
import { PublicFormUnavailable } from "@/components/online-forms/public-form-unavailable";
import {
  extractUtmParams,
  getExplicitEmbedOrigin,
  serializeSearchParams,
  type SearchParamRecord,
} from "@/modules/online-forms/attribution";
import { getPacketCompletionContextKey } from "@/modules/online-forms/public-paths";
import {
  isApplicationDetailFullStandard,
  resolvePublicPacketCompletionSession,
} from "@/modules/online-forms/full-standard-public-application";
import { resolveFiservSignedReviewBaseRoute } from "@/modules/online-forms/fiserv-signed-review-base-route";
import {
  getActiveIndividualPacketCompletionLinkByToken,
  getCurrentPublicSubmissionBankSummaryForSlug,
  getCurrentPublicSubmissionDocumentSummariesForSlug,
  getCurrentPublicSubmissionOwnerIdentitySummariesForSlug,
  getCurrentPublicSubmissionRequestedDocumentPolicyPropsForSlug,
  getCurrentPublicSubmissionSessionForSlug,
  getSubmittedPacketSessionForApplication,
} from "@/modules/online-forms/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicPacketCompletionPageProps = {
  params: Promise<{
    token: string;
  }>;
  searchParams?: Promise<SearchParamRecord>;
};

function getLandingPageUrl({
  token,
  searchParams,
  requestHeaders
}: {
  token: string;
  searchParams: SearchParamRecord;
  requestHeaders: {
    get(name: string): string | null;
  };
}) {
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");
  const queryString = serializeSearchParams(searchParams);
  const path = `/forms/packet/${encodeURIComponent(token)}`;
  const pathWithQuery = queryString ? `${path}?${queryString}` : path;

  if (!host) {
    return pathWithQuery;
  }

  return `${protocol}://${host}${pathWithQuery}`;
}

function formatPacketTitle(snapshot: {
  sourceLabel: string;
  recipientSigner?: {
    firstName?: string | null;
    lastName?: string | null;
  };
}) {
  const recipientName = [
    snapshot.recipientSigner?.firstName,
    snapshot.recipientSigner?.lastName,
  ]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" ");

  return recipientName
    ? `${recipientName} merchant packet`
    : snapshot.sourceLabel === "Fiserv packet"
      ? "Full Standard Application packet"
      : snapshot.sourceLabel;
}

function getPacketStartEmail(snapshot: {
  recipientSigner?: {
    email?: string | null;
  };
}) {
  return snapshot.recipientSigner?.email?.trim() || null;
}

export default async function PublicPacketCompletionPage({
  params,
  searchParams
}: PublicPacketCompletionPageProps) {
  const { token } = await params;
  await ensureReissuedPacketBrowserAccess(token);
  const resolvedSearchParams = (await searchParams) ?? {};
  const link = await getActiveIndividualPacketCompletionLinkByToken({
    token,
    markOpened: true,
  });

  if (!link) {
    return <PublicFormUnavailable />;
  }

  const contextKey = getPacketCompletionContextKey(token);
  const requestHeaders = await headers();
  const referrer = requestHeaders.get("referer") ?? "";
  const landingPageUrl = getLandingPageUrl({
    token,
    searchParams: resolvedSearchParams,
    requestHeaders
  });
  const urlUtmParams = extractUtmParams(resolvedSearchParams);
  const embedOrigin = getExplicitEmbedOrigin(resolvedSearchParams) ?? "";
  const isApplicationDetailFullStandardLink =
    isApplicationDetailFullStandard({
      sourceType: "individual_packet",
      setupSnapshot: link.setupSnapshot,
    });
  const currentSession = await getCurrentPublicSubmissionSessionForSlug(
    contextKey,
  );
  let signedRouteSession: typeof currentSession = null;

  if (
    isApplicationDetailFullStandardLink &&
    link.setupSnapshot.signatureRequired === true &&
    currentSession
  ) {
    const routeDecision = await resolveFiservSignedReviewBaseRoute({
      routeToken: token,
      continueEditableIntake: () =>
        getCurrentPublicSubmissionSessionForSlug(contextKey),
    });

    if (routeDecision.kind === "redirect") {
      redirect(routeDecision.location);
    }

    if (!routeDecision.value || currentSession.status === "submitted") {
      return <PublicFormUnavailable />;
    }

    signedRouteSession = routeDecision.value;
  }

  const submittedPacketSession =
    link.applicationId && !(
      link.applicationDraftData?.fiservApplicationFieldContractVersion === 3 &&
      link.setupSnapshot.signatureRequired === false
    )
      ? await getSubmittedPacketSessionForApplication({
          organizationId: link.organizationId,
          individualPacketCompletionLinkId: link.id,
          applicationId: link.applicationId,
          excludeSessionId: currentSession?.id,
        })
      : null;
  const sessionSelection = resolvePublicPacketCompletionSession({
    sourceType: "individual_packet",
    setupSnapshot: link.setupSnapshot,
    currentSession,
    submittedSession: submittedPacketSession,
  });

  if (sessionSelection.unavailable) {
    return <PublicFormUnavailable />;
  }

  let effectiveSession = signedRouteSession ?? sessionSelection.effectiveSession;

  if (
    !signedRouteSession &&
    isApplicationDetailFullStandardLink &&
    currentSession &&
    effectiveSession?.status !== "submitted"
  ) {
    const refreshedCurrentSession =
      await getCurrentPublicSubmissionSessionForSlug(contextKey);

    if (!refreshedCurrentSession) {
      return <PublicFormUnavailable />;
    }

    effectiveSession = refreshedCurrentSession;
  }

  const showEmailSavedMessage =
    resolvedSearchParams.session === "email-captured" && effectiveSession !== null;
  const showBusinessSavedMessage =
    resolvedSearchParams.session === "business-saved" && effectiveSession !== null;
  const showOwnersSavedMessage =
    resolvedSearchParams.session === "owners-saved" && effectiveSession !== null;
  const showProcessingSavedMessage =
    resolvedSearchParams.session === "processing-saved" &&
    effectiveSession !== null;
  const showBankSavedMessage =
    resolvedSearchParams.session === "bank-saved" && effectiveSession !== null;
  const bankSummary = effectiveSession
    ? await getCurrentPublicSubmissionBankSummaryForSlug(contextKey)
    : null;
  const ownerIdentitySummaries = effectiveSession
    ? await getCurrentPublicSubmissionOwnerIdentitySummariesForSlug(contextKey)
    : [];
  const documentSummaries = effectiveSession
    ? await getCurrentPublicSubmissionDocumentSummariesForSlug(contextKey)
    : [];
  const requestedDocumentPolicy =
    await getCurrentPublicSubmissionRequestedDocumentPolicyPropsForSlug({
      slug: contextKey,
      fallbackPacketPackage: link.setupSnapshot.packetPackage,
    });

  return (
    <>
    {effectiveSession && link.setupSnapshot.applicationAccessContractVersion === 1 && link.setupSnapshot.sourceMetadata?.formSlug &&
      <CompleteStartOperation sourceSlug={link.setupSnapshot.sourceMetadata.formSlug} />}
    <PublicFormShell
      form={getMerchantPublicForm({
        slug: contextKey,
        name: link.setupSnapshot.sourceLabel,
        publicTitle: formatPacketTitle(link.setupSnapshot),
        productType: link.setupSnapshot.productType,
        packetPackage: link.setupSnapshot.packetPackage,
        pricingMode:
          link.pricingMode ?? link.setupSnapshot.pricing?.pricingMode ?? null,
        selectedPricingTemplateKey:
          link.selectedPricingTemplateKey ??
          link.setupSnapshot.pricing?.selectedPricingTemplateKey ??
          null,
        pricingData:
          link.pricingData ?? link.setupSnapshot.pricing?.pricingData ?? {},
        signatureRequired: link.setupSnapshot.signatureRequired,
        isApplicationDetailFullStandard:
          isApplicationDetailFullStandardLink,
        applicationReference: link.applicationExternalReference?.startsWith("application-start:") ? null : link.applicationExternalReference,
        publicContact: link.publicContact,
        initialStartEmail: getPacketStartEmail(link.setupSnapshot),
      })}
      currentSession={getMerchantPublicFormSession(effectiveSession)}
      showEmailSavedMessage={showEmailSavedMessage}
      showBusinessSavedMessage={showBusinessSavedMessage}
      showOwnersSavedMessage={showOwnersSavedMessage}
      showProcessingSavedMessage={showProcessingSavedMessage}
      showBankSavedMessage={showBankSavedMessage}
      bankSummary={bankSummary}
      ownerIdentitySummaries={ownerIdentitySummaries}
      documentSummaries={documentSummaries}
      requestedDocumentPolicy={requestedDocumentPolicy}
      utmParamsJson={JSON.stringify(urlUtmParams)}
      referrer={referrer}
      landingPageUrl={landingPageUrl}
      embedOrigin={embedOrigin}
    />
    </>
  );
}
