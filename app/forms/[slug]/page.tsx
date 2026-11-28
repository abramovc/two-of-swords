import { getMerchantPublicForm } from "@/modules/online-forms/public-form-presentation";
import { headers } from "next/headers";
import { isCanonicalOnlineEntry } from "@/modules/online-forms/canonical-online-entry";
import { PublicFormShell } from "@/components/online-forms/public-form-shell";
import { PublicFormUnavailable } from "@/components/online-forms/public-form-unavailable";
import {
  extractUtmParams,
  getExplicitEmbedOrigin,
  serializeSearchParams,
  type SearchParamRecord,
} from "@/modules/online-forms/attribution";
import { getPublishedOnlineApplicationFormBySlug } from "@/modules/online-forms/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicFormPageProps = {
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<SearchParamRecord>;
};

function getLandingPageUrl({
  slug,
  searchParams,
  requestHeaders
}: {
  slug: string;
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
  const path = `/forms/${encodeURIComponent(slug)}`;
  const pathWithQuery = queryString ? `${path}?${queryString}` : path;

  if (!host) {
    return pathWithQuery;
  }

  return `${protocol}://${host}${pathWithQuery}`;
}

export default async function PublicOnlineFormPage({
  params,
  searchParams
}: PublicFormPageProps) {
  const { slug } = await params;
  const resolvedSearchParams = (await searchParams) ?? {};
  const form = await getPublishedOnlineApplicationFormBySlug(slug);

  if (!form || !isCanonicalOnlineEntry(form)) {
    return <PublicFormUnavailable />;
  }

  const requestHeaders = await headers();
  const referrer = requestHeaders.get("referer") ?? "";
  const landingPageUrl = getLandingPageUrl({
    slug,
    searchParams: resolvedSearchParams,
    requestHeaders
  });
  const urlUtmParams = extractUtmParams(resolvedSearchParams);
  const embedOrigin = getExplicitEmbedOrigin(resolvedSearchParams) ?? "";

  return (
    <PublicFormShell
      form={getMerchantPublicForm({ ...form, canonicalOnlineEntry: true })}
      currentSession={null}
      showEmailSavedMessage={false}
      showBusinessSavedMessage={false}
      showOwnersSavedMessage={false}
      showProcessingSavedMessage={false}
      showBankSavedMessage={false}
      bankSummary={null}
      ownerIdentitySummaries={[]}
      documentSummaries={[]}
      requestedDocumentPolicy={{ requestedDocuments: [], showRequestedDocuments: false }}
      utmParamsJson={JSON.stringify(urlUtmParams)}
      referrer={referrer}
      landingPageUrl={landingPageUrl}
      embedOrigin={embedOrigin}
    />
  );
}
