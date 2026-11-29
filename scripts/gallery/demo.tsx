import "./clock";
import React from "react";
import { createRoot } from "react-dom/client";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { CanonicalDashboard } from "@/components/dashboard/canonical-dashboard";
import { ApplicationOverview } from "@/components/applications/application-overview";
import { OpportunityWorkspace } from "@/components/opportunities/workspace";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OnlineFormDetailManagement } from "@/components/online-forms/online-form-detail-management";
import { PublicFormShell } from "@/components/online-forms/public-form-shell";
import { DocumentsListClient } from "@/app/dashboard/documents/documents-list-client";
import { MerchantDetailClient } from "@/app/dashboard/merchants/[id]/merchant-detail-client";
import { ResidualMonthPage } from "@/components/residuals/residual-month-page";
import { ResidualStandardMonth } from "@/components/residuals/residual-standard-month";
import { DeveloperSettingsPage } from "@/components/dashboard/developer-settings/page";
import { PartnerDetailPage } from "@/components/partners/partner-detail";
import { ActivityLog } from "@/components/activity/activity-log";
import {
  dashboard,
  application,
  opportunity,
  opportunityActions,
  stamp,
} from "./fixtures";
import {
  form,
  publicForm,
  documents,
  merchant,
  partner,
  activity,
} from "./portfolio";
import {
  october,
  september,
  residualView,
  standardMonth,
  merchantEconomics,
} from "./residuals";
const path = location.pathname;
// Route wrappers below use the application's existing components and page composition.
// Only read-model inputs and external service boundaries are synthetic.
const views: Record<string, React.ReactNode> = {
  "/": <CanonicalDashboard readModel={dashboard} />,
  "/opportunities": (
    <OpportunityWorkspace initial={opportunity} actions={opportunityActions} />
  ),
  "/applications": <ApplicationOverview application={application} />,
  "/online-forms": (
    <OnlineFormDetailManagement form={form} documentRequestRows={[]} />
  ),
  "/documents": <DocumentsListClient rows={documents} />,
  "/merchants": (
    <MerchantDetailClient
      economics={merchantEconomics}
      merchant={merchant}
      people={[{ userId: "demo-user", name: "Morgan Ellis" }]}
    />
  ),
  "/residuals": (
    <ResidualMonthPage
      view={residualView}
      results={{ draft: null, published: october, previous: september }}
      approval={{ name: "Morgan Ellis", authorized: true, pending: null }}
      initialTab="results"
    />
  ),
  "/residuals/statement": <ResidualStandardMonth {...standardMonth} />,
  "/developers": <DeveloperSettingsPage section="credentials" />,
  "/partners": <PartnerDetailPage detail={partner} initialTab="merchants" />,
  "/activity": (
    <div className="mx-auto max-w-[1180px] px-4 py-6 md:px-6">
      <header className="mb-5 min-w-0">
        <h1
          className="text-pretty text-[26px] font-medium leading-tight tracking-[-0.01em] text-[#172033]"
          style={{
            fontFamily:
              "var(--font-fraunces), Georgia, 'Times New Roman', serif",
          }}
        >
          Activity
        </h1>
        <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
          A history of meaningful activity across Two of Swords — who did what,
          when, and for which business.
        </p>
      </header>
      <ActivityLog asOf={stamp} isTruncated={false} items={activity} />
    </div>
  ),
};
const view =
  path === "/forms/demo-retail" ? (
    <PublicFormShell {...publicForm} />
  ) : (
    <DashboardShell
      role={path === "/residuals/statement" ? "standard" : "admin"}
      accountScope="demo-workspace:demo-user"
    >
      {views[path] ?? <p>View not included in the read-only gallery.</p>}
    </DashboardShell>
  );
createRoot(document.getElementById("root")!).render(
  <TooltipProvider>{view}</TooltipProvider>,
);
