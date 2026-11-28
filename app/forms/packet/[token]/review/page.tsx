import {
  FiservSignedReviewJourney,
  FiservSignedReviewCompletion,
} from "@/components/online-forms/fiserv-signed-review-journey";
import { PublicFormHeader } from "@/components/online-forms/public-form-header";
import { PublicFormUnavailable } from "@/components/online-forms/public-form-unavailable";
import {
  continueFiservSignedReviewToSign,
  issueAndDownloadFiservCompletedCopy,
  submitFiservSignedExecution,
} from "@/modules/online-forms/fiserv-signed-review-actions";
import { getFiservSignedReviewPageState } from "@/modules/online-forms/fiserv-signed-review";
import { getActiveIndividualPacketCompletionLinkByToken } from "@/modules/online-forms/queries";
import { ensureReissuedPacketBrowserAccess } from "@/modules/online-forms/reissued-packet-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SignedReviewHandoffPageProps = {
  params: Promise<{ token: string }>;
};

export default async function SignedReviewHandoffPage({
  params,
}: SignedReviewHandoffPageProps) {
  const { token } = await params;
  await ensureReissuedPacketBrowserAccess(token, true);
  const state = await getFiservSignedReviewPageState(token);

  if (!state) {
    return <PublicFormUnavailable />;
  }

  if (state.kind === "submitted") {
    return (
      <div className="min-h-dvh bg-[#F4F6F8]">
        <PublicFormHeader
          alwaysShowTrustLabel
          publicContact={state.publicContact}
          trustLabel="Secure"
        />
        <FiservSignedReviewCompletion
          model={state.completion}
          signedCopyStatus={state.signedCopyStatus}
          downloadSignedCopyAction={issueAndDownloadFiservCompletedCopy.bind(
            null,
            token,
          )}
          publicContact={state.publicContact}
        />
      </div>
    );
  }

  const link = await getActiveIndividualPacketCompletionLinkByToken({ token });
  if (!link) {
    return <PublicFormUnavailable />;
  }

  if (state.kind === "ready_to_sign") {
    return (
      <div className="min-h-dvh bg-[#F4F6F8]">
        <PublicFormHeader
          alwaysShowTrustLabel
          publicContact={link.publicContact}
          trustLabel="Secure"
        />
        <FiservSignedReviewJourney
          token={token}
          model={state.readModel}
          continueAction={continueFiservSignedReviewToSign}
          signing={state.signing}
          submitSigningAction={submitFiservSignedExecution}
          publicContact={link.publicContact}
        />
      </div>
    );
  }

  const readModel = state.readModel;

  return (
    <div className="min-h-dvh bg-[#F4F6F8]">
      <PublicFormHeader
        alwaysShowTrustLabel
        publicContact={link.publicContact}
        trustLabel="Secure"
      />
      <FiservSignedReviewJourney
        token={token}
        model={readModel}
        continueAction={continueFiservSignedReviewToSign}
        publicContact={link.publicContact}
      />
    </div>
  );
}
