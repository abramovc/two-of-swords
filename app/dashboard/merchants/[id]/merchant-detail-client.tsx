"use client";

import { MerchantDocuments } from "@/components/merchants/documents";
import { MerchantOperationalControl } from "@/components/merchants/operational-controls";
import { BusinessGroupEconomics } from "@/components/merchants/business-group-economics";
import { BusinessGroupResidualCorrections } from "@/components/merchants/business-group-residual-corrections";
import type { MerchantCorrectionMonth } from "@/modules/residuals/merchant-correction-queries";
import type { MerchantEconomicsView } from "@/modules/residuals/economics-contracts";
import {Tabs,TabsList,TabsTrigger,TabsContent} from "@/components/partners/pinned/tabs";
import { MerchantAccounts, MerchantRisk } from "@/components/merchants/accounts";
import type { MerchantAccountsView } from "@/modules/merchants/accounts";
import type { MerchantPersonOption } from "@/modules/merchants/operations";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useNoteDraft } from "@/components/workspace/use-note-draft";
import { createMerchantNoteAction } from "@/modules/merchants/note-actions";
import { useConfirmedNotes } from "@/components/workspace/use-confirmed-notes";
import {
  RecordActivity,
  type ActivityViewState,
  type RecordActivityItem,
} from "@/components/workspace/record-activity";
import { Inter } from "next/font/google";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import {
  formatCompactOperationalTimestamp,
  formatOperationalTimestamp,
} from "@/lib/datetime";
import { cn } from "@/lib/utils";
import {
  merchantDetailPageContext,
  merchantDetailTimeline,
} from "@/modules/merchants/detail-presentation";
import type { MerchantDetailRecord } from "@/modules/merchants/queries";

import {
  RecordHeader,
  StandingStrip,
  StripField,
  SectionRow,
  recordPageClassName,
  recordSerif as serif,
  recordSectionHeading as sectionHeading,
} from "@/components/workspace/record-presentation";

const detailFont = Inter({ subsets: ["latin"], display: "swap" });
const focusRing =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const quietAction = cn(
  "group inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#0B5E58] disabled:cursor-not-allowed disabled:text-[#7A8696] disabled:opacity-50",
  focusRing,
);
const contextLabel =
  "text-[11px] font-medium uppercase tracking-[0.06em] text-[#7A8696]";
const recordLink = cn(
  "rounded-sm text-[#0F766E] underline-offset-4 hover:underline",
  focusRing,
);

function date(value: Date, withTime = false) {
  return formatOperationalTimestamp(new Date(value), {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime
      ? { hour: "numeric" as const, minute: "2-digit" as const }
      : {}),
  });
}

function Unavailable() {
  return (
    <span className="text-[#7A8696]">
      <span aria-hidden>—</span>
      <span className="sr-only">Unavailable</span>
    </span>
  );
}

function ContactLine({ merchant }: { merchant: MerchantDetailRecord }) {
  const items: ReactNode[] = [];
  const link = cn(
    "rounded-sm hover:text-[#0F766E] hover:underline underline-offset-4",
    focusRing,
  );
  if (merchant.businessEmail)
    items.push(
      <a key="email" href={`mailto:${merchant.businessEmail}`} className={link}>
        {merchant.businessEmail}
      </a>,
    );
  if (merchant.businessPhone)
    items.push(
      <a
        key="phone"
        href={`tel:${merchant.businessPhone.replace(/[^\d+]/g, "")}`}
        className={link}
      >
        {merchant.businessPhone}
      </a>,
    );
  if (merchant.website) {
    // Keep the safe display value even when it is not a navigable web URL.
    let href: string | undefined;
    try {
      const candidate = new URL(
        /^[a-z][a-z\d+.-]*:/i.test(merchant.website)
          ? merchant.website
          : `https://${merchant.website}`,
      );
      if (candidate.protocol === "https:" || candidate.protocol === "http:")
        href = candidate.href;
    } catch {
      /* The authoritative text still appears below. */
    }
    items.push(
      href ? (
        <a
          key="web"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={link}
        >
          {merchant.website}
        </a>
      ) : (
        <span key="web">{merchant.website}</span>
      ),
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 break-all text-[14px] text-[#66727F]">
      {items.length
        ? items.map((item, index) => (
            <span
              key={index}
              className="inline-flex min-w-0 items-center gap-2"
            >
              {index > 0 && (
                <span aria-hidden className="text-[#C9D1DA]">
                  ·
                </span>
              )}
              {item}
            </span>
          ))
        : "Contact not provided"}
    </p>
  );
}

export function MerchantDetailClient({
  merchant,
  economics,
  residualMonths,
  residualUnavailable = false,
  accounts,
  back,
  people = [],
}: {
  merchant: MerchantDetailRecord;
  economics?:MerchantEconomicsView|null;
  residualMonths?:MerchantCorrectionMonth[]|null;
  residualUnavailable?: boolean;
  accounts?: MerchantAccountsView;
  back?: {href:string;label:string};
  people?: MerchantPersonOption[];
}) {
  const router = useRouter();
  const queryTab=useSearchParams().get("tab");
  const selectedTab=residualMonths&&queryTab==="residuals"?"residuals":economics&&queryTab==="economics"?"economics":queryTab==="activity"?"activity":"overview";
  const [tab,setTab]=useState(selectedTab);
  const onTab=(next:string)=>{setTab(next);const url=new URL(window.location.href);if(next==='overview')url.searchParams.delete('tab');else url.searchParams.set('tab',next);window.history.replaceState(null,'',url);};
  const [activityView, setActivityView] = useState<ActivityViewState>({
    expanded: true,
    composing: false,
    notesOpen: false,
  });
  const activityOpen = activityView.expanded;
  const [recordOpen, setRecordOpen] = useState(false);
  const recordId = useId();
  const since = (value: Date | null) => value ? `Since ${date(value)}` : undefined;
  const noteAuthority = merchant.noteScope
    ? `${merchant.noteScope}:${merchant.applications.map((app) => app.id).sort().join(",")}`
    : undefined;
  const [confirmedNotes, confirmNote] = useConfirmedNotes(noteAuthority, merchant.notes);
  const draft = useNoteDraft(merchant.noteScope);
  const [readOnly, setReadOnly] = useState(false);
  const writable = merchant.operations.canEdit && !readOnly && draft.feedback?.error !== "read_only";
  const uncertain = !!draft.request;
  const denied = draft.feedback?.error === "denied";
  async function saveNote() {
    if ((!writable && !draft.request) || denied) return;
    await draft.save((input) => createMerchantNoteAction(merchant.id, input), (note, editable) => {
      confirmNote({
        id: note.id, merchantId: merchant.id, opportunityId: null,
        applicationId: null, applicationLabel: null, body: note.body, mentions: note.mentions,
        authorName: note.author,
        authorInitials: note.author.split(/\s+/).map(part => part[0]).join("").slice(0, 2),
        createdAt: new Date(note.createdAt),
      });
      setReadOnly(!editable);
      setActivityView(current => ({ ...current, composing: false, expanded: true }));
      router.refresh();
    });
  }
  const timeline: RecordActivityItem[] = useMemo(
    () =>
      merchantDetailTimeline({ ...merchant, notes: confirmedNotes }).map((item) => {
        const note = confirmedNotes.find(
          (note) => `note-${note.id}` === item.id,
        );
        return {
          id: note?.id ?? item.id,
          mentions: note?.mentions,
          kind: item.kind,
          text: item.text,
          who: note ? note.authorName : item.attribution,
          when: formatOperationalTimestamp(item.at),
          origin: note && !note.merchantId
            ? note.opportunityId
              ? ("Opportunity" as const)
              : ("Application" as const)
            : item.applicationId ? ("Application" as const) : undefined,
          sourceLink: item.applicationId
            ? {
                href:
                  merchant.applications.find(
                    (application) => application.id === item.applicationId,
                  )?.href ?? `/applications/${item.applicationId}`,
                label: item.applicationLabel ?? item.applicationId,
              }
            : undefined,
        };
      }),
    [merchant, confirmedNotes],
  );
  const pageContext = useMemo(
    () => merchantDetailPageContext(merchant, activityOpen, recordOpen, tab),
    [merchant, activityOpen, recordOpen, tab],
  );
  useAssistantPageContextRegistration(pageContext);
  const showLegal =
    merchant.legalName !== null && merchant.legalName.trim().toLowerCase() !==
    merchant.displayName.trim().toLowerCase();
  const processors = [
    ...new Set(
      merchant.applications.flatMap((application) =>
        application.processorTarget ? [application.processorTarget] : [],
      ),
    ),
  ];
  const products = [
    ...new Set(
      merchant.applications.map((application) => application.productName),
    ),
  ];
  const rows: { label: string; value: ReactNode; mono?: boolean }[] = [
    { label: "Record ID", value: merchant.id, mono: true },
    { label: "Primary contact", value: <Unavailable /> },
    { label: "Legal Business Name", value: merchant.legalName ?? <Unavailable /> },
    {
      label: "Processor",
      value: processors.length ? (
        <>
          {processors.join(", ")}
          <span className="block text-[12px] text-[#7A8696]">
            From linked Applications
          </span>
        </>
      ) : (
        <Unavailable />
      ),
    },
    {
      label: "Source",
      value: merchant.applications.length ? (
        "Application promotion / link"
      ) : (
        <Unavailable />
      ),
    },
    {
      label: "Applications",
      value: merchant.applications.length ? (
        <ul className="flex flex-col gap-4">
          {merchant.applications.map((application) => (
            <li key={application.id} className="flex min-w-0 flex-col gap-1">
              <Link
                href={application.href}
                className={cn(recordLink, "self-start font-mono text-[13px]")}
              >
                {application.externalReference || application.id}
                <span className="sr-only"> · Open application</span>
              </Link>
              <span className="text-[13px] text-[#66727F]">
                {application.productName} · {application.packageLabel} ·{" "}
                {application.statusLabel}
              </span>
              <Link
                href={`/documents/${application.id}`}
                className={cn(quietAction, "self-start")}
              >
                Application documents
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        "No linked Applications"
      ),
    },
    { label: "Created", value: date(merchant.createdAt) },
    { label: "Last updated", value: date(merchant.updatedAt) },
    { label: "Industry", value: <Unavailable /> },
    { label: "MCC", value: <Unavailable /> },
    { label: "EIN", value: <Unavailable /> },
    { label: "Address", value: <Unavailable /> },
    {
      label: "Products",
      value: products.length ? (
        <>
          {products.join(", ")}
          <span className="block text-[12px] text-[#7A8696]">
            Represented by linked Applications
          </span>
        </>
      ) : (
        <Unavailable />
      ),
    },
  ];

  const activity = (variant: "notes" | "feed") => (<RecordActivity
          variant={variant}
          record={{ kind: "merchant", id: merchant.id }}
          items={timeline}
          view={activityView}
          onViewChange={setActivityView}
          composer={writable || !!draft.body ? {
            body: draft.body, mentions: draft.mentions,
            onChange: draft.change,
            onSave: () => void saveNote(),
            onCancel: () => {
              if (draft.cancel()) setActivityView(current => ({ ...current, composing: false }));
            },
            pending: draft.pending,
            readOnly: !draft.ready || !writable || uncertain || denied,
            saveDisabled: !draft.ready || denied || (!writable && !draft.request),
            cancelDisabled: uncertain || !draft.ready,
            saveLabel: uncertain ? "Check save" : "Save note",
            feedback: draft.feedback ? <p role="alert" className="mt-2 text-[12px] text-[#9A6700]">
              {draft.feedback.message}
              {denied && <button type="button" onClick={() => window.location.reload()} className="ml-2 text-[#0F766E] underline">Reload Merchant</button>}
            </p> : undefined,
          } : undefined}
        />);

  return (
    <Tabs value={tab} onValueChange={onTab} className={cn(detailFont.className, recordPageClassName,"gap-8")} asChild>
    <main>
      <RecordHeader
        className="pb-0"
        breadcrumb={
          <Link
            href={back?.href ?? "/merchants"}
            className={cn(
              "-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[14px] text-[#66727F] transition-colors hover:text-[#0F766E]",
              focusRing,
            )}
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
            {back?.label ?? "Merchants"}
          </Link>
        }
        title={merchant.displayName}
        identity={
          <>
            {showLegal && (
              <p className="break-words text-[15px] text-[#536170]">
                {merchant.legalName}
              </p>
            )}
            <div className="flex min-h-8 flex-wrap items-center gap-x-8 gap-y-2">

              <p className="flex min-w-0 items-center gap-2">
                <span className={contextLabel}>Owner</span>
                <span className="break-words text-[15px] text-[#172033]">
                  {merchant.ownerName}
                </span>
              </p>
              {accounts && <MerchantRisk merchantId={merchant.id} operations={merchant.operations} view={accounts} />}
            </div>
            <ContactLine merchant={merchant} />
          </>
        }
      >

      <div className="border-b border-[#E5EAF0]">
        <TabsList aria-label="Merchant sections" className="h-10 justify-start gap-2 rounded-none bg-white p-0">
          {[{value:'overview',label:'Overview'},...(residualMonths?[{value:'residuals',label:'Residuals'}]:[]),...(economics?[{value:'economics',label:'Economics'}]:[]),{value:'activity',label:'Activity'}].map(t=>(
            <TabsTrigger key={t.value} value={t.value} className="relative h-10 flex-none rounded-none border-0 bg-white px-4 text-[13px] text-sidebar-muted shadow-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-[inset_0_-2px_0_#0F766E]">{t.label}</TabsTrigger>
          ))}
        </TabsList>
      </div>
      </RecordHeader>
      <TabsContent value="overview" className="mt-0 data-[state=active]:flex data-[state=active]:flex-col">
        <div className="border-b border-[#C9D1DB] pb-8">
        <StandingStrip label="Merchant standing" className="mt-0">
          <StripField index={0} label="Status" meta={merchant.operations.statusReason ?? since(merchant.operations.statusSince)}>
            <MerchantOperationalControl merchantId={merchant.id} operations={merchant.operations} field="status" strip />
          </StripField>
          <StripField index={1} label="Waiting on" meta={since(merchant.operations.waitingSince)}>
            <MerchantOperationalControl merchantId={merchant.id} operations={merchant.operations} field="waitingOn" strip />
          </StripField>
          <StripField index={2} label="Assignee" meta={since(merchant.operations.assigneeSince)}>
            <MerchantOperationalControl merchantId={merchant.id} operations={merchant.operations} field="assigneeUserId" people={people} strip />
          </StripField>
          <StripField index={3} label="Last activity">
            <span className="block text-[14px]">
              {formatCompactOperationalTimestamp(merchant.lastActivityAt) ?? (
                <Unavailable />
              )}
            </span>
          </StripField>
        </StandingStrip>
        </div>
      <div className="flex flex-col divide-y divide-[#EEF2F6] border-b border-[#C9D1DB]">
        <SectionRow title="Revenue">
          {merchant.revenueKind === "est" ? (
            <div>
              <p className="flex flex-wrap items-baseline gap-2">
                <span
                  style={serif}
                  className="text-[22px] tracking-[-0.01em] text-[#172033]"
                >
                  {merchant.revenueDisplay}
                </span>
                <span className="text-[13px] text-[#7A8696]">
                  · eMRR
                  <span className="sr-only">
                    {" "}
                    (estimated monthly recurring revenue)
                  </span>
                </span>
              </p>
              <p className="mt-1 text-[13px] text-[#7A8696]">
                {merchant.revenueBasis}
              </p>
            </div>
          ) : (
            <p className="text-[14px] text-[#7A8696]">
              Not available
            </p>
          )}
        </SectionRow>

        {accounts && <MerchantAccounts merchantId={merchant.id} operations={merchant.operations} view={accounts} />}

        <MerchantDocuments
          key={merchant.noteScope}
          merchantId={merchant.id}
          scope={merchant.noteScope ?? merchant.id}
          editable={merchant.operations.canEdit}
          documents={merchant.documents ?? []}
          maxUploadBytes={merchant.documentMaxUploadBytes ?? 10 * 1024 * 1024}
        />

        {activity("notes")}

        <section
          aria-label="Record details"
          className="flex flex-col gap-4 py-8"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <h2>
              <button
                type="button"
                aria-expanded={recordOpen}
                aria-controls={recordId}
                onClick={() => setRecordOpen(!recordOpen)}
                className={cn(
                  "group -mx-1 inline-flex min-h-8 items-center gap-1.5 self-start rounded px-1 transition-colors hover:text-[#0F766E]",
                  sectionHeading,
                  focusRing,
                )}
              >
                Record details
                <ChevronDown
                  className={cn(
                    "size-4 text-[#8A95A3] transition-transform group-hover:text-[#0F766E]",
                    recordOpen && "rotate-180",
                  )}
                  strokeWidth={1.75}
                  aria-hidden
                />
              </button>
            </h2>
            <p className="text-[13px] text-[#66727F]">
              IDs, source and timestamps
            </p>
          </div>
          {recordOpen && (
            <dl
              id={recordId}
              className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[180px_1fr]"
            >
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-[13px] text-[#66727F]">{row.label}</dt>
                  <dd
                    className={cn(
                      "min-w-0 break-words text-[14px] text-[#172033]",
                      row.mono && "font-mono text-[13px]",
                    )}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>
      </TabsContent>
      {economics&&<TabsContent value="economics" className="mt-0"><BusinessGroupEconomics key={JSON.stringify(economics.terms)} data={economics}/></TabsContent>}
      {residualMonths&&<TabsContent value="residuals" className="mt-0">{residualUnavailable ? <p role="status" className="py-6 text-sm text-muted-foreground">Residuals unavailable. Refresh to try again.</p> : <BusinessGroupResidualCorrections merchantId={merchant.id} months={residualMonths}/>}</TabsContent>}
      <TabsContent value="activity" className="mt-0"><div className="border-b border-[#C9D1DB]">{activity("feed")}</div></TabsContent>
    </main>
    </Tabs>
  );
}
