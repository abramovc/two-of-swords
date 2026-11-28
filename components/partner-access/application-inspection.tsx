"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApplicationsOperationalQueue } from "@/app/dashboard/applications/applications-operational-queue";
import { ApplicationOverview } from "@/components/applications/application-overview";
import { ApplicationLevel2 } from "@/components/applications/application-level2";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { AppToastProvider } from "@/components/ui/app-toast";
import { clearAssistantSessionStorage } from "@/modules/assistant/session-storage";
import { operationalDayKey } from "@/lib/datetime";
import { inspectionDetails, inspectionOverview, inspectionQueueRow,
  type InspectionAnswers, type InspectionIdentity, type InspectionSummary,
  type InspectionStatus, type InspectionDocument } from "@/modules/applications-api/inspection-model";
import { InspectionPresentationProvider, type InspectionPresentation } from "./inspection-presentation";

type Payload = { identity: InspectionIdentity; applications: InspectionSummary[];
  application?: InspectionSummary; documents?: InspectionDocument[]; status?: InspectionStatus; answers?: InspectionAnswers };

export function ApplicationInspection({ callerId, applicationId, details, mode, sandboxWorkspace = false }: {
  sandboxWorkspace?: boolean; callerId: string; applicationId?: string; details: boolean; mode: "partner" | "inspection";
}) {
  const { isLoaded, userId, sessionId, orgId, getToken } = useAuth();
  const suffix = mode === "inspection" ? "?inspection=1" : "";
  const base = `/partner-access/${encodeURIComponent(callerId)}/applications`;
  const endpoint = `/api/partner-access/${encodeURIComponent(callerId)}/applications`;
  const isVisible = () => document.visibilityState !== "hidden";
  const contextKey = JSON.stringify([callerId,mode,userId,sessionId,orgId,isLoaded,applicationId,details]);
  const current = useRef(contextKey);
  current.current = contextKey;
  const generation = useRef(0);
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload(value => value + 1), []);
  const [result, setResult] = useState<{ key: string; payload: Payload } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    clearAssistantSessionStorage();
    const controller = new AbortController();
    request.current = controller;
    const turn = ++generation.current;
    setResult(null); setError(null);
    const valid = () => !controller.signal.aborted && generation.current === turn && current.current === contextKey && isVisible();
    const get = async (path: string) => {
      const token = await getToken();
      if (!token || !valid()) throw new Error("Access unavailable.");
      const response = await fetch(`${path}${suffix}`, { cache: "no-store", credentials: "omit",
        headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
      if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? "Access unavailable for this context." : "Application data is unavailable. Try again.");
      return response.json();
    };
    const load = async () => {
      const listing: Payload = await get(endpoint);
      if (listing.identity.clerkUserId !== userId || listing.identity.callerId !== callerId || listing.identity.mode !== mode ||
          (orgId && (mode === "inspection" || orgId !== listing.identity.clerkOrganizationId))) throw new Error("Access unavailable for this context.");
      let payload = listing;
      if (applicationId) {
        const presentation: { application: InspectionSummary; documents: InspectionDocument[] } = await get(`${endpoint}/${applicationId}/presentation`);
        if (details) payload = { ...listing,...presentation,answers: await get(`${endpoint}/${applicationId}`) };
        else payload = { ...listing,...presentation,status: await get(`${endpoint}/${applicationId}/status`) };
      }
      if (valid()) setResult({ key: contextKey, payload });
    };
    if (isLoaded && userId && sessionId && isVisible()) {
      void load().catch(reason => { if (valid()) setError(reason instanceof Error ? reason.message : "Access unavailable."); });
    }
    const hide = () => { controller.abort(); generation.current++; setResult(null); setError(null); clearAssistantSessionStorage(); };
    const visibility = () => { if (!isVisible()) hide(); else refresh(); };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", visibility);
    // Recheck revocation while a page is open; never retain prior data on failure.
    const timer = window.setInterval(refresh, 60000);
    return () => { hide(); clearInterval(timer); window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", refresh); document.removeEventListener("visibilitychange", visibility); };
  }, [contextKey, reload, isLoaded, userId, sessionId, orgId, getToken, callerId, mode, details, applicationId, endpoint, suffix, refresh]);

  const payload = isLoaded && userId && result?.key === contextKey ? result.payload : null;
  const presentation: InspectionPresentation = {
    scopeKey: payload ? JSON.stringify([payload.identity.issuer,payload.identity.environment,payload.identity.organizationId,callerId,mode,userId,sessionId]) : contextKey,
    listPath: `${base}${suffix}`,
    applicationPath: (id, showDetails) => `${base}/${encodeURIComponent(id)}${showDetails ? "/details" : ""}${suffix}`,
    refresh,
    download: async (path) => {
      const turn = generation.current;
      const controller = request.current;
      if (!controller || controller.signal.aborted || !payload || !applicationId || !isVisible()) throw new Error();
      const url = new URL(path, window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith(`${endpoint}/${applicationId}/artifacts/`) || url.search !== suffix) throw new Error();
      const token = await getToken();
      if (!token || turn !== generation.current || current.current !== contextKey) throw new Error();
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, credentials: "omit", cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || turn !== generation.current || current.current !== contextKey || !isVisible()) throw new Error();
      if (!response.ok) { setResult(null); setError("Download unavailable. Refresh to check access."); throw new Error(); }
      const blob = await response.blob();
      if (controller.signal.aborted || turn !== generation.current || current.current !== contextKey || !isVisible()) throw new Error();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = objectUrl; anchor.download = url.pathname.endsWith("signed_pdf") ? "signed-application.pdf" : "esignature-certificate.pdf";
      anchor.click(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    },
  };
  const content = <AppToastProvider><div data-private="true" className="min-h-screen bg-white">
    <header className="flex flex-wrap items-center gap-4 border-b px-6 py-4 text-sm">
      <Link href={`${base}${suffix}`} prefetch={false}>Applications</Link>
      <span>{payload?.identity.organizationName ?? "Application inspection"} · {payload?.identity.environment ?? ""} · {mode === "inspection" ? "Two of Swords inspection" : "Partner inspection"} · Read-only</span>
      {!sandboxWorkspace && mode === "partner" && <Link href={`/partner-access/${callerId}`} prefetch={false}>Account</Link>}
    </header>
    {!isLoaded ? <p className="p-8">Loading access…</p> : !userId ? <p className="p-8">Sign in with your invited account. <Link href={`/sign-in?redirect_url=${encodeURIComponent(`${base}${suffix}`)}`}>Sign in</Link></p> : error ? <div className="p-8" role="alert">{error} <button onClick={refresh}>Retry</button></div> : !payload ? <p className="p-8" role="status">Loading Applications…</p> :
      <InspectionPresentationProvider value={presentation}>
        {!applicationId ? <ApplicationsOperationalQueue key={presentation.scopeKey} applications={payload.applications.map(inspectionQueueRow)}
          eligibleAssignees={[]} canArchiveApplications={false} organizationId={payload.identity.organizationId}
          currentUserId={payload.identity.userId} currentUserRole="inspection" today={operationalDayKey(new Date())} /> :
          details && payload.answers ? <ApplicationLevel2 key={`${contextKey}:${reload}`} title={payload.application?.dbaName || payload.application?.legalName || "Application"} application={inspectionDetails(payload.answers)} /> :
          payload.application && payload.status ? <ApplicationOverview key={contextKey} application={inspectionOverview(payload.application,payload.identity,payload.status,payload.documents ?? [])} /> : null}
      </InspectionPresentationProvider>}
  </div></AppToastProvider>;
  return sandboxWorkspace ? <DashboardShell role="standard" sandboxApplicationsPath={`${base}${suffix}`}>{content}</DashboardShell> : content;
}
