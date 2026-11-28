import type { ReactNode } from "react";

import {
  sectionCardClassName,
  sectionContentClassName,
  sectionHeaderClassName,
  sectionTitleClassName
} from "./styles";

type SectionCardProps = {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  noPadding?: boolean;
};

export function SectionCard({
  title,
  children,
  action,
  noPadding
}: SectionCardProps) {
  return (
    <section className={sectionCardClassName}>
      <div className={sectionHeaderClassName}>
        <h2 className={sectionTitleClassName}>{title}</h2>
        {action}
      </div>
      <div className={noPadding ? "" : sectionContentClassName}>{children}</div>
    </section>
  );
}
