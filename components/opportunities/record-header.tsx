"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- Preserve document navigation and editor history guards. */
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { RecordHeader } from "@/components/workspace/record-presentation";
import { RecordTabs, type RecordTab } from "@/components/workspace/record-tabs";
import { workingOpportunityReference } from "@/modules/opportunities/working-state";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
import styles from "./workspace.module.css";

export function OpportunityRecordHeader({ data, current, action, notice, editing = false }: {
  data: OpportunityWorkspaceData; current: RecordTab; action: ReactNode; notice?: ReactNode; editing?: boolean;
}) {
  const reference = workingOpportunityReference(data.context, data.state);
  const value = (id: string) => reference.Business.find(row => row.id === id)?.value ?? "";
  const address = (value("business_address") ? ["business_address", "business_city", "business_state", "business_zip"]
    : ["legal_address", "legal_city", "legal_state", "legal_zip"]).map(value).filter(Boolean).join(", ");
  return <RecordHeader
    breadcrumb={<a href="/opportunities" className="-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[14px] text-[#66727F] hover:text-[#0F766E] focus-visible:outline-[#0F766E]"><ArrowLeft className="size-4" aria-hidden />Opportunities</a>}
    action={<div className="flex flex-wrap items-center gap-4">{editing ? <p role="status" className="text-[13px] text-[#6B7684]">Save or cancel to continue</p> : null}<div className={styles.primary}>{action}</div></div>}
    notice={notice}
    title={value("business_legal_name") || "Opportunity"}
    identity={<>{address ? <p className="break-words text-[15px] text-[#4A5868]">{address}</p> : null}{data.application ? <p className="text-[14px] leading-relaxed text-[#6B7684]">Application {data.application.reference} created</p> : null}</>}>
    <RecordTabs current={current} base={`/opportunities/${data.id}`} label="Opportunity sections" />
  </RecordHeader>;
}
