import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  ListPageAction,
  ListPageHeader,
} from "@/components/partners/pinned/list-page-header";
import { AccessNotice, rowLink } from "@/components/partners/pinned/page-shell";

import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { readPartners } from "@/modules/partners/queries";
const partnerHref = (id: string) => `/partners/${id}`;
export default async function PartnersPage() {
  const ctx = await getCurrentAppContext();
  if (ctx.membership.role !== "admin")
    return (
      <AccessNotice
        eyebrow="Partners"
        title="Partners is available to Admins"
        body="You can see your own economics and earnings in My Economics."
        href="/partners/me"
        cta="Open My Economics"
      />
    );
  const rows = await withPartnerDb((db) =>
    readPartners(db, {
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
    }),
  );
  const partners = rows
    .map((p) => ({
      ...p,
      name: p.businessName || p.name,
      contactName: p.businessName ? p.name : undefined,
      type: p.kind === "agent" ? "Agent" : "Referral Partner",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="@container/workspace min-h-full bg-white">
      <ListPageHeader
        title="Partners"
        helper="Manage partner agreements and earnings."
        total={partners.length}
        action={
          <ListPageAction href="/partners/new">New Partner</ListPageAction>
        }
      />
      <section aria-labelledby="partners-title" className="px-4 pb-6 sm:px-5">
        <h2 id="partners-title" className="sr-only">
          All partners
        </h2>
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#E3E8EE]">
          {partners.map((p) => {
            const count = p.merchantCount;
            const contact = [p.contactName, p.email]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={p.id}>
                <Link href={partnerHref(p.id)} className={rowLink}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-medium text-[#172033]">
                      {p.name}
                    </span>
                    {contact ? (
                      <span className="truncate text-[13px] text-[#66727F]">
                        {contact}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-4 sm:gap-6">
                    <span className="text-[13px] text-[#172033] sm:w-32">
                      {p.type}
                    </span>
                    <span className="text-right sm:w-24 text-[13px] tabular-nums text-[#66727F]">
                      {count === null
                        ? "Not available"
                        : count === 1
                          ? "1 merchant"
                          : `${count} merchants`}
                    </span>
                    <ArrowRight
                      className="hidden size-4 text-[#66727F] sm:block"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
