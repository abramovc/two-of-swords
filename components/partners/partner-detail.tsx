"use client";
import { PartnerEarnings } from "./partner-earnings";
import type {
  PublicationRead,
  PublishedEarningsMonth,
} from "@/modules/residuals/published-contracts";

import { useId, useState, type FormEvent } from "react";
import type { PartnerDetail, PartnerRow } from "@/modules/partners/contracts";
import { DetailHeader, MetaItem, pageMain } from "./pinned/page-shell";
import {
  FormPanel,
  inputClass,
  labelClass,
  errorClass,
} from "./pinned/term-controls";
import { PartnerEconomics } from "./partner-economics";
import { PartnerAgreements } from "./partner-agreements";
import { PartnerMerchants } from "./partner-merchants";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./pinned/tabs";
import { usePartnerSave, SaveControls } from "./forms";
import { IdentityEditor } from "./mutations";
type Partner = PartnerRow & { contactName: string; type: string };
const TABS = [
  { value: "economics", label: "Economics" },
  { value: "earnings", label: "Earnings" },
  { value: "merchants", label: "Merchants" },
  { value: "agreements", label: "Agreements" },
] as const;
type PartnerTab = (typeof TABS)[number]["value"];
const parseTab = (v?: string): PartnerTab =>
  TABS.some((t) => t.value === v) ? (v as PartnerTab) : "economics";

const linkButton =
  "font-medium text-[#0F766E] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function PartnerDetailPage({
  detail,
  initialTab,
  earnings,
}: {
  detail: PartnerDetail;
  initialTab?: string;
  earnings?: PublicationRead<PublishedEarningsMonth[]> | null;
}) {
  const isAdmin = detail.admin;
  const partner: Partner = {
    ...detail.partner,
    name: detail.partner.businessName || detail.partner.name,
    contactName: detail.partner.name,
    type: detail.partner.kind === "agent" ? "Agent" : "Referral Partner",
  };
  const [tab, setTab] = useState<PartnerTab>(parseTab(initialTab));
  const [editingContact, setEditingContact] = useState(false);
  const [editingIdentity, setEditingIdentity] = useState(false);
  const onTab = (value: string) => {
    const next = parseTab(value);
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "economics") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };

  const contact = [partner.contactName, partner.email, partner.phone]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className={pageMain}>
      <DetailHeader
        backHref={isAdmin ? "/partners" : "/residuals"}
        backLabel={isAdmin ? "Partners" : "Residuals"}
        eyebrow={isAdmin ? "Partner" : "My Economics"}
        title={partner.name}
        meta={
          <>
            <MetaItem label="Type">{partner.type}</MetaItem>
            {isAdmin && (
              <MetaItem label="Contact">
                {contact ? (
                  <span className="flex flex-wrap items-center gap-x-2">
                    {contact}
                    {!editingContact && (
                      <button
                        type="button"
                        className={linkButton}
                        onClick={() => setEditingContact(true)}
                      >
                        Edit
                      </button>
                    )}
                  </span>
                ) : editingContact ? (
                  <span className="text-[#66727F]">Adding contact</span>
                ) : (
                  <button
                    type="button"
                    className={linkButton}
                    onClick={() => setEditingContact(true)}
                  >
                    Add contact
                  </button>
                )}
              </MetaItem>
            )}
            {isAdmin && (
              <MetaItem label="Workspace access">
                <AccessSummary partner={partner} />{" "}
                <button
                  type="button"
                  className={linkButton}
                  onClick={() => setEditingIdentity(true)}
                >
                  Manage identity
                </button>
              </MetaItem>
            )}
          </>
        }
      />

      {isAdmin && editingContact && (
        <ContactForm
          partner={partner}
          onDone={() => setEditingContact(false)}
        />
      )}

      {isAdmin && editingIdentity && (
        <IdentityEditor
          key={partner.stamp}
          detail={detail}
          close={() => setEditingIdentity(false)}
        />
      )}

      <Tabs value={tab} onValueChange={onTab} className="flex flex-col gap-8">
        <div className="overflow-x-auto border-b border-[#E5EAF0]">
          <TabsList
            aria-label="Partner sections"
            className="h-10 justify-start gap-2 rounded-none bg-white p-0"
          >
            {TABS.map((t) => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="relative h-10 flex-none rounded-none border-0 bg-white px-4 text-[13px] text-sidebar-muted shadow-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-[inset_0_-2px_0_hsl(var(--primary))]"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="economics" className="mt-0">
          <PartnerEconomics detail={detail} />
        </TabsContent>
        <TabsContent value="earnings" className="mt-0">
          <PartnerEarnings result={earnings} partnerId={partner.id} />
        </TabsContent>
        <TabsContent value="merchants" className="mt-0">
          <PartnerMerchants
            merchants={detail.merchants}
            count={detail.merchants.length}
            partnerId={partner.id}
          />
        </TabsContent>
        <TabsContent value="agreements" className="mt-0">
          <PartnerAgreements detail={detail} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function ContactForm({
  partner,
  onDone,
}: {
  partner: Partner;
  onDone: () => void;
}) {
  const id = useId();
  const save = usePartnerSave();
  const [expectedStamp] = useState(partner.stamp);
  const [contactName, setContactName] = useState(partner.contactName ?? "");
  const [email, setEmail] = useState(partner.email ?? "");
  const [phone, setPhone] = useState(partner.phone ?? "");
  const [submitted, setSubmitted] = useState(false);
  const emailError =
    email.trim() && !EMAIL_RE.test(email.trim())
      ? "Enter a valid email."
      : null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (emailError) return;
    if (!contactName.trim()) return;
    void save.submit(
      {
        operation: "editPartner",
        payeeId: partner.id,
        expectedStamp,
        name: contactName.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        businessName: partner.businessName,
      },
      onDone,
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="mb-8">
      <FormPanel title="Contact">
        <fieldset disabled={save.locked} className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-name`} className={labelClass}>
              Contact name
            </label>
            {submitted && !contactName.trim() && (
              <p role="alert" className={errorClass}>
                Enter a contact name.
              </p>
            )}
            <input
              id={`${id}-name`}
              autoComplete="name"
              className={inputClass}
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-email`} className={labelClass}>
              Email
            </label>
            <input
              id={`${id}-email`}
              type="email"
              autoComplete="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={submitted && !!emailError}
              aria-describedby={
                submitted && emailError ? `${id}-email-err` : undefined
              }
            />
            {submitted && emailError && (
              <p id={`${id}-email-err`} role="alert" className={errorClass}>
                {emailError}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-phone`} className={labelClass}>
              Phone
            </label>
            <input
              id={`${id}-phone`}
              type="tel"
              autoComplete="tel"
              className={inputClass}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </fieldset>
        <SaveControls {...save} cancel={onDone} label="Save contact" />
      </FormPanel>
    </form>
  );
}

/* Informational only. Invitations are managed from the global Invite user flow. */
function AccessSummary({ partner }: { partner: Partner }) {
  return <span>{partner.access ?? "No access"}</span>;
}
