import { User } from "lucide-react";

import { RailCard } from "./rail-card";
import { cn } from "./styles";

type RecipientSignerRailCardProps = {
  recipientSignerSummary: string;
  recipientSignerEmail: string;
  isRecipientSignerReady: boolean;
};

export function RecipientSignerRailCard({
  recipientSignerSummary,
  recipientSignerEmail,
  isRecipientSignerReady
}: RecipientSignerRailCardProps) {
  return (
    <RailCard title="Recipient / Signer">
      <div className="flex items-center gap-2.5">
        <div
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full",
            isRecipientSignerReady ? "bg-[#E6FFFA]" : "bg-[#FEF3F0]"
          )}
        >
          {isRecipientSignerReady ? (
            <span className="text-[12px] font-semibold text-[#087F7A]">
              {recipientSignerSummary.slice(0, 1).toUpperCase()}
            </span>
          ) : (
            <User className="size-3.5 text-[#E07A5F]" strokeWidth={2} />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-[#172033]">
            {isRecipientSignerReady
              ? recipientSignerSummary
              : "No Recipient / Signer selected"}
          </p>
          <p
            className={cn(
              "truncate text-[12px]",
              isRecipientSignerReady ? "text-[#087F7A]" : "text-[#E07A5F]"
            )}
          >
            {recipientSignerEmail || "First name, last name, and email needed"}
          </p>
        </div>
      </div>
    </RailCard>
  );
}
