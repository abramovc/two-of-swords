"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { Download, FileText, Upload } from "lucide-react";
import { SectionRow } from "@/components/workspace/record-presentation";
import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  prepareMerchantUploadAction,
  finishMerchantUploadAction,
  cancelMerchantUploadAction,
} from "@/modules/merchants/document-actions";
import type {
  MerchantDocument,
  MerchantUploadRequest,
  MerchantUploadResult,
} from "@/modules/merchants/document-view";

const quietAction =
  "group inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#0B5E58] disabled:cursor-not-allowed disabled:text-[#7A8696] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const accepts = ".pdf,.png,.jpg,.jpeg,.heic,.heif";

export function MerchantDocuments({
  merchantId,
  scope,
  editable,
  documents,
  maxUploadBytes,
}: {
  merchantId: string;
  scope: string;
  editable: boolean;
  documents: MerchantDocument[];
  maxUploadBytes: number;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const files = useRef(new Map<string, File>());
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<MerchantUploadRequest[]>([]);
  const [feedback, setFeedback] = useState("");
  const key = `merchant-document-upload:${scope}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "[]");
      if (
        !Array.isArray(saved) ||
        saved.some(
          (r) =>
            !r ||
            typeof r.requestId !== "string" ||
            typeof r.filename !== "string" ||
            typeof r.checksumSha256 !== "string" ||
            !Number.isInteger(r.sizeBytes),
        )
      )
        throw new Error("Invalid recovery data");
      setPending(saved);
      setReady(true);
    } catch {
      setFeedback(
        "Upload recovery is unavailable. Enable session storage and reload before uploading.",
      );
    }
  }, [key]);
  function remember(next: MerchantUploadRequest[]) {
    // Persist identity before invoking any server/provider effect.
    sessionStorage.setItem(key, JSON.stringify(next));
    setPending(next);
  }
  async function run(requests: MerchantUploadRequest[], cancel = false) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFeedback("");
    let remaining = [...requests];
    try {
      for (const request of requests) {
        let result: MerchantUploadResult = cancel
          ? await cancelMerchantUploadAction(merchantId, request)
          : await prepareMerchantUploadAction(merchantId, request);
        if (!cancel && result.state === "upload") {
          // Always inspect the same attempt before PUT, including reload/response loss.
          result = await finishMerchantUploadAction(
            merchantId,
            result.attemptId,
          );
          if (result.state === "upload") {
            const file = files.current.get(request.requestId);
            if (!file) {
              setFeedback(
                "Choose the same file to resume this upload, or cancel it.",
              );
              break;
            }
            const attemptId = result.attemptId;
            try {
              await upload(result.pathname, file, {
                access: "private",
                handleUploadUrl: `/merchants/${merchantId}/uploads`,
                clientPayload: JSON.stringify({ merchantId, attemptId }),
                contentType: result.contentType,
              });
            } catch {
              /* PUT may have committed; reconcile without deleting or replacing the request. */
            }
            result = await finishMerchantUploadAction(merchantId, attemptId);
            if (result.state === "upload") {
              setFeedback(
                "Upload has not been confirmed. Check upload to retry the same file.",
              );
              break;
            }
          }
        }
        if (result.state === "saved" || result.state === "canceled") {
          remaining = remaining.filter(
            (r) => r.requestId !== request.requestId,
          );
          remember(remaining);
          files.current.delete(request.requestId);
          setFeedback(
            result.state === "saved" ? "Document uploaded." : result.message,
          );
          if (result.state === "saved") router.refresh();
        } else if (result.state === "invalid") {
          // Keep the request until cancellation/reconciliation has a durable outcome.
          setFeedback(result.message);
          break;
        } else if (result.state !== "upload") {
          setFeedback(result.message);
          break;
        }
      }
    } catch {
      setFeedback(
        "Couldn’t confirm this upload. Check the same upload before starting again.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function select(selected: FileList | null) {
    if (!selected?.length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const next = [...pending];
      for (const file of Array.from(selected)) {
        if (
          file.size <= 0 ||
          file.size > maxUploadBytes ||
          !/\.(pdf|png|jpe?g|heic|heif)$/i.test(file.name)
        ) {
          setFeedback(
            `Choose a non-empty PDF, PNG, JPG, JPEG, HEIC, or HEIF file up to ${Math.floor(maxUploadBytes / (1024 * 1024))} MB.`,
          );
          return;
        }
        const checksumSha256 = Array.from(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
          ),
        )
          .map((n) => n.toString(16).padStart(2, "0"))
          .join("");
        const existing = next.find(
          (r) =>
            r.checksumSha256 === checksumSha256 &&
            r.sizeBytes === file.size &&
            r.filename === file.name,
        );
        if (pending.length && !existing) {
          setFeedback(
            "Choose the same file for the pending upload, or cancel it first.",
          );
          return;
        }
        const request = existing ?? {
          requestId: crypto.randomUUID(),
          filename: file.name,
          sizeBytes: file.size,
          checksumSha256,
        };
        if (!existing) next.push(request);
        files.current.set(request.requestId, file);
      }
      remember(next);
      busyRef.current = false;
      await run(next);
    } catch {
      setFeedback("Couldn’t prepare this upload. No new upload was started.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }
  return (
    <SectionRow
      title="Merchant documents"
      value={
        documents.length
          ? `${documents.length} ${documents.length === 1 ? "file" : "files"}`
          : "None uploaded yet"
      }
      actionPlacement="inline"
      action={
        <>
          <input
            ref={picker}
            type="file"
            multiple
            accept={accepts}
            className="hidden"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => void select(e.target.files)}
          />
          <button
            type="button"
            disabled={!ready || !editable || busy}
            onClick={() => picker.current?.click()}
            className={quietAction}
            title={
              !editable
                ? "Merchant documents are read-only for your current access"
                : undefined
            }
          >
            <Upload className="size-3.5" strokeWidth={1.75} aria-hidden />
            {busy ? "Uploading…" : "Upload"}
          </button>
        </>
      }
    >
      {documents.length > 0 && (
        <ul
          aria-label="Merchant documents"
          className="flex flex-col divide-y divide-[#F1F4F7] border-y border-[#F1F4F7]"
        >
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3">
              <FileText
                className="size-4 shrink-0 text-[#C2CAD4]"
                strokeWidth={1.5}
                aria-hidden
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-medium text-[#172033]">
                  {d.filename}
                </span>
                <span className="truncate text-[13px] text-[#66727F]">
                  {d.author} ·{" "}
                  {formatOperationalTimestamp(new Date(d.uploadedAt), {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </span>
              <a
                href={`/merchants/${merchantId}/files/${d.id}`}
                className={`${quietAction} text-[#66727F] hover:text-[#0F766E]`}
              >
                <Download className="size-3.5" strokeWidth={1.75} aria-hidden />
                Download<span className="sr-only"> {d.filename}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {pending.length > 0 && (
        <div className="mt-3 text-[13px] text-[#66727F]">
          <p>
            {pending.length} {pending.length === 1 ? "upload" : "uploads"}{" "}
            awaiting confirmation.
          </p>
          <div className="flex flex-wrap gap-4">
            <button
              type="button"
              className={quietAction}
              disabled={busy}
              onClick={() => void run(pending)}
            >
              Check upload
            </button>
            <button
              type="button"
              className={quietAction}
              disabled={busy || !editable}
              onClick={() => picker.current?.click()}
            >
              Choose same file
            </button>
            <button
              type="button"
              className={quietAction}
              disabled={busy}
              onClick={() => void run(pending, true)}
            >
              Cancel upload
            </button>
          </div>
        </div>
      )}
      <p
        role="status"
        aria-live="polite"
        className={feedback ? "mt-2 text-[13px] text-[#66727F]" : "sr-only"}
      >
        {feedback}
      </p>
    </SectionRow>
  );
}
