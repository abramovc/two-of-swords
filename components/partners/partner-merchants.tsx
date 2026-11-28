"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { PartnerDetail } from "@/modules/partners/contracts";
type PreviewMerchant = PartnerDetail["merchants"][number];
type PreviewAccount = PreviewMerchant["accounts"][number];
import { SectionHeader, focusRing } from "./pinned/term-controls";
import { MerchantNewTabLink } from "@/components/partners/merchant-new-tab-link";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = {
  processor: "Processor",
  gateway: "Gateway",
  mapping_reference: "Reference",
};

export function PartnerMerchants({
  merchants,
  count,
  partnerId,
}: {
  merchants: PreviewMerchant[];
  count: number | null;
  partnerId?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const description =
    count === null
      ? "Not available"
      : count === 1
        ? "1 merchant"
        : `${count} merchants`;
  return (
    <section aria-labelledby="merchants" className="flex flex-col gap-5">
      <SectionHeader
        id="merchants"
        title="Merchants"
        description={description}
      />
      {merchants.length === 0 ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          {count === null ? "Merchant list not available." : "No merchants."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#C9D1DB]">
          {merchants.map((m) => (
            <MerchantRow
              key={m.id}
              m={m}
              expanded={open === m.id}
              onToggle={() => setOpen((o) => (o === m.id ? null : m.id))}
              partnerId={partnerId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function MerchantRow({
  m,
  expanded,
  onToggle,
  partnerId,
}: {
  m: PreviewMerchant;
  expanded: boolean;
  onToggle: () => void;
  partnerId?: string;
}) {
  const panelId = `merchant-${m.id}`;
  const accounts =
    m.accounts.length === 1 ? "1 account" : `${m.accounts.length} accounts`;
  const chevron = (
    <ChevronRight
      className={cn(
        "size-4 shrink-0 text-[#66727F] transition-transform",
        expanded && "rotate-90",
      )}
      strokeWidth={1.75}
      aria-hidden
    />
  );
  return (
    <li>
      {m.canOpenMerchant ? (
        /* Linked rows keep navigation and expansion on separate controls. */
        <div className="flex w-full items-center gap-4 px-3 py-3 transition-colors hover:bg-sidebar-accent">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={`${expanded ? "Hide" : "Show"} accounts for ${m.name}`}
            onClick={onToggle}
            className={cn(
              "-m-1 flex shrink-0 items-center rounded-sm p-1",
              focusRing,
            )}
          >
            {chevron}
          </button>
          <span className="min-w-0 flex-1 text-[15px] font-medium">
            <MerchantNewTabLink
              id={m.id}
              name={m.name}
              from={partnerId ? `partner:${partnerId}:merchants` : undefined}
            />
          </span>
          <span className="shrink-0 text-[13px] text-[#66727F]">
            {accounts}
          </span>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          className={cn(
            "flex w-full items-center gap-4 px-3 py-3 text-left transition-colors hover:bg-sidebar-accent",
            focusRing,
            "focus-visible:ring-inset",
          )}
        >
          {chevron}
          <span className="min-w-0 flex-1 text-[15px] font-medium text-[#172033]">
            {m.name}
          </span>
          <span className="shrink-0 text-[13px] text-[#66727F]">
            {accounts}
          </span>
        </button>
      )}
      {expanded && (
        <div id={panelId} className="flex flex-col gap-1 pb-4 pl-11 pr-3">
          <p className="text-[12px] text-[#66727F]">Current linked accounts</p>
          <ul className="flex flex-col divide-y divide-[#EEF2F6]">
            {m.accounts.map((a) => (
              <AccountItem key={a.id} a={a} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

function AccountItem({ a }: { a: PreviewAccount }) {
  const identifier = a.identifier;
  const kind = a.kind ? (KIND_LABEL[a.kind] ?? a.kind) : null;
  return (
    <li className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] text-[#172033]">
          {[a.provider, kind].filter(Boolean).join(" ") || "Account"}
        </span>
        {identifier && (
          <span className="whitespace-pre-wrap break-all font-mono text-[12px] text-[#66727F]">
            {identifier}
          </span>
        )}
      </span>
    </li>
  );
}
