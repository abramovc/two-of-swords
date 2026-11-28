import type { ReactNode } from "react";

/** Pinned Workspace Refresh list header. The caller owns counts and actions. */
export function ListPageHeader({
  title,
  helper,
  total,
  visible,
  action,
}: {
  title: string;
  helper: string;
  total?: number;
  visible?: number;
  action?: ReactNode;
}) {
  const count =
    total === undefined
      ? null
      : visible !== undefined && visible !== total
        ? `${visible} of ${total}`
        : `${total}`;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 bg-white px-4 py-4 sm:px-5">
      <div className="min-w-min flex-1">
        <h1
          style={{
            fontFamily:
              "var(--font-fraunces), Georgia, 'Times New Roman', serif",
          }}
          className="flex flex-wrap items-baseline gap-x-2 text-pretty text-[26px] font-medium leading-tight tracking-[-0.01em] text-[#172033]"
        >
          {title}
          {count !== null && (
            <span className="whitespace-nowrap text-[15px] font-normal tabular-nums tracking-normal text-[#64748B]">
              {count}
            </span>
          )}
        </h1>
        <p className="mt-1 hidden max-w-[640px] text-pretty text-[14px] leading-[22px] text-[#536170] sm:block">
          {helper}
        </p>
      </div>
      {action && (
        <div className="flex shrink-0 items-center gap-x-4 gap-y-2">
          {action}
        </div>
      )}
    </div>
  );
}
