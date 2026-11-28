"use client";

import { useId, useState, type FormEvent } from "react";
import { FileText, Upload } from "lucide-react";
import { formatMonth, ErrorMessage } from "./presentation";
import type {
  PartnerDetail,
  DocumentRow,
  AgreementEvidence,
} from "@/modules/partners/contracts";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { SaveControls } from "./forms";
import {
  FormPanel,
  SectionHeader,
  errorClass,
  inputClass,
  labelClass,
  secondaryButton,
} from "./pinned/term-controls";
import { cn } from "@/lib/utils";
import { AppSelect } from "./pinned/app-select";

type TermOption = { id: string; label: string };

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export function PartnerAgreements({ detail }: { detail: PartnerDetail }) {
  const partner = detail.partner,
    canEdit = detail.admin;
  const options = detail.terms.map((t) => ({
    id: t.id,
    label: `Rates from ${formatMonth(t.month)} · version ${t.generation} · ${t.status}`,
  }));
  const [adding, setAdding] = useState(false);
  const [attempt, setAttempt] = useState<DocumentRow | undefined>();
  const rows = detail.documents.filter((d) => d.status === "committed");
  const labelFor = (termId: string) =>
    options.find((o) => o.id === termId)?.label;
  return (
    <section aria-labelledby="agreements" className="flex flex-col gap-5">
      <SectionHeader
        id="agreements"
        title="Signed agreements"
        action={
          canEdit && !adding ? (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setAttempt(undefined);
                setAdding(true);
              }}
            >
              <Upload className="size-4" strokeWidth={1.75} aria-hidden />
              Upload
            </button>
          ) : null
        }
      />
      {adding && (
        <UploadForm
          key={attempt?.id ?? "new"}
          partnerId={partner.id}
          options={options}
          attempt={attempt}
          onDone={() => setAdding(false)}
        />
      )}
      {rows.length === 0 ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          No agreements uploaded.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#C9D1DB]">
          {rows.map((d) => (
            <DocRow
              key={d.id}
              doc={d}
              partnerId={partner.id}
              terms={(d.evidence?.termIds ?? []).map(
                (id) => labelFor(id) ?? "Recorded term",
              )}
            />
          ))}
        </ul>
      )}
      {canEdit &&
        detail.documents
          .filter((d) => d.status !== "committed")
          .map((doc) => (
            <RecoveryRow
              key={doc.id}
              partnerId={partner.id}
              doc={doc}
              disabled={adding}
              retry={() => {
                setAttempt(doc);
                setAdding(true);
              }}
            />
          ))}
    </section>
  );
}

function DocRow({
  doc,
  terms,
  partnerId,
}: {
  doc: DocumentRow;
  terms: string[];
  partnerId: string;
}) {
  return (
    <li className="flex flex-col gap-1 px-3 py-3 sm:flex-row sm:items-center sm:gap-6">
      <FileText
        className="hidden size-4 shrink-0 text-[#66727F] sm:block"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <a
          href={`/partners/${partnerId}/agreements/${doc.id}/download`}
          target="_blank"
          rel="noopener noreferrer"
          className="truncate text-[15px] font-medium text-[#172033] underline-offset-2 hover:text-[#0F766E] hover:underline"
        >
          {doc.filename}
        </a>
        <span className="text-[13px] text-[#66727F]">
          {doc.evidence?.type ?? "Document type not recorded"} ·{" "}
          {doc.evidence?.signedOn
            ? `Signed ${formatDate(doc.evidence.signedOn)}`
            : "Signed date not recorded"}{" "}
          · Uploaded by {doc.actor}
        </span>
      </span>
      <span className="text-[13px] text-[#172033] sm:w-64 sm:text-right">
        {terms.length ? (
          terms.join(", ")
        ) : (
          <span className="text-[#66727F]">No terms linked</span>
        )}
      </span>
    </li>
  );
}

function UploadForm({
  partnerId,
  options,
  attempt,
  onDone,
}: {
  partnerId: string;
  options: TermOption[];
  attempt?: DocumentRow;
  onDone: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const pending = useRef<FormData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = busy || error === "unconfirmed";
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<AgreementEvidence["type"]>(
    attempt?.evidence?.type ?? "Agreement",
  );
  const [signedOn, setSignedOn] = useState(attempt?.evidence?.signedOn ?? "");
  const [termIds, setTermIds] = useState<string[]>(
    attempt?.evidence?.termIds ?? [],
  );
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    file: !file
      ? "Choose a PDF."
      : file.size > 4_000_000
        ? "Choose a PDF up to 4 MB."
        : file.type && file.type !== "application/pdf"
          ? "Upload a PDF."
          : null,
    signedOn: !signedOn ? "Enter the signed date." : null,
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.file || errors.signedOn || !file) return;
    if (busy) return;
    if (!pending.current) {
      const data = new FormData();
      data.set("requestId", attempt?.requestId ?? crypto.randomUUID());
      data.set("evidence", JSON.stringify({ type: kind, signedOn, termIds }));
      data.set("file", file);
      pending.current = data;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/partners/${partnerId}/agreements`, {
        method: "POST",
        body: pending.current,
      });
      const result = await response.json();
      if (result.ok) {
        router.refresh();
        onDone();
      } else {
        setError(result.error ?? "unconfirmed");
        if (result.error !== "unconfirmed") pending.current = null;
        router.refresh();
      }
    } catch {
      setError("unconfirmed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <FormPanel title="Upload signed agreement">
        <fieldset disabled={locked} className="contents">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5 sm:col-span-3">
              <label htmlFor={`${id}-file`} className={labelClass}>
                PDF
              </label>
              <input
                id={`${id}-file`}
                type="file"
                accept="application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                aria-invalid={submitted && !!errors.file}
                className="text-[13px] text-[#172033] file:mr-3 file:h-9 file:rounded-[8px] file:border file:border-[#C9D1DB] file:bg-white file:px-3 file:text-[13px] file:font-medium file:text-[#172033]"
              />
              {submitted && errors.file && (
                <p role="alert" className={errorClass}>
                  {errors.file}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-kind`} className={labelClass}>
                Type
              </label>
              <AppSelect
                id={`${id}-kind`}
                value={kind}
                onValueChange={(v) => setKind(v as AgreementEvidence["type"])}
                disabled={locked}
                options={[
                  { value: "Agreement", label: "Agreement" },
                  { value: "Amendment", label: "Amendment" },
                ]}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-signed`} className={labelClass}>
                Signed on
              </label>
              <input
                id={`${id}-signed`}
                type="date"
                value={signedOn}
                onChange={(e) => setSignedOn(e.target.value)}
                aria-invalid={submitted && !!errors.signedOn}
                className={inputClass}
              />
              {submitted && errors.signedOn && (
                <p role="alert" className={errorClass}>
                  {errors.signedOn}
                </p>
              )}
            </div>
          </div>
          {options.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className={cn(labelClass, "mb-1")}>Covers terms</legend>
              {options.map((o) => (
                <label
                  key={o.id}
                  className="flex items-center gap-2.5 text-[14px] text-[#172033]"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[#0F766E]"
                    checked={termIds.includes(o.id)}
                    onChange={(e) =>
                      setTermIds((ids) =>
                        e.target.checked
                          ? [...ids, o.id]
                          : ids.filter((x) => x !== o.id),
                      )
                    }
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>
          )}
        </fieldset>
        <p className="text-[12px] text-[#66727F]">
          PDF up to 4 MB. Supplied documents only; uploading does not change
          rates.
        </p>
        <SaveControls
          busy={busy}
          error={error}
          cancel={onDone}
          label="Upload"
        />
      </FormPanel>
    </form>
  );
}

function RecoveryRow({
  partnerId,
  doc,
  disabled,
  retry,
}: {
  partnerId: string;
  doc: DocumentRow;
  disabled: boolean;
  retry: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function cleanup() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const data = new FormData();
    data.set("operation", "cleanup");
    data.set("artifactId", doc.id);
    try {
      const response = await fetch(`/partners/${partnerId}/agreements`, {
        method: "POST",
        body: data,
      });
      const result = await response.json();
      if (!result.ok) setError(result.error ?? "unconfirmed");
      router.refresh();
    } catch {
      setError("unconfirmed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormPanel
      title={doc.filename}
      description={
        doc.status === "pending"
          ? "Upload is pending. Retry with the original file or abandon this attempt."
          : "Abandoned; never available for download. Cleanup can be checked again after a delayed upload."
      }
    >
      <ErrorMessage error={error} />
      <div className="flex flex-wrap gap-3">
        {doc.status === "pending" && doc.own && (
          <button
            type="button"
            className={secondaryButton}
            disabled={disabled || busy || error === "unconfirmed"}
            onClick={retry}
          >
            Retry upload
          </button>
        )}
        <button
          type="button"
          className={secondaryButton}
          disabled={disabled || busy}
          onClick={() => void cleanup()}
        >
          {busy
            ? "Checking…"
            : error === "unconfirmed"
              ? "Retry same cleanup"
              : doc.status === "pending"
                ? "Abandon upload"
                : "Check cleanup"}
        </button>
      </div>
    </FormPanel>
  );
}
