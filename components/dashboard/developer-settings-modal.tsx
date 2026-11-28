"use client";

import { getDeveloperDocsUrl } from "@/lib/developer-docs-url";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useAuth } from "@clerk/nextjs";
import { Copy, Loader2 } from "lucide-react";
import { SettingsModal } from "./settings-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { CredentialOverview, CredentialResult } from "@/modules/partner-access/credential-contract";

type ModalProps = {
  callerId?: string; open: boolean; onClose: () => void; returnFocusRef: RefObject<HTMLButtonElement | null>;
};
export function DeveloperSettingsModal(props: ModalProps) {
  const {sessionId,userId}=useAuth();
  const [environment,setEnvironment]=useState<"sandbox"|"production">("sandbox");
  return <CredentialModalContent key={`${userId}:${sessionId}:${environment}:${props.open}:${props.callerId}`}
    {...props} environment={environment} onEnvironmentChange={setEnvironment} />;
}
export function useCredentialController({callerId, open, environment, initialPage = 0}: {
  callerId?: string; open: boolean; environment: "sandbox" | "production"; initialPage?: number;
}) {
  const { sessionId } = useAuth();
  const [overview, setOverview] = useState<CredentialOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [denied, setDenied] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [unknownAttempt, setUnknownAttempt] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(false);
  const [page, setPage] = useState(initialPage);
  const [operation, setOperation] = useState<{kind: "issue" | "revoke" | "check"; attemptId: string; predecessorKeyId?: string} | null>(null);
  const [secretAttemptId, setSecretAttemptId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const refreshEpoch = useRef({epoch: 0});
  const active = useRef(false);
  const reads = useRef(new Set<AbortController>());
  const currentSession = useRef(sessionId);
  currentSession.current = sessionId;
  const copyRef = useRef<HTMLButtonElement>(null);
  const endpoint = callerId ? `/api/partner-access/${callerId}/credentials` : "/api/developer-settings/credentials";

  useEffect(() => {
    const generation = refreshEpoch.current;
    const pendingReads = reads.current;
    active.current = open;
    if (!open) { setSecret(null); setConfirmRevoke(null); }
    return () => {
      active.current = false;
      generation.epoch++;
      inFlight.current = false;
      for (const read of pendingReads) read.abort();
    };
  }, [open, sessionId]);
  useEffect(() => { setSecret(null); }, [sessionId]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") setSecret(null); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  useEffect(() => { if (secret && !busy) copyRef.current?.focus(); }, [secret, busy]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(false), 5000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const load = useCallback(async (adopt = true) => {
    const read = new AbortController();
    reads.current.add(read);
    try {
    const response = await fetch(callerId ? `${endpoint}?page=${page}` : endpoint, {
      ...(callerId ? {} : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({environment,action:"overview",page})}),
      cache: "no-store", signal: AbortSignal.any([read.signal, AbortSignal.timeout(45000)]) });
    if (!active.current || read.signal.aborted) return;
    if (response.status === 403) { setDenied(true); setOverview(null); setSecret(null); return; }
    if (!response.ok) throw new Error("Unavailable");
    const data: CredentialOverview = await response.json();
    if (active.current && !read.signal.aborted) { if (adopt) setOverview(data); setDenied(false); return data; }
    } catch (error) { if (!read.signal.aborted) throw error; }
    finally { reads.current.delete(read); }
  }, [endpoint, page, callerId, environment]);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    const epoch = ++refreshEpoch.current.epoch;
    inFlight.current = true; setBusy(true);
    try {
      const fresh = await load();
      if (fresh && active.current && refreshEpoch.current.epoch === epoch) {
        // A successful read resolves only a read failure. Delivery/operation
        // uncertainty still requires its own explicit recovery.
        setNotice(current => current.startsWith("Credentials are unavailable.") || current.startsWith("Credentials could not be refreshed.") ? "" : current);
      }
    }
    catch { if (!active.current || refreshEpoch.current.epoch !== epoch) return; setNotice("Credentials are unavailable. Try loading again shortly."); setCooldown(true); }
    finally { if (refreshEpoch.current.epoch === epoch) { inFlight.current = false; if (active.current) setBusy(false); } }
  }, [load]);
  useEffect(() => { if (open) { setNotice(""); void refresh(); } }, [open, refresh]);

  const post = async (action: string, attemptId: string, predecessorKeyId?: string, name?: string | null) => {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(!callerId ? {environment} : {}), action, attemptId, ...(predecessorKeyId ? { predecessorKeyId } : {}), ...(name !== undefined ? {name} : {}) }),
      cache: "no-store", signal: AbortSignal.timeout(45000) });
    return await response.json() as CredentialResult;
  };

  const operate = async (action: "issue" | "revoke" | "check", attemptId: string, predecessorKeyId?: string, name?: string | null) => {
    if (inFlight.current || cooldown) return;
    inFlight.current = true; setBusy(true); setNotice(""); setConfirmRevoke(null);
    setOperation({kind: action, attemptId, predecessorKeyId});
    if (action === "issue") setUnknownAttempt(attemptId);
    try {
      // An unknown attempt in this modal was never displayed. Even if its
      // receipt acknowledgment committed, discard that unusable key before a
      // fresh issuance; ordinary delivered rows still require explicit revoke.
      const result = await post(action === "check" && unknownAttempt === attemptId ? "revoke" : action, attemptId, predecessorKeyId, name);
      if (!active.current) return;
      if (result.status === "issued") {
        // Keep secret in this modal only. Acknowledge receipt before offering Copy;
        // a lost acknowledgment never causes a second issue or secret retrieval.
        const acknowledgment = await post("acknowledge", result.attemptId);
        if (acknowledgment.status === "complete" && active.current && currentSession.current === sessionId && document.visibilityState === "visible") {
          setSecret(result.secret); setSecretAttemptId(result.attemptId); setUnknownAttempt(null);
        } else { setNotice("Delivery needs review. Check status before issuing another credential."); setSecret(null); }
      } else if (result.status === "invalid-name") {
        setUnknownAttempt(null); setNotice(`Name: ${result.message}`);
      } else if (result.status === "complete") {
        setUnknownAttempt(null); setNotice(action === "revoke" ? "Credential revoked." : "Status checked. Secrets cannot be shown again.");
      } else if (result.status === "denied") {
        setDenied(true); setOverview(null); setSecret(null);
      } else {
        setNotice("Needs review. Check status to reconcile this operation; do not retry issuance."); setCooldown(true);
      }
      // A metadata failure must not erase a successfully received show-once key.
      try { await load(); }
      catch { setNotice("Credentials could not be refreshed. Save any displayed key before reloading."); setCooldown(true); }
    } catch {
      if (!active.current) return;
      setSecret(null); setNotice("The response was interrupted. Check status before issuing another credential."); setCooldown(true);
    } finally { inFlight.current = false; if (active.current) { setBusy(false); setOperation(null); } }
  };

  const issue = (predecessorKeyId?: string, name?: string | null) => void operate("issue", crypto.randomUUID(), predecessorKeyId, name);
  return {overview, busy, notice, setNotice, denied, secret, setSecret, confirmRevoke, setConfirmRevoke,
    unknownAttempt, cooldown, page, setPage, inFlight, copyRef, refresh, operate, issue, operation, secretAttemptId, post, load, setOverview, setDenied};
}

function CredentialModalContent({ callerId, open, onClose, returnFocusRef, environment, onEnvironmentChange }: ModalProps & {
  environment: "sandbox"|"production"; onEnvironmentChange: (value:"sandbox"|"production")=>void;
}) {
  const {overview, busy, notice, setNotice, denied, secret, setSecret, confirmRevoke, setConfirmRevoke,
    unknownAttempt, cooldown, page, setPage, inFlight, copyRef, refresh, operate, issue} =
    useCredentialController({callerId, open, environment});
  const close = () => { if (!inFlight.current) { setSecret(null); onClose(); } };
  return <SettingsModal open={open} busy={busy} onClose={close} returnFocusRef={returnFocusRef}>
    <p className="mt-1 text-sm text-muted-foreground">Manage credentials for your integration.</p>
    {!callerId && <div className="mt-4 flex gap-2" role="group" aria-label="Credential environment">
      <Button variant={environment==='sandbox'?'default':'outline'} onClick={()=>onEnvironmentChange('sandbox')}>Test</Button>
      <Button variant={environment==='production'?'default':'outline'} onClick={()=>onEnvironmentChange('production')}>Production</Button>
    </div>}
    {busy && <p role="status" className="mt-4 flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />Updating credentials…</p>}
    {notice && <p role="status" className="mt-4 rounded-lg border bg-muted/40 p-3 text-sm">{notice}</p>}
    {denied ? <p role="alert" className="mt-4 text-sm">Credential management is unavailable for your current identity. Contact Two of Swords if your access has changed.</p> : <>
      {overview && <>
        <dl className="mt-5 space-y-2 text-sm">
          {callerId && <div><dt className="text-muted-foreground">Organization</dt><dd>{overview.organization}</dd></div>}
          <div><dt className="text-muted-foreground">Integration</dt><dd className="break-all font-mono text-xs">{overview.callerId || "Available after approval"}</dd></div>
          <div><dt className="text-muted-foreground">Environment</dt><dd className="capitalize">{overview.environment === "sandbox" ? "Test" : "Production"}</dd></div>
          <div><dt className="text-muted-foreground">API base URL</dt><dd className="break-all font-mono text-xs">{overview.apiBaseUrl ?? `${typeof window !== "undefined" ? window.location.origin : ""}/api/v1`}</dd></div>
        </dl>
        <a className="mt-3 inline-block text-sm text-primary underline" href={getDeveloperDocsUrl()} aria-disabled={!getDeveloperDocsUrl()} target="_blank" rel="noopener noreferrer">Developer docs</a>
        <Separator className="my-5" />
        {overview.approvalRequired && <p className="mb-3 text-sm" role="status">Production access requires explicit Workspace Admin approval, including for Admin users. Existing credential metadata, safe recovery and revocation remain available.</p>}
        {secret ? <Card className="space-y-3 p-4" data-private="true">
          <h3 className="font-semibold">Save your secret key</h3>
          <p className="text-sm text-muted-foreground">This is the only time this application will show it. Save it before selecting Done or leaving this dialog.</p>
          <Label htmlFor="credential-secret">Secret key</Label>
          <Input id="credential-secret" value={secret} readOnly autoComplete="off" className="ph-no-capture sentry-mask font-mono" data-private="true" />
          <div className="flex gap-2"><Button ref={copyRef} disabled={busy} onClick={async () => {
            try { await navigator.clipboard.writeText(secret); setNotice("Copied."); }
            catch { setNotice("Copy failed. Select and copy the key before leaving."); }
          }}><Copy />Copy</Button><Button variant="outline" disabled={busy} onClick={() => { setSecret(null); setNotice("Secret hidden. Replace the credential if you did not save it."); }}>Done</Button></div>
        </Card> : <>
          {!overview.canIssue && <p className="mb-3 text-sm text-muted-foreground">Issuance is unavailable. Resolve any pending operation or contact Two of Swords about integration access. Authorized revocation remains available.</p>}
          <Button disabled={busy || cooldown || !overview.canIssue || !!unknownAttempt} onClick={() => issue()}>Issue credential</Button>
        </>}
        <div className="mt-5 space-y-3">
          {!overview.credentials.length && <p className="text-sm text-muted-foreground">No credentials issued.</p>}
          {overview.credentials.map(credential => <Card key={credential.attemptId} className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="break-all font-mono text-xs">{credential.keyId ?? (credential.state === "abandoned" ? "Not issued" : "Issuance pending")}</span><Badge variant="secondary">{credential.status}</Badge></div>
            <p className="text-xs text-muted-foreground">Issued {new Date(credential.createdAt).toLocaleString()}</p>
            <p className="break-all text-xs text-muted-foreground">{credential.scopes.join(", ")}</p>
            {credential.predecessorKeyId && <p className="break-all text-xs">Replaces {credential.predecessorKeyId}. Revoke the predecessor explicitly after cutover.</p>}
            {confirmRevoke === credential.attemptId ? <div className="space-y-2" role="group" aria-label="Confirm revocation">
              <p className="text-sm">Revoke this credential? New requests using it will be denied.</p>
              <Button variant="destructive" disabled={busy || cooldown} onClick={() => void operate("revoke", credential.attemptId)}>Confirm revoke</Button>{" "}
              <Button variant="outline" disabled={busy} onClick={() => setConfirmRevoke(null)}>Cancel</Button>
            </div> : <div className="flex flex-wrap gap-2">
              {(unknownAttempt === credential.attemptId || !["delivered", "revoked", "abandoned"].includes(credential.state)) && <Button variant="outline" disabled={busy || cooldown || !!secret} onClick={() => void operate("check", credential.attemptId)}>Check status</Button>}
              {credential.status === "Active" && <Button variant="outline" disabled={busy || cooldown || !!secret || !overview.canIssue || !!unknownAttempt} onClick={() => issue(credential.keyId!)}>Replace</Button>}
              {credential.keyId && credential.status !== "Revoked" && <Button variant="outline" disabled={busy || cooldown || !!secret} onClick={() => setConfirmRevoke(credential.attemptId)}>Revoke</Button>}
            </div>}
          </Card>)}
        </div>
        {(page > 0 || overview.hasMore) && <div className="mt-3 flex gap-2">
          <Button variant="outline" disabled={busy || !!secret || page === 0} onClick={() => setPage(page - 1)}>Newer credentials</Button>
          <Button variant="outline" disabled={busy || !!secret || !overview.hasMore} onClick={() => setPage(page + 1)}>Older credentials</Button>
        </div>}
      </>}
      {unknownAttempt && !overview?.credentials.some(credential => credential.attemptId === unknownAttempt) && <Button className="mt-3" variant="outline" disabled={busy || cooldown} onClick={() => void operate("check", unknownAttempt)}>Check status</Button>}
      {!secret && <Button className="mt-4" variant="ghost" disabled={busy || cooldown} onClick={() => void refresh()}>Reload credentials</Button>}
    </>}
  </SettingsModal>;
}
