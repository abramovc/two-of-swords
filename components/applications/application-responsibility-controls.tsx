"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown } from "lucide-react";

import { ListEditorTrigger } from "@/components/lists/list-editor-trigger";
import { cn } from "@/lib/utils";
import {
  ApplicationChoiceMenuSurface,
  useApplicationChoiceMenu
} from "@/components/applications/application-choice-menu";
import {
  reassignApplicationAssigneeAction,
  updateApplicationWaitingOnAction
} from "@/modules/applications/responsibility-actions";

export type EligibleApplicationAssigneeOption = {
  userId: string;
  name: string | null;
  email: string;
};

export type ApplicationResponsibilityCapabilityProps = {
  canReassignAssignee: boolean;
  canUpdateWaitingOn: boolean;
};

type WaitingOnValue = "payline" | "merchant" | null;
type WaitingChoice = "Two of Swords" | "Merchant" | "Complete";

const WAITING_OPTIONS: ReadonlyArray<{
  value: WaitingOnValue;
  label: WaitingChoice;
}> = [
  { value: "payline", label: "Two of Swords" },
  { value: "merchant", label: "Merchant" },
  { value: null, label: "Complete" }
];

const WAITING_TONE: Record<
  WaitingChoice,
  { background: string; text: string; dot: string }
> = {
  "Two of Swords": {
    background: "bg-[#E6F2F0]",
    text: "text-[#0F766E]",
    dot: "bg-[#0F766E]"
  },
  Merchant: {
    background: "bg-[#FDF0E4]",
    text: "text-[#B45309]",
    dot: "bg-[#D97706]"
  },
  Complete: {
    background: "bg-[#E9F5EE]",
    text: "text-[#1B7F45]",
    dot: "bg-[#1B7F45]"
  }
};

function getInitials(value: string) {
  return (
    value
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || value.slice(0, 2).toUpperCase()
  );
}

export type ApplicationAssigneeValue = { userId: string | null; name: string | null; email: string | null };

function getMemberLabel(member: ApplicationAssigneeValue) {
  return member.name?.trim() || member.email || (member.userId ? "Assignee unavailable" : "Unassigned");
}

function getWaitingChoice(value: WaitingOnValue): WaitingChoice {
  if (value === "payline") {
    return "Two of Swords";
  }

  if (value === "merchant") {
    return "Merchant";
  }

  return "Complete";
}

function AssigneeChip({ name, cell }: { name: string; cell?: boolean }) {
  if (cell) return <span className="truncate text-[12.5px] text-[#3B4A5C]">{name}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#EAF6F4] text-[9px] font-semibold text-[#0F766E] ring-1 ring-[#0F766E]/25">
        {getInitials(name)}
      </span>
      <span className="truncate text-[12.5px] text-[#3B4A5C]">{name}</span>
    </span>
  );
}

function WaitingPill({ choice, cell }: { choice: WaitingChoice; cell?: boolean }) {
  const tone = WAITING_TONE[choice];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium",
        !cell && tone.background,
        !cell && tone.text,
        cell && "rounded-none px-0 py-0 text-[12.5px] text-[#2B3A4D]"
      )}
    >
      <span className={cn(cell ? "size-2 rounded-full" : "size-1.5 rounded-full", tone.dot)} aria-hidden="true" />
      {choice}
    </span>
  );
}

export function ApplicationAssigneeControl({
  cell = false,
  strip = false,
  applicationId,
  assignee,
  options,
  editable
}: {
  cell?: boolean;
  strip?: boolean;
  applicationId: string;
  assignee: ApplicationAssigneeValue;
  options: EligibleApplicationAssigneeOption[];
  editable: boolean;
}) {
  const router = useRouter();
  const menuId = useId();
  const currentName = getMemberLabel(assignee);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const selectedIndex = options.findIndex((option) => option.userId === assignee.userId);
  const menu = useApplicationChoiceMenu({
    open,
    setOpen,
    optionCount: options.length,
    selectedIndex
  });

  useEffect(() => setError(null), [assignee.userId]);

  if (!editable) {
    return strip ? <span className="truncate text-[15px] leading-8 text-[#172033]">{currentName}</span> : <AssigneeChip name={currentName} cell={cell} />;
  }

  function selectAssignee(nextAssigneeUserId: string) {
    menu.closeMenu(true);
    setError(null);

    startTransition(async () => {
      try {
        const result = await reassignApplicationAssigneeAction({
          applicationId,
          assigneeUserId: nextAssigneeUserId
        });

        if (!result.ok) {
          setError("Assignee could not be updated.");
          return;
        }

        router.refresh();
      } catch {
        setError("Assignee could not be updated.");
      }
    });
  }

  return (
    <div
      className={cn("inline-flex max-w-full flex-col items-start gap-1", cell && "h-full w-full")}
      onClick={(event) => event.stopPropagation()}
    >
      <ListEditorTrigger cell={cell} strip={strip}
        ref={menu.triggerRef}
        type="button"
        disabled={isPending}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Assignee ${currentName} — click to edit`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) {
            menu.closeMenu(false);
          } else {
            menu.openMenu();
          }
        }}
        onKeyDown={menu.onTriggerKeyDown}
        className={cn(
          "group/edit inline-flex max-w-full items-center gap-0.5 rounded-lg px-1 py-0.5 ring-1 ring-transparent transition-colors hover:bg-white hover:ring-[#CBD5E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 aria-expanded:ring-[#0F766E]/40",
          isPending && "cursor-wait opacity-75"
        )}
      >
        {strip ? <span className="truncate text-[15px] leading-8 text-[#172033]">{currentName}</span> : <AssigneeChip name={currentName} cell={cell} />}
        {!cell && !strip && <ChevronDown
          className="size-3 shrink-0 text-[#A6B0BC] opacity-0 transition-opacity duration-150 group-hover/edit:text-[#0F766E] group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100 group-aria-expanded/edit:text-[#0F766E] group-aria-expanded/edit:opacity-100"
          strokeWidth={2}
        />}
      </ListEditorTrigger>
      {error ? (
        <span role="alert" className="max-w-[210px] text-[11px] text-[#B42318]">
          {error}
        </span>
      ) : null}
      {open ? (
        <ApplicationChoiceMenuSurface
          id={menuId}
          widthClass="w-[210px]"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
          label="Select Assignee"
        >
          {options.map((option, index) => {
            const label = getMemberLabel(option);
            const selected = option.userId === assignee.userId;

            return (
              <button
                key={option.userId}
                ref={(element) => {
                  menu.optionRefs.current[index] = element;
                }}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  selectAssignee(option.userId);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F3F5F8] focus:bg-[#F3F5F8] focus:outline-none"
              >
                <span className="truncate">{label}</span>
                {selected ? (
                  <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />
                ) : null}
              </button>
            );
          })}
        </ApplicationChoiceMenuSurface>
      ) : null}
    </div>
  );
}

export function ApplicationWaitingOnControl({
  cell = false,
  strip = false,
  applicationId,
  value,
  editable
}: {
  cell?: boolean;
  strip?: boolean;
  applicationId: string;
  value: WaitingOnValue;
  editable: boolean;
}) {
  const router = useRouter();
  const menuId = useId();
  const choice = getWaitingChoice(value);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const selectedIndex = WAITING_OPTIONS.findIndex((option) => option.value === value);
  const menu = useApplicationChoiceMenu({
    open,
    setOpen,
    optionCount: WAITING_OPTIONS.length,
    selectedIndex
  });

  useEffect(() => setError(null), [value]);

  if (!editable) {
    return strip ? <span className="truncate text-[15px] font-semibold leading-8 text-[#172033]">{choice}</span> : <WaitingPill choice={choice} cell={cell} />;
  }

  function selectWaitingOn(waitingOn: WaitingOnValue) {
    menu.closeMenu(true);
    setError(null);

    startTransition(async () => {
      try {
        const result = await updateApplicationWaitingOnAction({
          applicationId,
          waitingOn
        });

        if (!result.ok) {
          setError("Waiting On could not be updated.");
          return;
        }

        router.refresh();
      } catch {
        setError("Waiting On could not be updated.");
      }
    });
  }

  return (
    <div
      className={cn("inline-flex max-w-full flex-col items-start gap-1", cell && "h-full w-full")}
      onClick={(event) => event.stopPropagation()}
    >
      <ListEditorTrigger cell={cell} strip={strip}
        ref={menu.triggerRef}
        type="button"
        disabled={isPending}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Waiting on ${choice} — click to edit`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) {
            menu.closeMenu(false);
          } else {
            menu.openMenu();
          }
        }}
        onKeyDown={menu.onTriggerKeyDown}
        className={cn(
          "group/edit inline-flex items-center gap-0.5 rounded-full p-0.5 ring-1 ring-transparent transition-colors hover:bg-white hover:ring-[#CBD5E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 aria-expanded:ring-[#0F766E]/40",
          isPending && "cursor-wait opacity-75"
        )}
      >
        {strip ? <span className="truncate text-[15px] font-semibold leading-8 text-[#172033]">{choice}</span> : <WaitingPill choice={choice} cell={cell} />}
        {!cell && !strip && <ChevronDown
          className="size-3 shrink-0 text-[#A6B0BC] opacity-0 transition-opacity duration-150 group-hover/edit:text-[#0F766E] group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100 group-aria-expanded/edit:text-[#0F766E] group-aria-expanded/edit:opacity-100"
          strokeWidth={2}
        />}
      </ListEditorTrigger>
      {error ? (
        <span role="alert" className="max-w-[180px] text-[11px] text-[#B42318]">
          {error}
        </span>
      ) : null}
      {open ? (
        <ApplicationChoiceMenuSurface
          id={menuId}
          widthClass="w-[180px]"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
          label="Select Waiting On"
        >
          {WAITING_OPTIONS.map((option, index) => {
            const selected = option.value === value;

            return (
              <button
                key={option.label}
                ref={(element) => {
                  menu.optionRefs.current[index] = element;
                }}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  selectWaitingOn(option.value);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F3F5F8] focus:bg-[#F3F5F8] focus:outline-none"
              >
                <WaitingPill choice={option.label} cell={cell} />
                {selected ? (
                  <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />
                ) : null}
              </button>
            );
          })}
        </ApplicationChoiceMenuSurface>
      ) : null}
    </div>
  );
}
