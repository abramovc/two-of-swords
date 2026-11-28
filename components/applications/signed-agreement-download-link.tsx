"use client";

import React, { type ReactNode } from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";

import { cn } from "@/lib/utils";

export function SignedAgreementDownloadLink({
  href,
  children,
  className,
  presentation = "documents",
}: {
  href: string;
  children: ReactNode;
  className?: string;
  presentation?: "documents" | "application-detail";
}) {
  if (presentation === "application-detail") {
    return (
      <a
        href={href}
        className={cn(
          "group flex w-full items-center justify-between gap-3 py-2 text-left",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <FileText
            aria-hidden="true"
            className="size-4 shrink-0 text-[#94A3B8]"
            strokeWidth={1.8}
          />
          <span className="truncate text-[12.5px] font-medium text-[#172033]">
            {children}
          </span>
        </span>
        <Download
          aria-hidden="true"
          className="size-4 shrink-0 text-[#94A3B8] transition-colors group-hover:text-[#0F766E]"
          strokeWidth={1.9}
        />
      </a>
    );
  }

  return (
    <a
      href={href}
      className={cn(
        "group flex w-full min-w-0 items-center justify-between gap-3 rounded-[7px] px-2 py-1.5 text-left transition-colors hover:bg-[#FAFBFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/25",
        className
      )}
    >
      <span className="min-w-0 break-words text-[12px] font-medium text-[#536170] transition-colors group-hover:text-[#3B4A5C]">
        {children}
      </span>
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-transparent text-[#7A8696] transition-colors group-hover:border-[#E5EAF0] group-hover:bg-white group-hover:text-[#3B4A5C]">
        <Download aria-hidden="true" className="size-4" strokeWidth={1.9} />
      </span>
    </a>
  );
}

export type ApplicationDetailSignedAgreementState =
  | "not_finalized"
  | "preparing"
  | "failed"
  | "finalized";

function ApplicationDetailCardHead() {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#EEF2F6] px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldCheck
          aria-hidden="true"
          className="size-4 shrink-0 text-[#94A3B8]"
          strokeWidth={1.8}
        />
        <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#172033]">
          Signed agreement
        </h2>
      </div>
    </div>
  );
}

function ApplicationDetailFinalizedFieldRow({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <span className="shrink-0 text-[12px] text-[#7A8696]">Finalized</span>
      <span className="min-w-0 truncate text-right text-[12.5px] text-[#A6B0BC]">
        {children}
      </span>
    </div>
  );
}

export function ApplicationDetailSignedAgreementCard({
  state,
  signedApplicationHref,
  signatureCertificateHref,
  metadata,
  isSyntheticFixture = false,
  canRetry = false,
  retryPending = false,
  onRetry,
}: {
  state: ApplicationDetailSignedAgreementState;
  signedApplicationHref?: string | null;
  signatureCertificateHref?: string | null;
  metadata?: string | null;
  isSyntheticFixture?: boolean;
  canRetry?: boolean;
  retryPending?: boolean;
  onRetry?: () => void;
}) {
  const hasFinalizedDownloads = Boolean(
    state === "finalized" &&
      signedApplicationHref &&
      signatureCertificateHref &&
      metadata,
  );
  const displayedState = hasFinalizedDownloads
    ? "finalized"
    : state === "finalized"
      ? "not_finalized"
      : state;

  return (
    <div className="rounded-[12px] border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <ApplicationDetailCardHead />
      <div className="px-5 py-4">
        {displayedState === "not_finalized" ? (
          <p className="text-[12.5px] leading-relaxed text-[#7A8696]">
            Available once the merchant completes signing. The signed documents
            appear here after signing evidence is captured.
          </p>
        ) : null}

        {displayedState === "preparing" ? (
          <div className="flex items-start gap-2.5">
            <Loader2
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 animate-spin text-[#0F766E]"
              strokeWidth={2}
            />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#172033]">
                Preparing signed agreement…
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-[#7A8696]">
                The signed documents are being generated and finalized.
              </p>
            </div>
          </div>
        ) : null}

        {displayedState === "failed" ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 rounded-[9px] bg-[#FDF2F2] px-3.5 py-3">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-[#B42318]"
                strokeWidth={2}
              />
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[#B42318]">
                  Finalization failed
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[#9A4B45]">
                  We couldn&apos;t finalize the signed agreement. Retry to generate
                  the signed documents again.
                </p>
              </div>
            </div>
            {canRetry ? (
              <button
                type="button"
                disabled={retryPending}
                onClick={onRetry}
                className={cn(
                  "inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-2 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
                  retryPending &&
                    "cursor-not-allowed opacity-60 hover:border-[#E5EAF0] hover:bg-white",
                )}
              >
                <RotateCcw
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                  strokeWidth={2}
                />
                Retry finalization
              </button>
            ) : null}
          </div>
        ) : null}

        {displayedState === "finalized" ? (
          <div className="space-y-1">
            <SignedAgreementDownloadLink
              href={signedApplicationHref as string}
              presentation="application-detail"
            >
              Signed Application
            </SignedAgreementDownloadLink>
            <SignedAgreementDownloadLink
              href={signatureCertificateHref as string}
              presentation="application-detail"
            >
              Signature Certificate
            </SignedAgreementDownloadLink>
            <div className="mt-1 border-t border-[#EEF2F6] pt-2">
              <ApplicationDetailFinalizedFieldRow>
                {metadata}
              </ApplicationDetailFinalizedFieldRow>
            </div>
            {isSyntheticFixture ? (
              <div className="mt-2 flex items-start gap-2 rounded-[8px] bg-[#FFF3E9] px-3 py-2.5">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-[#B45309]"
                  strokeWidth={2}
                />
                <p className="text-[11.5px] leading-relaxed text-[#9A5410]">
                  Synthetic fixture evidence. Do not treat as merchant-signed.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function SignedAgreementFinalizedRailSection({
  signedApplicationHref,
  signatureCertificateHref,
  metadata,
  isSyntheticFixture,
  className
}: {
  signedApplicationHref: string;
  signatureCertificateHref: string;
  metadata: string;
  isSyntheticFixture: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-[12px] border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className
      )}
    >
      <div className="border-b border-[#EEF2F6] px-5 py-3.5">
        <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#172033]">
          Signed agreement
        </h2>
      </div>
      <div className="space-y-3 px-5 py-4">
        <div className="grid gap-1">
          <SignedAgreementDownloadLink href={signedApplicationHref}>
            Signed Application
          </SignedAgreementDownloadLink>
          <SignedAgreementDownloadLink href={signatureCertificateHref}>
            Signature Certificate
          </SignedAgreementDownloadLink>
        </div>

        <div className="divide-y divide-[#F1F4F7]">
          <div className="flex items-center justify-between gap-3 py-2">
            <span className="text-[12px] text-[#94A3B8]">Finalized</span>
            <span className="min-w-0 truncate text-right text-[12.5px] font-medium text-[#3B4A5C]">
              {metadata}
            </span>
          </div>
        </div>

        {isSyntheticFixture ? (
          <p className="rounded-[8px] bg-[#FFF3E9] px-3 py-2 text-[11.5px] leading-relaxed text-[#9A5410]">
            Synthetic fixture evidence. Do not treat as merchant-signed.
          </p>
        ) : null}
      </div>
    </div>
  );
}
