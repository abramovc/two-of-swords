"use client";
import { opportunitySerif } from "./canvas";
import styles from "./reference.module.css";

/** Pinned 458f6dc renderer; text is exclusively the native research projection. */
export function ActiveResearch({ businessName, expectation, workingLine, statements, leaving = false, onLeft }: {
  businessName: string; expectation: string; workingLine: string;
  statements: { id: string; text: string }[]; leaving?: boolean; onLeft?: () => void;
}) {
  return <section className={styles.research} style={{ opacity: leaving ? 0 : 1 }} aria-label="Research in progress" onTransitionEnd={event => { if (event.target === event.currentTarget && leaving) onLeft?.(); }}>
    <p className="sr-only" role="status" aria-live="polite">Researching {businessName}.</p>
    <div className="flex flex-col gap-2">
      <p className="text-balance text-[22px] font-normal leading-[1.3] tracking-[-0.01em] text-[#16212E]" style={opportunitySerif}>Researching {businessName}</p>
      <p key={expectation} className={styles.dissolve + " text-pretty text-[15px] leading-relaxed text-[#7A8794]"}>{expectation}</p>
    </div>
    <div className="flex flex-col gap-6" aria-hidden="true">
      <p key={workingLine} className={styles.dissolve + " " + styles.shimmer + " min-h-5 text-[14px]"}>{workingLine}</p>
      <div className="flex flex-col gap-5">{statements.slice(0,3).map((statement, index) => <p key={statement.id} className={"text-pretty text-[17px] leading-relaxed transition-colors duration-700 motion-reduce:transition-none " + ["text-[#25313E]", "text-[#8994A1]", "text-[#C3CBD4]"][index]}>{statement.text}</p>)}</div>
    </div>
  </section>;
}
