import { CheckCircle2, FileText, Plus, RotateCcw, Upload } from "lucide-react";

import { SectionCard } from "./section-card";
import { builderFocusClassName, builderInputClassName, cn } from "./styles";
import type {
  DocumentRequirementDraft,
  DocumentRequirementLevel,
  DocumentsDraft
} from "./types";

type DocumentsInformationSectionProps = {
  documentsDraft: DocumentsDraft;
  selectedPackageName: string | null;
  onNewRequirementNameChange: (value: string) => void;
  onNewRequirementLevelChange: (value: DocumentRequirementLevel) => void;
  onAddRequirement: () => void;
  onMarkUploaded: (requirementId: string) => void;
  onClearPlaceholder: (requirementId: string) => void;
};

export function DocumentsInformationSection({
  documentsDraft,
  selectedPackageName,
  onNewRequirementNameChange,
  onNewRequirementLevelChange,
  onAddRequirement,
  onMarkUploaded,
  onClearPlaceholder
}: DocumentsInformationSectionProps) {
  const requiredCount = documentsDraft.requirements.filter(
    (requirement) => requirement.requirementLevel === "required"
  ).length;
  const requestedCount = documentsDraft.requirements.filter(
    (requirement) => requirement.requirementLevel === "requested"
  ).length;
  const conditionalCount = documentsDraft.requirements.filter(
    (requirement) => requirement.requirementLevel === "conditional"
  ).length;
  const satisfiedCount = documentsDraft.requirements.filter(
    (requirement) => requirement.status === "satisfied"
  ).length;

  return (
    <SectionCard
      title="Documents"
      action={
        <div className="flex items-center gap-3">
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Local requirements
          </span>
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            No upload storage
          </span>
        </div>
      }
      noPadding
    >
      <div className="border-b border-[#EEF2F6] bg-[#FAFBFC] px-5 py-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12.5px] font-medium text-[#172033]">
              {selectedPackageName
                ? `${selectedPackageName} document placeholders`
                : "Select a package to seed document placeholders"}
            </p>
            <p className="mt-1 text-[12px] leading-5 text-[#7A8696]">
              These rows are visual placeholders only. Marking a document
              uploaded does not store files, create requests, or attach
              documents to a packet.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {requiredCount > 0 ? (
              <SummaryPill label={`${requiredCount} required`} />
            ) : null}
            {requestedCount > 0 ? (
              <SummaryPill label={`${requestedCount} requested`} />
            ) : null}
            {conditionalCount > 0 ? (
              <SummaryPill label={`${conditionalCount} conditional`} />
            ) : null}
            <SummaryPill label={`${satisfiedCount} satisfied`} positive />
          </div>
        </div>
      </div>

      <div className="px-5 py-2">
        {documentsDraft.requirements.length > 0 ? (
          documentsDraft.requirements.map((requirement) => (
            <DocumentRequirementRow
              key={requirement.id}
              requirement={requirement}
              onMarkUploaded={onMarkUploaded}
              onClearPlaceholder={onClearPlaceholder}
            />
          ))
        ) : (
          <div className="py-6 text-center">
            <p className="text-[13px] font-medium text-[#172033]">
              No document placeholders yet
            </p>
            <p className="mt-1 text-[12.5px] text-[#7A8696]">
              Select a package or add a local requirement below.
            </p>
          </div>
        )}
      </div>

      <div className="border-t border-[#EEF2F6] bg-[#FAFBFC] px-5 py-4">
        <div className="mb-3">
          <h3 className="text-[12.5px] font-semibold text-[#172033]">
            Add local document requirement
          </h3>
          <p className="mt-1 text-[11.5px] leading-4 text-[#7A8696]">
            This only adds a visual placeholder for this packet-builder session.
          </p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_300px_auto] items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[12.5px] font-medium text-[#536170]">
              Document name
            </label>
            <input
              type="text"
              value={documentsDraft.newRequirementName}
              onChange={(event) =>
                onNewRequirementNameChange(event.target.value)
              }
              placeholder="Other supporting document"
              className={builderInputClassName}
            />
          </div>
          <RequirementLevelToggle
            value={documentsDraft.newRequirementLevel}
            onChange={onNewRequirementLevelChange}
          />
          <button
            type="button"
            onClick={onAddRequirement}
            disabled={!documentsDraft.newRequirementName.trim()}
            className={cn(
              `flex h-[36px] items-center justify-center gap-1.5 rounded-[8px] border px-3 text-[12.5px] font-medium transition-colors ${builderFocusClassName}`,
              documentsDraft.newRequirementName.trim()
                ? "border-[#0ABAB5] bg-[#F7FFFE] text-[#087F7A] hover:bg-[#E6FFFA]"
                : "cursor-not-allowed border-[#E5EAF0] bg-white text-[#94A3B8]"
            )}
          >
            <Plus className="size-3.5" strokeWidth={2.3} />
            Add
          </button>
        </div>
      </div>
    </SectionCard>
  );
}

function SummaryPill({
  label,
  positive
}: {
  label: string;
  positive?: boolean;
}) {
  return (
    <span
      className={cn(
        "rounded px-2 py-0.5 text-[11px] font-medium",
        positive ? "bg-[#E6FFFA] text-[#087F7A]" : "bg-white text-[#64748B]"
      )}
    >
      {label}
    </span>
  );
}

function DocumentRequirementRow({
  requirement,
  onMarkUploaded,
  onClearPlaceholder
}: {
  requirement: DocumentRequirementDraft;
  onMarkUploaded: (requirementId: string) => void;
  onClearPlaceholder: (requirementId: string) => void;
}) {
  const isSatisfied = requirement.status === "satisfied";

  return (
    <div className="group flex items-center justify-between gap-4 border-b border-[#EEF2F6] py-3 last:border-b-0">
      <div className="flex min-w-0 items-center gap-3">
        <div
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            isSatisfied ? "bg-[#E6FFFA]" : "bg-[#F5F7F9]"
          )}
        >
          {isSatisfied ? (
            <CheckCircle2
              className="size-[14px] text-[#087F7A]"
              strokeWidth={2}
            />
          ) : (
            <FileText
              className="size-[14px] text-[#7A8696]"
              strokeWidth={1.5}
            />
          )}
        </div>
        <div className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-[#172033]">
            {requirement.name}
          </span>
          <span className="block truncate text-[11px] text-[#7A8696]">
            {isSatisfied
              ? requirement.placeholderFileName
              : requirement.source === "agent_added"
                ? "Agent-added local placeholder"
                : "Package-seeded local placeholder"}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <RequirementLevelBadge level={requirement.requirementLevel} />
        <RequirementStatusBadge isSatisfied={isSatisfied} />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onMarkUploaded(requirement.id)}
            className={`flex items-center gap-1 text-[12px] font-medium text-[#087F7A] transition-colors hover:text-[#065F5C] ${builderFocusClassName}`}
          >
            <Upload className="size-3.5" strokeWidth={2} />
            {isSatisfied ? "Replace placeholder" : "Mark uploaded"}
          </button>
          {isSatisfied ? (
            <>
              <span className="text-[#D0D5DD]">|</span>
              <button
                type="button"
                onClick={() => onClearPlaceholder(requirement.id)}
                className={`flex items-center gap-1 text-[12px] font-medium text-[#536170] transition-colors hover:text-[#172033] ${builderFocusClassName}`}
              >
                <RotateCcw className="size-3.5" strokeWidth={2} />
                Clear
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RequirementLevelBadge({
  level
}: {
  level: DocumentRequirementLevel;
}) {
  const levelLabels: Record<DocumentRequirementLevel, string> = {
    required: "Required",
    requested: "Requested",
    conditional: "Conditional"
  };

  return (
    <span
      className={cn(
        "rounded px-2 py-0.5 text-[11px] font-medium",
        level === "required"
          ? "bg-[#F5F7F9] text-[#172033]"
          : level === "conditional"
            ? "bg-[#F5F7F9] text-[#536170]"
            : "bg-[#F5F7F9] text-[#64748B]"
      )}
    >
      {levelLabels[level]}
    </span>
  );
}

function RequirementStatusBadge({ isSatisfied }: { isSatisfied: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium",
        isSatisfied ? "bg-[#E6FFFA] text-[#087F7A]" : "bg-[#FFF7E8] text-[#9A6B19]"
      )}
    >
      <span
        className={cn(
          "size-[5px] rounded-full",
          isSatisfied ? "bg-[#0D9488]" : "bg-[#D6A84A]"
        )}
      />
      {isSatisfied ? "Satisfied" : "Needed"}
    </span>
  );
}

function RequirementLevelToggle({
  value,
  onChange
}: {
  value: DocumentRequirementLevel;
  onChange: (value: DocumentRequirementLevel) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-[#536170]">
        Requirement
      </span>
      <div className="grid grid-cols-3 gap-2">
        {(["required", "requested", "conditional"] as const).map((level) => {
          const isSelected = value === level;

          return (
            <button
              key={level}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(level)}
              className={cn(
                `flex h-[36px] items-center justify-center rounded-[8px] border px-2 text-[11.5px] font-medium capitalize transition-colors ${builderFocusClassName}`,
                isSelected
                  ? "border-[#0ABAB5] bg-[#F7FFFE] text-[#087F7A]"
                  : "border-[#E5EAF0] bg-white text-[#536170] hover:border-[#C5CCD6] hover:bg-[#F8FAFB]"
              )}
            >
              {level}
            </button>
          );
        })}
      </div>
    </div>
  );
}
