import type { ReactNode } from "react";
import { eyebrowClass } from "@/components/partners/pinned/term-controls";

export type RowStatus =
  | "Calculated"
  | "Amount missing"
  | "Needs review"
  | "Needs allocation"
  | "Allocation excluded"
  | "Linked"
  | "No Partner earnings";

/** One status per row. Only Amount missing, Needs review and Needs allocation call for action. */
export function StatusLabel({ value }: { value: RowStatus }) {
  const action =
    value === "Amount missing" ||
    value === "Needs review" ||
    value === "Needs allocation";
  return (
    <span className={action ? "font-medium text-[#B45309]" : "text-[#66727F]"}>
      {value}
    </span>
  );
}

export function DrawerSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={eyebrowClass}>{title}</h3>
      {note && (
        <p className="text-pretty text-[12px] leading-relaxed text-[#66727F]">
          {note}
        </p>
      )}
      {children}
    </section>
  );
}

export function DrawerList({ children }: { children?: ReactNode }) {
  return (
    <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
      {children}
    </ul>
  );
}
