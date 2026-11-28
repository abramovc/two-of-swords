import {readMerchantEconomics} from "@/modules/residuals/economics-queries";
import { readPublishedMerchant } from "@/modules/residuals/published-queries";
import { auth } from "@clerk/nextjs/server";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import {withPartnerDb} from "@/modules/partners/database";
import { listEligibleApplicationAssignees } from "@/modules/applications/responsibility";
import { partnerAccessSql } from "@/modules/partners/queries";
import { monthBackHref, parseMerchantOrigin } from "@/modules/residuals/merchant-return";
import { getDb } from "@/db/client";
import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import { getMerchantDetailForAppContext } from "@/modules/merchants/queries";

import { readMerchantAccounts } from "@/modules/merchants/account-queries";
import { MerchantDetailClient } from "./merchant-detail-client";

type MerchantDetailPageProps = {
  searchParams?: Promise<{ from?: string | string[]; view?: string | string[] }>;
  params: Promise<{
    id: string;
  }>;
};

export default async function MerchantDetailPage({
  params,
  searchParams,
}: MerchantDetailPageProps) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const merchant = await getMerchantDetailForAppContext({
    merchantId: id,
    appContext,
  });

  if (!merchant) {
    notFound();
  }

  const accounts = await readMerchantAccounts(id, appContext);
  if (!accounts) notFound();
  let back: { href: string; label: string } | undefined;
  const search = await searchParams;
  const origin = parseMerchantOrigin(search?.from, search?.view);
  if (origin?.kind === "partner") {
    const partner = await withPartnerDb(async db => (await db.query<{ id: string; name: string }>(
      `select p.id,p.name from earnings_payees p where p.organization_id=$1 and p.id=$3 and ${partnerAccessSql}`,
      [appContext.organization.id, appContext.user.id, origin.id],
    )).rows[0]);
    if (partner) back = {
      href: `/partners/${partner.id}?tab=${origin.tab}`,
      label: appContext.membership.role === "admin" ? `Back to ${partner.name}` : "Back to My Economics",
    };
  }
  if (origin?.kind === "month") back = {
    href: monthBackHref(origin.month, origin.view),
    label: `Back to ${formatMonth(`${origin.month}-01`)}`,
  };
  const people = (
    await listEligibleApplicationAssignees(getDb(), {
      organizationId: appContext.organization.id,
      userId: appContext.user.id,
    })
  ).map((person) => ({
    userId: person.userId,
    name: person.name?.trim() || person.email,
  }));
  const economics = await withPartnerDb((db) =>
    readMerchantEconomics(
      db,
      {
        organizationId: appContext.organization.id,
        userId: appContext.user.id,
      },
      id,
    ),
  );
  const { userId: clerkUserId } = await auth();
  const published = clerkUserId
    ? await withPartnerDb((db) =>
        readPublishedMerchant(
          db,
          {
            organizationId: appContext.organization.id,
            userId: appContext.user.id,
            clerkUserId,
          },
          id,
        ),
      )
    : null;
  if (published && !published.ok && published.error === "denied") notFound();
  const residualMonths = published?.ok ? published.value : [];
  return (
    <MerchantDetailClient
      residualUnavailable={!published?.ok}
      residualMonths={residualMonths}
      economics={economics}
      merchant={merchant}
      accounts={accounts}
      back={back}
      people={people}
    />
  );
}
