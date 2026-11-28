"use client";

import { formatOperationalTimestamp } from "@/lib/datetime";
import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Clock } from "lucide-react";

import { ListEditorTrigger } from "@/components/lists/list-editor-trigger";
import { cn } from "@/lib/utils";
import {
  ApplicationChoiceMenuSurface,
  useApplicationChoiceMenu
} from "@/components/applications/application-choice-menu";
import { useAppToast } from "@/components/ui/app-toast";
import { updateApplicationStatusAction } from "@/modules/applications/actions";
import { captureWorkflowEvent } from "@/modules/workflow/client-analytics";
import {
  APPLICATION_STATUS_OPTIONS,
  formatApplicationStatus,
  getApplicationStatusTone,
  isApplicationStatus,
  type ApplicationStatus,
  type ApplicationStatusTone
} from "@/modules/applications/status";

const PILL: Record<ApplicationStatusTone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#EAF6F4] text-[#0F766E]",
  red: "bg-[#FDECEC] text-[#B42318]"
};

const DOT_TONE: Record<ApplicationStatusTone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0F766E]",
  red: "bg-[#B42318]"
};

const LIST_STATUS_TEXT: Partial<Record<ApplicationStatus, string>> = {
  needs_information: "text-[#B45309]", approved: "text-[#1B7F45]", boarded: "text-[#1B7F45]", live: "text-[#1B7F45]", declined: "text-[#B42318]"
};

const SIGNATURE_REQUIRED_TOAST = {
  id: "application-signature-required",
  title: "Signature required",
  description:
    "The merchant must complete signing before this application can be marked Submitted."
} as const;

function formatStatusDate(value: Date | string | null) {
  if (!value) {
    return "Not available";
  }

  return formatOperationalTimestamp(new Date(value), {
    month: "short",
    day: "numeric"
  }, { includeZoneSuffix: false });
}

function StatusDot({ tone }: { tone: ApplicationStatusTone }) {
  return <span className={cn("size-2 shrink-0 rounded-full", DOT_TONE[tone])} />;
}

export function ApplicationStatusControl({
  cell = false,
  strip = false,
  applicationId,
  value,
  statusChangedAt,
  align = "right",
  showSince = true,
  disabled = false,
  disabledReason,
  onChanged
}: {
  cell?: boolean;
  strip?: boolean;
  applicationId: string;
  value: ApplicationStatus;
  statusChangedAt: Date | string | null;
  align?: "left" | "right";
  showSince?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onChanged?: (nextStatus: ApplicationStatus, statusChangedAt: string) => void;
}) {
  const router = useRouter();
  const { showToast } = useAppToast();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ApplicationStatus>(value);
  const [since, setSince] = useState<Date | string | null>(statusChangedAt);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const menuId = useId();
  const menu = useApplicationChoiceMenu({
    open,
    setOpen,
    optionCount: APPLICATION_STATUS_OPTIONS.length,
    selectedIndex: APPLICATION_STATUS_OPTIONS.findIndex((option) => option.value === status),
    align
  });
  const tone = getApplicationStatusTone(status);

  useEffect(() => {
    setStatus(value);
    setSince(statusChangedAt);
    setError(null);
  }, [statusChangedAt, value]);

  function selectStatus(nextStatus: ApplicationStatus) {
    menu.closeMenu(true);
    setError(null);

    if (disabled) {
      return;
    }

    if (nextStatus === status) {
      return;
    }

    startTransition(async () => {
      const result = await updateApplicationStatusAction({
        applicationId,
        status: nextStatus
      });

      if (result.errorCode === "signed_submission_boundary") {
        showToast(SIGNATURE_REQUIRED_TOAST);
        return;
      }

      if (result.error || !result.application) {
        setError(result.error ?? "Status could not be updated.");
        return;
      }

      if (isApplicationStatus(result.application.status)) {
        setStatus(result.application.status);
        setSince(result.application.statusChangedAt);
        captureWorkflowEvent("workflow_status_changed", {
          workflow_area: "internal_application",
          route: "/applications/[id]",
          application_id: applicationId,
          response_status: "success",
          status: result.application.status,
        });
        onChanged?.(result.application.status, result.application.statusChangedAt);
      }

      router.refresh();
    });
  }

  return (
    <div
      className={cn("relative inline-flex max-w-full flex-col items-start gap-1", cell && "h-full w-full")}
      onClick={(event) => event.stopPropagation()}
    >
      <ListEditorTrigger cell={cell} strip={strip}
        ref={menu.triggerRef}
        aria-label={cell || strip ? `Status ${formatApplicationStatus(status)} — click to edit` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onKeyDown={menu.onTriggerKeyDown}
        type="button"
        disabled={isPending || disabled}
        title={disabled ? disabledReason : undefined}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (disabled) {
            return;
          }
          if (open) {
            menu.closeMenu(false);
          } else {
            menu.openMenu();
          }
        }}
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-full py-1 pl-2.5 pr-2 text-left text-[11px] font-medium ring-1 ring-transparent transition-colors hover:ring-[#CBD5E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 aria-expanded:ring-[#0F766E]/40",
          PILL[tone],
          isPending && "cursor-wait opacity-75",
          disabled && "cursor-not-allowed opacity-70"
        )}
      >
        {!cell && <StatusDot tone={tone} />}
        <span className={cn("truncate", cell && "whitespace-nowrap text-[12.5px] font-medium", cell && (LIST_STATUS_TEXT[status] ?? "text-[#2B3A4D]"))}>{formatApplicationStatus(status)}</span>
        {!cell && !strip && <ChevronDown className="size-3.5 shrink-0 opacity-70" strokeWidth={2} />}
      </ListEditorTrigger>
      {showSince && !cell ? (
        <span className="inline-flex items-center gap-1 pl-0.5 text-[11px] text-[#94A3B8]">
          <Clock className="size-3 shrink-0" strokeWidth={1.8} />
          Since {formatStatusDate(since)}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="max-w-[180px] text-[11px] text-[#B42318]">
          {error}
        </span>
      ) : null}
      {open ? (
        <ApplicationChoiceMenuSurface
          id={menuId}
          widthClass="w-60"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
          label="Set status"
        >
          <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
            Set status
          </p>
          {APPLICATION_STATUS_OPTIONS.map((option, index) => {
            const nextTone = getApplicationStatusTone(option.value);
            const isSelected = option.value === status;

            return (
              <button
                key={option.value}
                ref={(element) => {
                  menu.optionRefs.current[index] = element;
                }}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={-1}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  selectStatus(option.value);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-[#F3F5F8] focus:bg-[#F3F5F8] focus:outline-none",
                  isSelected ? "text-[#172033]" : "text-[#536170]",
                  cell && "hover:bg-[#F5FAF9] focus:bg-[#F5FAF9]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {!cell && <StatusDot tone={nextTone} />}
                  <span className={cn("truncate", cell && "text-[12.5px] font-medium", cell && (LIST_STATUS_TEXT[option.value] ?? "text-[#2B3A4D]"))}>{option.label}</span>
                </span>
                {isSelected ? (
                  <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.4} />
                ) : null}
              </button>
            );
          })}
        </ApplicationChoiceMenuSurface>
      ) : null}
    </div>
  );
}
