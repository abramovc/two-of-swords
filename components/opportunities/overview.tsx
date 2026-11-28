"use client";
// Presentation port of pinned v0 bd5bc42d, with the approved truthful-state adaptations.
import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { recordSectionHeading as sectionHeading } from "@/components/workspace/record-presentation";
import {
  overviewWorkingFact,
  overviewAddress,
  type OverviewFact,
  type OverviewSource,
} from "@/modules/opportunities/overview-working";
import {
  evidenceDate,
  type EvidencePage,
  type EvidenceRow,
  type ReportedEvidence,
} from "@/modules/opportunities/reported-evidence";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
import type { OpportunityFieldId } from "@/modules/opportunities/reference";
import { normalizeWebsite } from "@/modules/opportunities/website-state";
import {
  overviewReportLabel,
  overviewJurisdiction,
} from "@/modules/opportunities/overview-evidence";
import { EvidenceGroupView } from "./reported-evidence";
import type { WorkspaceActions } from "./use-workspace";
const focusRing =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const valueText = "text-pretty text-[15px] leading-relaxed text-[#172033]";
const unsetText = "text-[15px] leading-relaxed text-[#66727F]";
const metaText = "text-[13px] leading-5 text-[#66727F]";
const differsText = "text-[13px] font-medium leading-5 text-[#B45309]";

const sourceLabel = (sources: OverviewSource[]) =>
  sources.length === 1 ? sources[0].name : "Source details";
const needsDisclosure = (
  sources: OverviewSource[],
  others?: OverviewFact["reports"],
) =>
  sources.length > 1 ||
  sources.some((s) => s.detail || s.asReported) ||
  Boolean(others?.length);

function SourceList({ sources }: { sources: OverviewSource[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {sources.map((s, i) => (
        <li key={`${s.name}-${i}`} className="flex flex-col">
          <span className="text-[13px] font-medium leading-5 text-[#36424F]">
            {s.name}
          </span>
          {s.asReported && (
            <span className={metaText}>
              Reported as &ldquo;{s.asReported}&rdquo;
            </span>
          )}
          {s.detail && <span className={metaText}>{s.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

/* One fact with compact, click-to-open access to what supports it. Sources and
   any differing reports open inline beneath the value, keyboard and touch alike. */
function FactBlock({
  children,
  sources,
  attribution,
  otherReports,
  othersLabel = "Also reported",
}: {
  children: ReactNode;
  sources: OverviewSource[];
  attribution?: string;
  otherReports?: OverviewFact["reports"];
  othersLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const disclose = needsDisclosure(sources, otherReports);
  const hasOthers = Boolean(otherReports?.length);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {children}
      {(sources.length > 0 || attribution || hasOthers) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {attribution && <span className={metaText}>{attribution}</span>}
          {hasOthers && <span className={differsText}>Other reports</span>}
          {sources.length > 0 &&
            (disclose ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                  "group -mx-1 inline-flex items-center gap-1 rounded-sm px-1 text-[13px] leading-5 text-[#66727F] transition-colors hover:text-[#0F766E]",
                  focusRing,
                )}
              >
                {sourceLabel(sources)}
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform",
                    open && "rotate-180",
                  )}
                  strokeWidth={1.75}
                  aria-hidden
                />
              </button>
            ) : (
              <span className={metaText}>{sources[0].name}</span>
            ))}
          {sources.length === 0 && hasOthers && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((o) => !o)}
              className={cn(
                "group -mx-1 inline-flex items-center gap-1 rounded-sm px-1 text-[13px] leading-5 text-[#66727F] transition-colors hover:text-[#0F766E]",
                focusRing,
              )}
            >
              View reports
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  open && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>
          )}
        </div>
      )}
      {open && (
        <div
          id={panelId}
          className="mt-2 flex flex-col gap-4 rounded-lg border border-[#E3E8EE] px-4 py-3"
        >
          {sources.length > 0 && <SourceList sources={sources} />}
          {otherReports?.map((r) => (
            <div
              key={`${r.value}:${r.source}`}
              className="flex flex-col gap-1.5"
            >
              <span className="text-[12px] font-medium uppercase tracking-[0.04em] text-[#8A95A3]">
                {othersLabel}
              </span>
              <span className="text-[14px] leading-relaxed text-[#36424F]">
                {r.value}
              </span>
              <SourceList sources={[{ name: r.source }]} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5 py-8">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className={sectionHeading}>
          {title}
        </h2>
        {meta && <p className={metaText}>{meta}</p>}
      </div>
      {children}
    </section>
  );
}

function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-[180px_1fr]"
    >
      {children}
    </dl>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-[13px] leading-6 text-[#66727F]">{label}</dt>
      <dd className="-mt-4 min-w-0 sm:mt-0">{children}</dd>
    </div>
  );
}

function FactValue({
  fact,
  website = false,
}: {
  fact: OverviewFact;
  website?: boolean;
}) {
  const link =
    website && fact.value !== "No website"
      ? normalizeWebsite(fact.value)
      : null;
  const safeLink =
    link && !/\.(?:test|example|invalid)$/.test(link.value) ? link : null;
  return (
    <FactBlock
      sources={fact.sources}
      attribution={fact.attribution}
      otherReports={fact.reports}
      othersLabel="Reported, not the current answer"
    >
      {safeLink ? (
        <a
          href={safeLink.url}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "w-fit break-all rounded-sm text-[15px] font-medium leading-relaxed text-[#0F766E] hover:underline",
            focusRing,
          )}
        >
          {fact.value}
        </a>
      ) : (
        <p
          className={cn(
            fact.value && !fact.unavailable ? valueText : unsetText,
            "break-words",
          )}
        >
          {fact.code ? (
            <>
              <span className="font-mono text-[14px]">{fact.code}</span> ·{" "}
            </>
          ) : null}
          {fact.unavailable
            ? "Classification unavailable"
            : fact.value || fact.empty}
        </p>
      )}
    </FactBlock>
  );
}
function ReportValue({ row }: { row: EvidenceRow }) {
  const d = row.detail;
  const readable =
    d?.kind === "person" || d?.kind === "registered_role"
      ? overviewReportLabel(d.role)
      : d?.kind === "formation" || d?.kind === "registration-date"
        ? [
            d.kind === "formation" ? "Formed" : "Registered",
            evidenceDate(d.date),
            overviewJurisdiction(d.jurisdiction),
          ]
            .filter(Boolean)
            .join(" · ")
        : row.topic === "structure"
          ? overviewReportLabel(row.value)
          : row.value;
  const literal =
    d?.kind === "person" || d?.kind === "registered_role" ? d.role : row.value;
  if (
    d?.kind === "classification" &&
    (d.code === "999999" ||
      /^(insufficient data|unavailable)$/i.test(d.description))
  )
    return (
      <FactBlock
        sources={[
          {
            name: row.source,
            detail: `Reported literally: ${[d.code, d.description].filter(Boolean).join(" · ")}`,
          },
        ]}
      >
        <p className={unsetText}>Classification unavailable</p>
      </FactBlock>
    );
  return (
    <FactBlock
      sources={[
        {
          name: row.source,
          ...(readable !== literal ? { asReported: literal } : {}),
        },
      ]}
    >
      <p className={cn(valueText, "break-words")}>
        {d?.kind === "classification" && d.code ? (
          <>
            <span className="font-mono text-[14px]">{d.code}</span>
            {d.description
              ? ` · ${d.description}`
              : " · Description not reported"}
          </>
        ) : d?.kind === "person" || d?.kind === "registered_role" ? (
          d.name
        ) : d?.kind === "address" ? (
          d.address
        ) : (
          readable
        )}
      </p>
      {d?.kind === "person" || d?.kind === "registered_role" ? (
        <>
          <p className="text-[14px] leading-relaxed text-[#36424F]">
            {readable}
            {d.filing ? ` (${d.filing})` : ""}
          </p>
          <p className={metaText}>
            {d.kind === "registered_role"
              ? "Filing entry; not linked to a person record"
              : d.identity.startsWith("unidentified:")
                ? "Report without an established person identity"
                : "Reported person record; ownership not verified"}
          </p>
        </>
      ) : null}
      {d?.kind === "address" ? (
        <>
          {d.notes.map((n) => (
            <p key={n} className={differsText}>
              {n}
            </p>
          ))}
        </>
      ) : null}
    </FactBlock>
  );
}
function FilingCard({ row }: { row: EvidenceRow }) {
  const f = row.filing;
  if (!f) return <ReportValue row={row} />;
  const status = f.standing
    ? overviewReportLabel(f.standing)
    : "Standing not reported";
  const formattedLiterals = [
    f.standing,
    f.substatus,
    f.entityType,
    ...f.officers.map((o) => o.role),
  ].filter((v) => overviewReportLabel(v) !== v);
  const active = f.standing.toLowerCase() === "active";
  const warning = f.conflict || /not.in.good.standing/i.test(f.standing);
  return (
    <li className="flex flex-col gap-4 rounded-xl border border-[#E3E8EE] px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h3 className="flex flex-wrap items-baseline gap-2 text-[15px] font-semibold text-[#172033]">
          {f.jurisdiction}
          {f.relationship ? (
            <span className="text-[14px] font-normal text-[#66727F]">
              {f.relationship}
            </span>
          ) : null}
        </h3>
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 text-[15px] font-semibold",
              warning
                ? "text-[#B45309]"
                : active
                  ? "text-[#1B7F45]"
                  : "text-[#66727F]",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                warning
                  ? "bg-[#D97706]"
                  : active
                    ? "bg-[#16A34A]"
                    : "bg-[#C9D1DB]",
              )}
            />
            {status}
          </span>
          {f.substatus ? (
            <span className="text-[14px] text-[#4A5868]">
              {overviewReportLabel(f.substatus)}
            </span>
          ) : null}
        </span>
      </div>
      {f.statusDetails &&
      f.statusDetails.toLowerCase() !== f.standing.toLowerCase() ? (
        <p className="-mt-2 text-pretty text-[13px] leading-5 text-[#4A5868]">
          {f.statusDetails}
        </p>
      ) : null}
      {f.conflict ? (
        <p className={differsText}>Reports differ for this filing</p>
      ) : null}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[164px_1fr]">
        {[
          [
            "Registered",
            f.registeredOn ? evidenceDate(f.registeredOn) : "Not reported",
          ],
          ["File number", f.fileNumber || "Not reported"],
          ...(f.entityType
            ? [["Entity type", overviewReportLabel(f.entityType)]]
            : []),
        ].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[13px] leading-6 text-[#66727F]">{label}</dt>
            <dd
              className={cn(
                "-mt-3 break-words leading-6 text-[#172033] sm:mt-0",
                label === "File number"
                  ? "font-mono text-[13px]"
                  : "text-[14px]",
              )}
            >
              {value}
            </dd>
          </div>
        ))}
        <div className="contents">
          <dt className="text-[13px] leading-6 text-[#66727F]">
            Registered agent
          </dt>
          <dd className="-mt-3 min-w-0 sm:mt-0">
            {f.agents.length ? (
              f.agents.map((a, i) => (
                <div key={i}>
                  <p className="text-[14px] leading-6 text-[#172033]">
                    {a.name}
                  </p>
                  {a.address ? (
                    <p className="text-[13px] leading-5 text-[#4A5868]">
                      {a.address}
                    </p>
                  ) : null}
                </div>
              ))
            ) : (
              <span className="text-[14px] leading-6 text-[#66727F]">
                Not reported
              </span>
            )}
          </dd>
        </div>
        {f.officers.length ? (
          <div className="contents">
            <dt className="text-[13px] leading-6 text-[#66727F]">
              Officer entries
            </dt>
            <dd className="-mt-3 flex min-w-0 flex-col gap-1 sm:mt-0">
              <ul>
                {f.officers.map((o, i) => (
                  <li key={i} className="text-[14px] leading-6 text-[#172033]">
                    {o.name}{" "}
                    <span className="text-[#66727F]">
                      · {overviewReportLabel(o.role)}
                    </span>
                  </li>
                ))}
              </ul>
              <span className={metaText}>
                As listed on the filing; not linked to a person record
              </span>
            </dd>
          </div>
        ) : null}
      </dl>
      {f.detailNotice ? <p className={metaText}>{f.detailNotice}</p> : null}
      <FactBlock
        sources={[
          {
            name: row.source,
            ...(formattedLiterals.length
              ? { asReported: [...new Set(formattedLiterals)].join("; ") }
              : {}),
          },
        ]}
      >
        {null}
      </FactBlock>
    </li>
  );
}
function ReportRows({
  page,
  filter,
}: {
  page: EvidencePage;
  filter?: (r: EvidenceRow) => boolean;
}) {
  if (page.rows.length && page.rows.every((r) => r.detail?.kind === "address"))
    return (
      <Rows>
        {page.rows.map((r, i) => (
          <Row
            key={`${page.offset}:${i}`}
            label={
              r.detail?.kind === "address"
                ? r.detail.roles.join(" · ")
                : "Role not reported"
            }
          >
            <ReportValue row={r} />
          </Row>
        ))}
      </Rows>
    );
  return (
    <div className="flex flex-col gap-3">
      {page.rows.filter(filter ?? (() => true)).map((r, i) => (
        <ReportValue key={`${page.offset}:${i}`} row={r} />
      ))}
    </div>
  );
}
function Subgroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 border-t border-[#E3E8EE] pt-5">
      <h3 className="text-[13px] font-medium leading-5 text-[#36424F]">
        {title}
      </h3>
      {children}
    </div>
  );
}
export function OpportunityOverview({
  data,
  evidence,
  load,
}: {
  data: OpportunityWorkspaceData;
  evidence: ReportedEvidence;
  load: WorkspaceActions["evidence"];
}) {
  const fact = (id: OpportunityFieldId) => overviewWorkingFact(data, id);
  const page = (
    group: keyof ReportedEvidence["groups"],
    render: (page: EvidencePage) => ReactNode,
    empty: string,
  ) => (
    <EvidenceGroupView
      key={`${evidence.key}:${group}`}
      initial={
        group === "registrations" &&
        evidence.groups[group].notice === "No registration evidence reported."
          ? {
              ...evidence.groups[group],
              notice:
                "No filing records in this enrichment. This doesn’t establish that none exist.",
            }
          : evidence.groups[group]
      }
      group={group}
      sourceKey={evidence.key}
      load={load}
      render={render}
      empty={empty}
      fullWidth
    />
  );
  const ownerNameParts = [fact("owner_first_name"), fact("owner_last_name")];
  const ownerName: OverviewFact = {
    value: ownerNameParts
      .map((f) => f.value)
      .filter(Boolean)
      .join(" "),
    attribution: [
      ...new Set(ownerNameParts.map((f) => f.attribution).filter(Boolean)),
    ].join(" · "),
    sources: [
      ...new Map(
        ownerNameParts
          .flatMap((f) => f.sources)
          .map((s) => [JSON.stringify(s), s]),
      ).values(),
    ],
    reports: ownerNameParts.flatMap((f) => f.reports),
    empty: ownerNameParts.some((f) => f.empty === "Not set")
      ? "Not set"
      : "Not saved",
  };
  const owners = [
    { label: "Owner", fact: ownerName },
    ...(
      [
        ["Title", "owner_title"],
        ["Ownership", "owner_ownership_pct"],
        [
          "Additional owners with 25%+ ownership?",
          "has_additional_owners_25_pct",
        ],
      ] as const
    ).map(([label, id]) => ({ label, fact: fact(id) })),
  ];
  const hasOwners = owners.some(
    (o) => o.fact.value || o.fact.attribution || o.fact.reports.length,
  );
  const formationRows = evidence.summary.formation.filter(
    (r) => r.detail?.kind === "formation",
  );
  const formed = formationRows.filter(
    (r) =>
      !(
        r.detail?.kind === "formation" &&
        !r.detail.jurisdiction &&
        formationRows.some(
          (other) =>
            other.detail?.kind === "formation" &&
            other.detail.jurisdiction &&
            other.detail.date === (r.detail as { date: string }).date,
        )
      ),
  );
  return (
    <>
      {data.application ? (
        <p
          role="note"
          className="mt-8 rounded-lg border border-[#B7DCD6] px-4 py-3 text-pretty text-[14px] leading-relaxed text-[#0F5F59]"
        >
          This Opportunity became an Application. Details here are a historical
          snapshot — see the Application for current information.
        </p>
      ) : null}
      <Section title="Registrations">
        <Rows label="Business identity">
          {(
            [
              ["Legal name", "business_legal_name"],
              ["DBA", "business_dba"],
              ["Start date", "business_start_date"],
              ["State filed", "state_filed"],
              ["Structure", "company_structure"],
            ] as const
          ).map(([label, id]) => (
            <Row key={id} label={label}>
              <FactValue fact={fact(id)} />
              {id === "company_structure" && !fact(id).value
                ? evidence.summary.structures.map((r, i) => (
                    <div key={i} className="mt-2">
                      <FactBlock sources={[{ name: r.source }]}>
                        <p className="text-[14px] text-[#36424F]">
                          Reported as {overviewReportLabel(r.value)}
                        </p>
                      </FactBlock>
                    </div>
                  ))
                : null}
            </Row>
          ))}
          <Row label="Formed">
            {formed.length ? (
              <div className="flex flex-col gap-3">
                {formed.length > 1 ? (
                  <p className={differsText}>
                    Formation reports differ or are incomplete
                  </p>
                ) : null}
                {formed.map((r, i) => (
                  <FactBlock
                    key={i}
                    sources={[
                      {
                        name: r.source,
                        ...(r.detail?.kind === "formation" &&
                        overviewJurisdiction(r.detail.jurisdiction) !==
                          r.detail.jurisdiction
                          ? { asReported: r.value }
                          : {}),
                      },
                    ]}
                  >
                    <p className={valueText}>
                      {r.detail?.kind === "formation"
                        ? [
                            overviewJurisdiction(r.detail.jurisdiction),
                            evidenceDate(r.detail.date),
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : r.value}
                    </p>
                  </FactBlock>
                ))}
              </div>
            ) : (
              <p className={unsetText}>Not established</p>
            )}
          </Row>
        </Rows>
        {evidence.groups.formation.total ? (
          <details className="group">
            <summary
              className={cn(
                "w-fit cursor-pointer rounded-sm text-[13px] text-[#66727F] hover:text-[#0F766E]",
                focusRing,
              )}
            >
              Reported structure and formation
            </summary>
            <div className="mt-3">
              {page(
                "formation",
                (p) => (
                  <ReportRows page={p} />
                ),
                "No formation reports",
              )}
            </div>
          </details>
        ) : evidence.groups.formation.notice ? (
          <p className={metaText}>{evidence.groups.formation.notice}</p>
        ) : null}
        {page(
          "registrations",
          (p) => (
            <ul aria-label="State filings" className="flex flex-col gap-3">
              {p.rows.map((r, i) => (
                <FilingCard key={`${p.offset}:${i}`} row={r} />
              ))}
            </ul>
          ),
          "No filings reported",
        )}
      </Section>
      <Section title="Addresses">
        <Rows>
          {(["legal", "business"] as const).map((kind) => (
            <Row
              key={kind}
              label={kind === "legal" ? "Legal address" : "Business address"}
            >
              <FactValue fact={overviewAddress(data, kind)} />
            </Row>
          ))}
          {fact("legal_address_same_as_business").value ||
          fact("legal_address_same_as_business").attribution ? (
            <Row label="Legal same as business">
              <FactValue fact={fact("legal_address_same_as_business")} />
            </Row>
          ) : null}
        </Rows>
        {evidence.groups.addresses.total ? (
          <Subgroup title="Other reported addresses">
            <p className={metaText}>
              Source reports; saved addresses are shown above
            </p>
            {page(
              "addresses",
              (p) => (
                <ReportRows page={p} />
              ),
              "No addresses reported",
            )}
          </Subgroup>
        ) : evidence.groups.addresses.notice ? (
          <p className={metaText}>{evidence.groups.addresses.notice}</p>
        ) : null}
      </Section>
      <Section title="People">
        {hasOwners ? (
          <div className="flex flex-col gap-4">
            <h3 className="text-[13px] font-medium leading-5 text-[#36424F]">
              Saved owner answers
            </h3>
            <Rows label="Saved owner answers">
              {owners.map((o) => (
                <Row key={o.label} label={o.label}>
                  <FactValue fact={o.fact} />
                </Row>
              ))}
            </Rows>
          </div>
        ) : null}
        {page(
          "people",
          (p) => (
            <>
              {hasOwners || p.total ? (
                <h3 className="mb-4 border-t border-[#E3E8EE] pt-5 text-[13px] font-medium text-[#36424F]">
                  Reported in filings
                </h3>
              ) : null}
              {p.rows.some((r) => r.detail?.kind === "person") ? (
                <ReportRows
                  page={p}
                  filter={(r) => r.detail?.kind === "person"}
                />
              ) : p.notice ? null : (
                <p className={unsetText}>
                  {p.total > p.rows.length
                    ? "No person records on this page"
                    : "No people reported in this enrichment"}
                </p>
              )}
              {p.rows.some((r) => r.detail?.kind === "registered_role") ? (
                <div className="mt-5">
                  <Subgroup title="Other reported parties">
                    <ReportRows
                      page={p}
                      filter={(r) => r.detail?.kind === "registered_role"}
                    />
                  </Subgroup>
                </div>
              ) : null}
            </>
          ),
          "",
        )}
      </Section>
      <Section title="Business activity">
        <Rows>
          <Row label="Products / services">
            <FactValue fact={fact("products_services_sold")} />
          </Row>
          <Row label="NAICS">
            {page(
              "naics",
              (p) => (
                <ReportRows page={p} />
              ),
              "Not reported",
            )}
          </Row>
          <Row label="MCC">
            <FactValue
              fact={{
                ...fact("business_industry"),
                empty:
                  !fact("business_industry").attribution &&
                  evidence.groups.activities.notice.includes("unavailable")
                    ? "Classification unavailable"
                    : fact("business_industry").empty,
              }}
            />
          </Row>
          <Row label="Website">
            <FactValue fact={fact("business_website")} website />
            {!fact("business_website").value ? (
              <p className={metaText}>
                {evidence.websiteState === "unavailable"
                  ? "Website reports unavailable"
                  : evidence.websiteState === "not-reported"
                    ? "No website reported"
                    : "A website was reported; no saved website is shown"}
              </p>
            ) : null}
          </Row>
        </Rows>
        {evidence.groups.activities.total ? (
          <details>
            <summary
              className={cn(
                "w-fit cursor-pointer rounded-sm text-[13px] text-[#66727F] hover:text-[#0F766E]",
                focusRing,
              )}
            >
              Reported business activity
            </summary>
            <div className="mt-3">
              {page(
                "activities",
                (p) => (
                  <ReportRows page={p} />
                ),
                "No activity reported",
              )}
            </div>
          </details>
        ) : null}
      </Section>
    </>
  );
}
