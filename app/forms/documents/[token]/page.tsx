import type { Metadata } from "next";

import { PublicDocumentUploadExperience } from "@/components/online-forms/public-document-upload-experience";
import { PublicDocumentUploadShell } from "@/components/online-forms/public-document-upload-shell";
import {
  PublicDocumentUploadView,
  type PublicDocumentUploadRequest,
} from "@/components/online-forms/public-document-upload-view";
import { resolveDocumentPublicUploadLinkByToken } from "@/modules/online-forms/document-public-upload-links";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Upload requested documents · Two of Swords",
  description: "Securely upload requested documents through Two of Swords.",
};

type PublicDocumentUploadPageProps = {
  params: Promise<{
    token: string;
  }>;
};

const acceptedFormatsLabel = "PDF, JPG, PNG, HEIC, or HEIF (max 10MB)";

function withAcceptedFormats(documents: PublicDocumentUploadRequest[]) {
  return documents.map((document) => ({
    ...document,
    acceptedFormatsLabel:
      document.acceptedFormatsLabel ?? acceptedFormatsLabel,
  }));
}

export default async function PublicDocumentUploadPage({
  params,
}: PublicDocumentUploadPageProps) {
  const { token } = await params;
  const resolved = await resolveDocumentPublicUploadLinkByToken({
    token,
    markOpened: true,
  });

  if (resolved.state === "invalid") {
    return (
      <PublicDocumentUploadShell>
        <PublicDocumentUploadView
          state="invalid"
          invalidTitle="This link is not valid"
          invalidMessage="This link is no longer available. Contact the person who sent it for help."
        />
      </PublicDocumentUploadShell>
    );
  }

  if (resolved.state === "expired") {
    return (
      <PublicDocumentUploadShell>
        <PublicDocumentUploadView
          state="expired"
          requestTitle={resolved.public.requestTitle}
          expiredTitle={resolved.public.expiredTitle}
          expiredMessage={resolved.public.expiredMessage}
        />
      </PublicDocumentUploadShell>
    );
  }

  const publicDocuments = withAcceptedFormats(resolved.public.documents);

  if (resolved.state === "submitted") {
    return (
      <PublicDocumentUploadShell
        businessName={resolved.public.businessName}
        publicContact={resolved.public.publicContact}
      >
        <PublicDocumentUploadView
          state="submitted"
          businessName={resolved.public.businessName}
          requestedByLabel={resolved.public.contactName}
          documents={publicDocuments}
        />
      </PublicDocumentUploadShell>
    );
  }

  return (
    <PublicDocumentUploadShell
      businessName={resolved.public.businessName}
      publicContact={resolved.public.publicContact}
    >
      <PublicDocumentUploadExperience
        businessName={resolved.public.businessName}
        contactName={resolved.public.contactName}
        requestTitle={resolved.public.requestTitle}
        requestMessage={resolved.public.requestMessage}
        requestedByLabel={resolved.public.contactName}
        dueLabel={resolved.public.dueLabel}
        documents={publicDocuments}
      />
    </PublicDocumentUploadShell>
  );
}
