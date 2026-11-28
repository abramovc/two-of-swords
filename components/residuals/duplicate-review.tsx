"use client";
import { useEffect, useId, useState } from "react";
import type {
  ResidualResult,
  ResultEvidence,
} from "@/modules/residuals/results-contracts";
import { sourceReview } from "@/modules/residuals/other-processors";
import { usd } from "@/modules/residuals/results-presentation";
import { useResolutionSave } from "./resolution-save";
import { Field } from "./pinned/form-fields";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  inputClass,
  hintClass,
  primaryButton,
  quietButton,
} from "@/components/partners/pinned/term-controls";
export function DuplicateReview({
  result: r,
  lines,
  onCancel,
  onPendingChange,
}: {
  result: ResidualResult;
  lines: ResultEvidence[];
  onCancel: () => void;
  onPendingChange: (v: boolean) => void;
}) {
  const id = useId(),
    [reason, setReason] = useState(""),
    [choices, setChoices] = useState<Record<string, string>>({});
  const save = useResolutionSave(onCancel);
  useEffect(() => {
    onPendingChange(save.busy || save.pending);
    return () => onPendingChange(false);
  }, [save.busy, save.pending, onPendingChange]);
  return (
    <form
      className="flex min-w-0 max-w-full flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run({
          operation: "resolveResidual",
          requestId: crypto.randomUUID(),
          revisionId: r.revisionId,
          expectedGeneration: r.generation,
          dependencyDigest: r.dependencyDigest,
          contributionIds: lines.map((l) => l.id),
          action: "review_duplicates",
          counterparts: lines.map((l) => ({
            contributionId: l.id,
            counterpartId: choices[l.id],
          })),
          reason,
        });
      }}
    >
      <fieldset
        disabled={save.busy || save.pending}
        className="flex min-w-0 max-w-full flex-col gap-4"
      >
        <p className={hintClass}>
          Select each authoritative source, then confirm the {lines.length} zero-dollar duplicates.
        </p>
        {lines.map((l) => {
          const input = r.inputs.lines.find((x) => x.id === l.id);
          const review =
            input && sourceReview(input, r.inputs.lines, r.inputs.decisions);
          return (
            <Field
              key={l.id}
              id={id + l.id}
              label={`${l.provider} ${l.identifier} · ${l.coordinate}`}
            >
              <AppSelect
                id={id + l.id}
                value={choices[l.id] ?? ""}
                onValueChange={(value) =>
                  setChoices({ ...choices, [l.id]: value })
                }
                placeholder="Choose authoritative source"
                className={`${inputClass} h-auto min-h-9 py-2`}
                options={(review?.candidates ?? [])
                  .filter((c) => !lines.some((l) => l.id === c.id))
                  .map((c) => ({
                    value: c.id,
                    label: (
                      <span className="block max-w-[min(360px,calc(100vw-80px))] whitespace-normal break-words">
                        {`${r.sources.find((s) => s.id === c.source_id)?.filename ?? "Source"} · ${c.coordinate} · ${usd(c.amount)}`}
                      </span>
                    ),
                  }))}
              />
            </Field>
          );
        })}
        <Field id={id + "reason"} label="Evidence">
          <input
            id={id + "reason"}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={inputClass}
          />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={quietButton} onClick={onCancel}>
            Cancel
          </button>
          <button
            className={primaryButton}
            disabled={!reason.trim() || lines.some((l) => !choices[l.id])}
          >
            Confirm duplicate sources
          </button>
        </div>
      </fieldset>
      <p role="status" className="text-[13px] text-[#B42318]">
        {save.message}
      </p>
      {save.pending && (
        <button
          type="button"
          className={primaryButton}
          disabled={save.busy}
          onClick={() => void save.run()}
        >
          Check save and calculation
        </button>
      )}
    </form>
  );
}
