import type { ReactNode } from "react";

import { cn, railCardClassName } from "./styles";

type RailCardProps = {
  title: string;
  children: ReactNode;
  accent?: boolean;
  dashed?: boolean;
};

export function RailCard({ title, children, accent, dashed }: RailCardProps) {
  return (
    <div
      className={cn(
        railCardClassName,
        accent ? "border-[#D7F7F4]" : "border-[#E5EAF0]",
        dashed && "border-dashed bg-[#FAFBFC]"
      )}
    >
      <div
        className={cn(
          "px-4 py-3 border-b",
          accent ? "border-[#D7F7F4] bg-[#F3FFFD]" : "border-[#EEF2F6]"
        )}
      >
        <h3 className="text-[11px] font-semibold tracking-[0.04em] uppercase text-[#7A8696]">
          {title}
        </h3>
      </div>
      <div className={dashed ? "p-3" : "px-4 py-3.5"}>{children}</div>
    </div>
  );
}
