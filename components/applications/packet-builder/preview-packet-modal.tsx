"use client";

import { useEffect } from "react";
import {
  ExternalLink,
  FileText,
  ReceiptText,
  ShieldCheck,
  UserRound,
  X
} from "lucide-react";

import { builderFocusClassName } from "./styles";
import type { PreviewPacketSummary } from "./types";

type PreviewPacketModalProps = {
  open: boolean;
  packetSummary: PreviewPacketSummary;
  onClose: () => void;
};

export function PreviewPacketModal({
  open,
  packetSummary,
  onClose
}: PreviewPacketModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    const originalOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/35 px-4 py-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-packet-modal-title"
        className="relative flex max-h-[88vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[12px] border border-[#DCE3EA] bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#EEF2F6] bg-white px-6 py-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="rounded bg-[#E6FFFA] px-2 py-0.5 text-[11px] font-medium text-[#087F7A]">
                Preview only
              </span>
              <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
                Recipient-facing shell
              </span>
            </div>
            <h2
              id="preview-packet-modal-title"
              className="text-[18px] font-semibold tracking-[-0.01em] text-[#172033]"
            >
              Preview Packet
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-[#7A8696]">
              What the recipient will see as the packet/package they are being
              asked to review.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`flex size-8 shrink-0 items-center justify-center rounded-lg text-[#536170] transition-colors hover:bg-[#F5F7F9] hover:text-[#172033] ${builderFocusClassName}`}
            aria-label="Close preview packet modal"
          >
            <X className="size-[18px]" strokeWidth={2} />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="mb-5 rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] p-4">
            <div className="flex items-start gap-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white">
                <ShieldCheck
                  className="size-4 text-[#7A8696]"
                  strokeWidth={1.7}
                />
              </div>
              <div>
                <p className="text-[13px] font-medium text-[#172033]">
                  Preview only
                </p>
                <p className="mt-1 text-[12.5px] leading-5 text-[#536170]">
                  This does not generate a PDF, send a packet, or create a
                  public merchant link.
                </p>
              </div>
            </div>
          </div>

          <section className="mb-5">
            <div className="mb-3 flex items-center gap-2">
              <UserRound className="size-4 text-[#7A8696]" strokeWidth={1.7} />
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
                Packet identity
              </h3>
            </div>
            <div className="rounded-lg border border-[#E5EAF0] bg-white">
              <PreviewField
                label="Packet / package"
                value={packetSummary.packetName}
              />
              <PreviewField
                label="Assigned agent"
                value={packetSummary.assignedAgentName}
              />
              <PreviewField
                label="Recipient / Signer"
                value={packetSummary.recipientName}
              />
              <PreviewField
                label="Recipient email"
                value={packetSummary.recipientEmail}
              />
              <PreviewField
                label="Signature required"
                value={packetSummary.signatureRequiredLabel}
              />
            </div>
          </section>

          <section className="mb-5">
            <div className="mb-3 flex items-center gap-2">
              <ReceiptText
                className="size-4 text-[#7A8696]"
                strokeWidth={1.7}
              />
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
                Pricing + terms summary
              </h3>
            </div>
            <div className="rounded-lg border border-[#E5EAF0] bg-white p-4">
              <div className="mb-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#172033]">
                    {packetSummary.pricingTitle}
                  </p>
                  <p className="mt-1 text-[12.5px] leading-5 text-[#7A8696]">
                    {packetSummary.pricingDescription}
                  </p>
                </div>
              </div>
              {packetSummary.pricingTerms.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {packetSummary.pricingTerms.map((term) => (
                    <div
                      key={term.label}
                      className="rounded-lg border border-[#EEF2F6] bg-[#FAFBFC] px-3 py-2.5"
                    >
                      <p className="text-[11px] font-medium text-[#7A8696]">
                        {term.label}
                      </p>
                      <p className="mt-1 break-words text-[13px] font-semibold text-[#172033]">
                        {term.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-[#EEF2F6] bg-[#FAFBFC] px-3 py-3">
                  <p className="text-[12.5px] leading-5 text-[#7A8696]">
                    Pricing not configured yet.
                  </p>
                </div>
              )}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <FileText className="size-4 text-[#7A8696]" strokeWidth={1.7} />
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
                Attached terms, conditions, and packet documents
              </h3>
            </div>
            <div className="overflow-hidden rounded-lg border border-[#E5EAF0] bg-white">
              {packetSummary.documentRows.map((row) => (
                <PreviewDocumentRow key={row.id} row={row} />
              ))}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-[#EEF2F6] bg-white px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className={`flex h-[34px] items-center rounded-[9px] border border-[#E5EAF0] bg-white px-4 text-[13px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#F8FAFB] ${builderFocusClassName}`}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function PreviewField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#EEF2F6] px-4 py-3 last:border-b-0">
      <span className="text-[12.5px] text-[#7A8696]">{label}</span>
      <span className="min-w-0 truncate text-right text-[13px] font-medium text-[#172033]">
        {value}
      </span>
    </div>
  );
}

function PreviewDocumentRow({
  row
}: {
  row: PreviewPacketSummary["documentRows"][number];
}) {
  return (
    <div
      aria-disabled="true"
      className="flex w-full cursor-default items-center justify-between gap-4 border-b border-[#EEF2F6] bg-white px-4 py-3.5 text-left last:border-b-0"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9]">
          <FileText
            className="size-[14px] text-[#7A8696]"
            strokeWidth={1.5}
          />
        </div>
        <div className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-[#172033]">
            {row.name}
          </span>
          <span className="block truncate text-[11.5px] text-[#7A8696]">
            {row.status}
          </span>
        </div>
      </div>
      <ExternalLink
        aria-hidden="true"
        className="size-4 shrink-0 text-[#A8B2C0]"
        strokeWidth={1.5}
      />
    </div>
  );
}
