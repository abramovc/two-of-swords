import { Lock } from "lucide-react";
import type { ReactNode } from "react";

import { PublicFormHeader } from "@/components/online-forms/public-form-header";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";

export type PublicDocumentUploadShellProps = {
  children: ReactNode;
  businessName?: string | null;
  publicContact?: PublicFormContact | null;
};

export function PublicDocumentUploadShell({
  children,
  businessName = null,
  publicContact = null,
}: PublicDocumentUploadShellProps) {
  const safeBusinessName = businessName?.trim();

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8]">
      <PublicFormHeader
        alwaysShowTrustLabel
        publicContact={publicContact}
        trustLabel="Secure document upload"
      />

      <main className="flex-1">
        <div className="mx-auto w-full max-w-[860px] px-4 py-7 sm:px-8 sm:py-10">
          {children}
        </div>
      </main>

      <footer className="border-t border-[#E6EAEF] bg-white">
        <div className="mx-auto flex w-full max-w-[860px] flex-col items-center justify-between gap-2 px-5 py-4 sm:flex-row sm:px-8">
          <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#7A8696]">
            <Lock className="size-3.5 shrink-0" strokeWidth={2} />
            <span className="break-words [overflow-wrap:anywhere]">
              {safeBusinessName
                ? `Shared securely with ${safeBusinessName}. `
                : null}
              Your documents are encrypted in transit.
            </span>
          </div>
          <div className="flex items-center gap-3 text-[12px] text-[#7A8696]">
            <a href="/privacy" className="transition-colors hover:text-[#536170]">
              Privacy
            </a>
            <span aria-hidden>·</span>
            <a href="/terms" className="transition-colors hover:text-[#536170]">
              Terms
            </a>
            <span aria-hidden>·</span>
            <span className="text-[#94A3B8]">Powered by Two of Swords</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
