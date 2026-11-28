import {
  AlertCircle,
  CheckCircle2,
  Circle,
  ClipboardList,
  Eye,
  FileText,
  Save,
  Send
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { SectionCard } from "./section-card";
import { cn } from "./styles";
import type {
  ReviewSectionStatusItem,
  ReviewSetupSummaryItem,
  ReviewVisualStatus
} from "./types";

type ReviewSendInformationSectionProps = {
  setupSummaryItems: ReviewSetupSummaryItem[];
  sectionStatusItems: ReviewSectionStatusItem[];
  needsAttentionItems: string[];
  sendActionLabel: string;
};

const statusLabels: Record<ReviewVisualStatus, string> = {
  ready_to_review: "Ready to review",
  started: "Started",
  needs_attention: "Needs attention",
  not_started: "Not started"
};

export function ReviewSendInformationSection({
  setupSummaryItems,
  sectionStatusItems,
  needsAttentionItems,
  sendActionLabel
}: ReviewSendInformationSectionProps) {
  return (
    <SectionCard
      title="Review & Send"
      action={
        <div className="flex items-center gap-3">
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Visual checklist
          </span>
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Local only
          </span>
        </div>
      }
      noPadding
    >
      <div className="border-b border-[#EEF2F6] bg-[#FAFBFC] px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white">
            <ClipboardList
              className="size-4 text-[#7A8696]"
              strokeWidth={1.7}
            />
          </div>
          <div>
            <p className="text-[13px] font-medium text-[#172033]">
              Local operational review
            </p>
            <p className="mt-1 max-w-[720px] text-[12.5px] leading-5 text-[#536170]">
              These notes summarize the current packet-builder session for
              internal review. They do not create business rules, submit, or
              block the packet.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 px-5 py-4">
        <div className="rounded-lg border border-[#E5EAF0] bg-white">
          <div className="border-b border-[#EEF2F6] px-4 py-3">
            <h3 className="text-[13px] font-semibold text-[#172033]">
              Packet setup summary
            </h3>
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {setupSummaryItems.map((item) => (
              <SetupSummaryRow key={item.label} item={item} />
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-[#E5EAF0] bg-white">
          <div className="border-b border-[#EEF2F6] px-4 py-3">
            <h3 className="text-[13px] font-semibold text-[#172033]">
              Local section checklist
            </h3>
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {sectionStatusItems.map((item) => (
              <SectionStatusRow key={item.label} item={item} />
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-[#EEF2F6] px-5 py-4">
        <div className="rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[13px] font-semibold text-[#172033]">
                Needs attention / local review notes
              </h3>
              <p className="mt-1 text-[11.5px] leading-4 text-[#7A8696]">
                Soft reminders only. Save Draft and future delivery are not
                gated by this list.
              </p>
            </div>
            <StatusBadge
              status={
                needsAttentionItems.length > 0
                  ? "needs_attention"
                  : "ready_to_review"
              }
            />
          </div>

          {needsAttentionItems.length > 0 ? (
            <div className="space-y-2">
              {needsAttentionItems.map((item) => (
                <div key={item} className="flex items-start gap-2">
                  <AlertCircle
                    className="mt-0.5 size-3.5 shrink-0 text-[#D6A84A]"
                    strokeWidth={2}
                  />
                  <span className="text-[12.5px] leading-5 text-[#536170]">
                    {item}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 size-3.5 shrink-0 text-[#087F7A]"
                strokeWidth={2}
              />
              <span className="text-[12.5px] leading-5 text-[#536170]">
                No local review notes are showing for the current packet setup.
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 border-t border-[#EEF2F6] bg-[#FAFBFC] px-5 py-4">
        <ActionContextCard
          icon={Eye}
          title="Preview Packet"
          status="Not started"
          detail="Use the existing right-rail action for preview context. The actual Preview Packet shell is separately scoped for a later release."
        />
        <ActionContextCard
          icon={Send}
          title={sendActionLabel}
          status="Future"
          detail="Send and delivery behavior are not enabled yet. This tab does not open modals, create links, trigger e-sign, or submit packets."
        />
        <ActionContextCard
          icon={Save}
          title="Save Draft"
          status="Available"
          detail="Save Draft remains in the right rail and keeps using the existing setup payload only."
        />
        <ActionContextCard
          icon={FileText}
          title="Packet artifact"
          status="Future"
          detail="PDF generation, recipient preview, public completion, and e-sign artifacts stay outside this implementation slice."
        />
      </div>
    </SectionCard>
  );
}

function SetupSummaryRow({ item }: { item: ReviewSetupSummaryItem }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium text-[#172033]">
          {item.label}
        </p>
        {item.detail ? (
          <p className="mt-0.5 truncate text-[11.5px] text-[#7A8696]">
            {item.detail}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="max-w-[180px] truncate text-right text-[12px] text-[#536170]">
          {item.value}
        </span>
        <StatusDot status={item.status} />
      </div>
    </div>
  );
}

function SectionStatusRow({ item }: { item: ReviewSectionStatusItem }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium text-[#172033]">
          {item.label}
        </p>
        <p className="mt-0.5 truncate text-[11.5px] text-[#7A8696]">
          {item.detail}
        </p>
      </div>
      <StatusBadge status={item.status} />
    </div>
  );
}

function StatusBadge({ status }: { status: ReviewVisualStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium",
        getStatusClassName(status)
      )}
    >
      <StatusDot status={status} />
      {statusLabels[status]}
    </span>
  );
}

function StatusDot({ status }: { status: ReviewVisualStatus }) {
  if (status === "ready_to_review") {
    return <CheckCircle2 className="size-3.5 text-[#087F7A]" strokeWidth={2} />;
  }

  if (status === "needs_attention") {
    return <AlertCircle className="size-3.5 text-[#D6A84A]" strokeWidth={2} />;
  }

  return (
    <Circle
      className={cn(
        "size-3.5",
        status === "started" ? "text-[#64748B]" : "text-[#CBD5E1]"
      )}
      strokeWidth={2}
    />
  );
}

function getStatusClassName(status: ReviewVisualStatus) {
  if (status === "ready_to_review") {
    return "bg-[#E6FFFA] text-[#087F7A]";
  }

  if (status === "needs_attention") {
    return "bg-[#FFF7E8] text-[#9A6B19]";
  }

  if (status === "started") {
    return "bg-[#F5F7F9] text-[#536170]";
  }

  return "bg-[#F5F7F9] text-[#94A3B8]";
}

function ActionContextCard({
  icon: Icon,
  title,
  status,
  detail
}: {
  icon: LucideIcon;
  title: string;
  status: string;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-[#E5EAF0] bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9]">
            <Icon className="size-3.5 text-[#64748B]" strokeWidth={2} />
          </div>
          <h3 className="truncate text-[13px] font-semibold text-[#172033]">
            {title}
          </h3>
        </div>
        <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
          {status}
        </span>
      </div>
      <p className="text-[12px] leading-5 text-[#7A8696]">{detail}</p>
    </div>
  );
}
