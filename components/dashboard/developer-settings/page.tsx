"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@clerk/nextjs";
import { Plus } from "lucide-react";
import { Button } from "./button";
import { usePathname, useSearchParams } from "next/navigation";
import { DevelopersHeader, type DevelopersSection } from "./developers-header";
import { parseEnvironment, type Environment } from "./environment";
import { useCredentialController } from "../developer-settings-modal";
import { CredentialEmpty, CredentialList } from "./credential-list";
import { AccessNotice, DeniedNotice, EnvironmentSummary, IssuingNotice, ResultNotice, SecretPanel, ServiceError } from "./notices";
import type { Confirmation, NoticeKind } from "./presentation";
import { CreateKeyPanel } from "./key-name";
import { useCredentialNames } from "./use-credential-names";
import { normalizeName } from "@/modules/partner-access/credential-name";

export function DeveloperSettingsPage({section: suppliedSection, apiBaseUrls = {}}: {
  section?: DevelopersSection; apiBaseUrls?: Partial<Record<Environment, string>>;
}) {
  const { userId, sessionId, isLoaded } = useAuth();
  const pathname = usePathname();
  const section = suppliedSection ?? (pathname === "/developers/logs" ? "logs" : "credentials");
  const searchParams = useSearchParams();
  const environment = parseEnvironment(searchParams.get("env"));
  const context = `${userId}:${sessionId}:${environment}`;
  // Presentation state only: never retain an overview, permission or secret.
  const pages = useRef(new Map<string, number>());
  useEffect(() => { pages.current.clear(); }, [userId, sessionId]);
  const setSection = (next: DevelopersSection) => {
    const url = new URL(window.location.href);
    url.pathname = `/developers/${next}`;
    window.history.pushState(null, "", url);
  };
  const setEnvironment = (next: Environment) => {
    const url = new URL(window.location.href);
    url.searchParams.set("env", next === "sandbox" ? "test" : "production");
    // Next synchronizes native history updates with useSearchParams, including Back/Forward.
    window.history.replaceState(null, "", url);
  };
  const [suspended, setSuspended] = useState(false);
  // A BFCache restore must mount a fresh controller, never restore a show-once secret.
  useEffect(() => {
    const hide = () => flushSync(() => setSuspended(true));
    const show = () => flushSync(() => setSuspended(false));
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => { window.removeEventListener("pagehide", hide); window.removeEventListener("pageshow", show); };
  }, []);
  return <div className="flex min-h-full flex-col bg-white">
    <DevelopersHeader section={section} environment={environment} onEnvironmentChange={setEnvironment} onSectionChange={setSection}
      helper={section === "credentials" ? "Manage your API keys for your Two of Swords integration." : "API logs coming soon."} />
    {section === "logs" ? <section aria-label="API logs" className="flex flex-1 flex-col gap-3 px-4 py-6 sm:px-5">
      <p className="w-full max-w-[880px] text-[13px] text-sidebar-muted">API logs coming soon.</p>
    </section> : !suspended && <EnvironmentPage key={context} environment={environment}
      apiBaseUrl={apiBaseUrls[environment]} initialPage={pages.current.get(context) ?? 0}
      rememberPage={page => pages.current.set(context, page)}
      active={isLoaded && !!userId && !!sessionId && (!!suppliedSection || pathname === "/developers/credentials")} />}
  </div>;
}

function EnvironmentPage({environment, active, apiBaseUrl, initialPage, rememberPage}: {
  environment: Environment; active: boolean; apiBaseUrl?: string; initialPage: number; rememberPage: (page: number) => void;
}) {
  const c = useCredentialController({environment, open: active, initialPage});
  const names = useCredentialNames(c);
  const [createDraft, setCreateDraft] = useState<{name: string; submitted: boolean} | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const lastAction = useRef<"issue" | "revoke" | "check" | null>(null);
  if (c.operation) lastAction.current = c.operation.kind;
  const label = environment === "sandbox" ? "Test" : "Production";
  const disabled = c.busy || c.cooldown || !!c.secret || names.locked;
  const blocked = !c.overview ? null : names.locked ? (names.rename?.status === "unconfirmed" ? "Check the saved name before creating another key." : "Wait for the key name request to finish.") : c.overview.approvalRequired ? "Production approval is required to issue keys." : c.operation?.kind === "issue" ? `Issuing a ${label} key…` : c.busy ? "Wait for the current request to finish." : c.cooldown ? "Wait a few seconds before trying again." : c.unknownAttempt ? "Check the status of the previous request before issuing another key." : c.secret ? "Save the new secret and select Done before issuing another key." : !c.overview.canIssue ? "Issuing is unavailable. Resolve any key that needs review, or contact Two of Swords about integration access." : null;
  const kind: NoticeKind | null = c.notice.startsWith("Delivery needs") ? "delivery-review" : c.notice.startsWith("Needs review") ? (lastAction.current === "revoke" ? "revoke-review" : "review") : c.notice.startsWith("The response") ? "interrupted" : c.notice.startsWith("Credentials could not") ? "refresh-failed" : c.notice === "Credential revoked." ? "revoked" : c.notice.startsWith("Status checked") ? "checked" : null;
  const unavailable = !c.overview && !!c.notice && !c.denied;
  const secretMetadata = c.overview?.credentials.find(row => row.attemptId === c.secretAttemptId);
  const confirm = (next: NonNullable<Confirmation>) => { if (!disabled) {names.cancel();setCreateDraft(null);setConfirmation(next);} };
  return <div role="region" id="developer-keys" aria-label={`${label} credentials`} aria-busy={c.busy || (!c.overview && !c.denied && !unavailable)} className="flex-1 px-4 py-6 sm:px-5">
    <div className="flex w-full max-w-[880px] flex-col gap-6">
      <EnvironmentSummary heading={`${label} environment`} description={environment === "sandbox" ? "All users can create and manage Test keys here" : "Live environment. Issuing or replacing a key requires Production approval."} baseUrl={apiBaseUrl ?? c.overview?.apiBaseUrl} />
      <>
        {c.operation?.kind === "issue" && <IssuingNotice replace={!!c.operation.predecessorKeyId} environmentLabel={label} />}
        <ResultNotice kind={kind} secretShown={!!c.secret} checkingUnknown={c.busy} actionsDisabled={disabled} unknownAttempt={!!c.unknownAttempt}
          onCheckUnknown={() => { if (c.unknownAttempt && !disabled) void c.operate("check", c.unknownAttempt); }}
          onDismiss={() => c.setNotice("")} onReload={() => void c.refresh()} />
        {c.secret && <SecretPanel secret={{value: c.secret, keyId: secretMetadata?.keyId, predecessorKeyId: secretMetadata?.predecessorKeyId, name: secretMetadata?.name}}
          busy={c.busy} copyRef={c.copyRef} onDone={() => { c.setSecret(null); requestAnimationFrame(() => createRef.current?.focus()); }} />}
        <section aria-labelledby={`keys-heading-${environment}`} className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <h2 id={`keys-heading-${environment}`} className="text-[15px] font-semibold text-foreground">Your API keys</h2>
              <p className="mt-0.5 text-[13px] leading-relaxed text-sidebar-muted">Secrets are shown once, at issue. <span className="block sm:inline">Existing secrets can&apos;t be revealed.</span></p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {!createDraft && <Button ref={createRef} type="button" size="sm" disabled={!!blocked || !c.overview} aria-describedby={blocked ? "issue-blocked" : undefined} onClick={() => {if (disabled) return; setConfirmation(null); names.cancel(); setCreateDraft({name:"",submitted:false});}} className="h-9 rounded-lg px-3 text-[12.5px]"><Plus />Create {label} key</Button>}
              {blocked && c.overview && <p id="issue-blocked" className="max-w-[200px] text-right text-[11.5px] leading-relaxed text-sidebar-muted sm:max-w-[260px]">{blocked}</p>}
            </div>
          </div>
          {c.denied ? <DeniedNotice /> : unavailable ? <ServiceError onReload={() => void c.refresh()} reloading={c.busy || c.cooldown} /> : <>
          {c.overview && <AccessNotice approvalRequired={!!c.overview.approvalRequired} hasActiveKeys={c.overview.credentials.some(row => row.status === "Active")} />}
          {c.notice.startsWith("Name: ") && <p role="alert" className="text-[12px] text-[#B42318]">{c.notice.slice(6)}</p>}
          {createDraft && !blocked && <CreateKeyPanel environmentLabel={label} name={createDraft.name} submitted={createDraft.submitted}
            onNameChange={name => setCreateDraft({name,submitted:false})} onInvalidSubmit={() => setCreateDraft({...createDraft,submitted:true})}
            onSubmit={() => { if (c.inFlight.current || disabled) return; c.issue(undefined,normalizeName(createDraft.name)); setCreateDraft(null); }}
            onCancel={() => {setCreateDraft(null); requestAnimationFrame(() => createRef.current?.focus());}} />}
          {!c.overview ? null : c.overview.credentials.length === 0 ? <CredentialEmpty environmentLabel={label} /> : <CredentialList
            credentials={c.overview.credentials} approvalRequired={!!c.overview.approvalRequired} operation={c.operation}
            page={c.page} hasMore={c.overview.hasMore} onPageChange={page => {setConfirmation(null); names.cancel(); rememberPage(page); c.setPage(page);}}
            rename={names.rename} onStartRename={id => {if (disabled) return; setCreateDraft(null);setConfirmation(null);names.start(id);}}
            onRenameDraftChange={names.updateDraft} onSaveRename={() => void names.save()} onCancelRename={names.cancel} onCheckRename={discard => void names.check(discard)}
            confirmation={confirmation} onRequestConfirm={confirm} onCancelConfirm={() => setConfirmation(null)}
            onRevoke={id => {setConfirmation(null); void c.operate("revoke", id);}}
            onReplace={id => {const row = c.overview?.credentials.find(row => row.attemptId === id); if (row?.keyId && !blocked) {setConfirmation(null); c.issue(row.keyId);}}}
            onCheck={id => void c.operate("check", id)} replaceDisabledReason={blocked} label={`${label} API keys`} disabled={disabled} pagingDisabled={c.busy || !!c.secret || names.locked} unknownAttempt={c.unknownAttempt} />}
          </>}
        </section>
        {c.unknownAttempt && !c.busy && kind !== "interrupted" && !c.overview?.credentials.some(row => row.attemptId === c.unknownAttempt) && <Button className="self-start" variant="outline" disabled={disabled} onClick={() => void c.operate("check", c.unknownAttempt!)}>Check status</Button>}
        {c.notice.startsWith("Credentials are unavailable") && c.overview && <ServiceError onReload={() => void c.refresh()} reloading={disabled} />}
      </>
    </div>
  </div>;
}
