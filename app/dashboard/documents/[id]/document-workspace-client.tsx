"use client";

import { upload } from "@vercel/blob/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  CheckCircle2,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck,
  FileText,
  Landmark,
  LinkIcon,
  Mail,
  Minus,
  MoreHorizontal,
  Paperclip,
  PenLine,
  Link2Off,
  Send,
  Upload,
  type LucideIcon
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";

import { ProductChip } from "@/components/product-chip";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { useWorkspaceNarrow } from "@/components/dashboard/use-workspace-narrow";
import { SignedAgreementFinalizedRailSection } from "@/components/applications/signed-agreement-download-link";
import { PageBackLink } from "@/components/workspace";
import { PRODUCTS } from "@/lib/product-data";
import { cn } from "@/lib/utils";
import { captureWorkflowEvent } from "@/modules/workflow/client-analytics";
import {
  ASSISTANT_DOCUMENT_REQUEST_LIMIT,
  ASSISTANT_FILES_PER_REQUEST_LIMIT,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot
} from "@/modules/assistant/page-context-snapshot";
import {
  revokeDocumentRequestLinkAction,
  getDocumentRequestLinkForCopyAction,
  startDocumentRequestLinkAction,
  updateDocumentRequestMessageAction
} from "@/modules/documents/actions";
import type {
  DocumentCollectionStatus,
  DocumentWorkspace,
  DocumentWorkspaceItem
} from "@/modules/documents/queries";
import {
  cleanupApplicationDocumentDirectUploadsAction,
  prepareApplicationDocumentDirectUploadAction,
  createDocumentRequestRowForCurrentRoundAction,
  createDocumentRequestRowAction,
  finalizeAgentDocumentUploadToRequestRowAction,
  finalizeSupportingApplicationDocumentsUploadAction,
  removeDocumentRequestRowAction,
  updateDocumentRequestRowAction
} from "@/modules/online-forms/document-request-actions";

type Tone = "neutral" | "blue" | "green" | "amber" | "teal";
type DocumentRequirementLevel = "requested" | "required";

type LocalFeedback = {
  tone: Tone;
  message: string;
} | null;

type ScopedFeedback = {
  tone: "ok" | "error" | "info";
  message: string;
} | null;

function assistantProductName(product: DocumentWorkspace["product"]) {
  return product ? PRODUCTS[product].name : undefined;
}

function isAssistantUnsafeApplicationLabel(value: string | null | undefined) {
  return /^APP-[0-9a-f]{6,}$/i.test(value?.trim() ?? "");
}

function assistantApplicationLabel(value: string | null | undefined) {
  return isAssistantUnsafeApplicationLabel(value)
    ? "the related application"
    : (value ?? undefined);
}

type VisibleScopedFeedback = NonNullable<ScopedFeedback>;

type AllRequestsUploadFeedback = {
  section: "additional" | "merchant";
  feedback: VisibleScopedFeedback;
} | null;

type UploadFeedbackPlacement =
  | { kind: "additional" }
  | { kind: "all"; section: "additional" | "merchant" }
  | { kind: "global" };

type DocumentDraft = {
  id?: string;
  name: string;
  requirementLevel: DocumentRequirementLevel;
  includeInCurrentRequest?: boolean;
};

type SupportingDocumentDraft = {
  name: string;
};


type CopyState = "idle" | "copied" | "error";

type DocumentWorkspaceTabId =
  | "all"
  | "additional"
  | "internal"
  | "activity";

type DocumentSignedAgreement = {
  artifactVersion: number;
  finalizedLabel: string | null;
  isSyntheticFixture: boolean;
  signedApplicationDownloadUrl: string;
  signatureCertificateDownloadUrl: string;
};

type DirectDocumentUploadKind = "requested" | "supporting";

type DirectDocumentUploadBlob = {
  attemptId: string;
  supportingRowId?: string | null;
  pathname: string;
  storageVersion: string | null;
  originalFilename: string;
  sizeBytes: number;
  contentType: string | null;
};

type RowVariant = "merchant" | "internal";

type MenuItem = {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  disabledReason?: string | null;
  onSelect?: () => void;
};
type MenuPosition = { left: number; top: number; width: number };

const acceptedDocumentFileTypes =
  ".pdf,.png,.jpg,.jpeg,.heic,.heif,application/pdf,image/png,image/jpeg,image/heic,image/heif";
const acceptedDocumentFormatsLabel = "PDF, JPG, PNG, HEIC, or HEIF up to 10MB";
const maxDocumentUploadBytes = 10 * 1024 * 1024;
const maxDocumentUploadBatchBytes = 60 * 1024 * 1024;
const OVERFLOW_MENU_WIDTH = 224;
const OVERFLOW_MENU_OFFSET = 8;
const OVERFLOW_MENU_VIEWPORT_GUTTER = 12;
const acceptedDocumentExtensions = new Set([
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "heic",
  "heif"
]);
const acceptedDocumentMimeTypes = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/heic",
  "image/heif"
]);
const oversizedDocumentUploadMessage =
  "This file could not be uploaded. Files must be 10MB or smaller.";
const genericDocumentUploadError =
  "We could not upload this file. Please try again.";
const interruptedDocumentUploadError =
  "The upload was interrupted. Please try again.";
const maxRequestMessageLength = 1000;

const DOCUMENT_WORKSPACE_TABS: {
  id: DocumentWorkspaceTabId;
  label: string;
}[] = [
  { id: "all", label: "All Requests" },
  { id: "additional", label: "Additional Requests" },
  { id: "internal", label: "Internal Documents" },
  { id: "activity", label: "Activity" }
];

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif"
};

const PILL: Record<Tone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#EAF6F4] text-[#0F766E]"
};

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0F766E]"
};

const TEXT_TONE: Record<Tone, string> = {
  neutral: "text-[#94A3B8]",
  blue: "text-[#2563A8]",
  green: "text-[#1B7F45]",
  amber: "text-[#B45309]",
  teal: "text-[#0F766E]"
};

function getDocumentUploadValidationError(files: File[]) {
  const totalSelectedBytes = files.reduce((total, file) => total + file.size, 0);

  if (totalSelectedBytes > maxDocumentUploadBatchBytes) {
    return "Upload fewer files at a time. Selected files must total 60MB or less.";
  }

  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

    if (file.size <= 0) {
      return files.length > 1
        ? `${file.name}: Choose a non-empty document file.`
        : "Choose a non-empty document file.";
    }

    if (file.size > maxDocumentUploadBytes) {
      return files.length > 1
        ? `${file.name}: ${oversizedDocumentUploadMessage}`
        : oversizedDocumentUploadMessage;
    }

    if (!acceptedDocumentExtensions.has(extension)) {
      return files.length > 1
        ? `${file.name}: Upload a PDF, JPG, PNG, HEIC, or HEIF file.`
        : "Upload a PDF, JPG, PNG, HEIC, or HEIF file.";
    }

    if (file.type && !acceptedDocumentMimeTypes.has(file.type.toLowerCase())) {
      return files.length > 1
        ? `${file.name}: Upload a PDF, JPG, PNG, HEIC, or HEIF file.`
        : "Upload a PDF, JPG, PNG, HEIC, or HEIF file.";
    }
  }

  return null;
}

function getClientUploadId() {
  return globalThis.crypto.randomUUID();
}

async function uploadApplicationDocumentBlob({
  applicationId,
  kind,
  rowId,
  label,
  supportingRowId,
  file
}: {
  applicationId: string;
  kind: DirectDocumentUploadKind;
  rowId?: string;
  label?: string;
  supportingRowId?: string | null;
  file: File;
}): Promise<DirectDocumentUploadBlob> {
  const prepared = await prepareApplicationDocumentDirectUploadAction({
    applicationId,
    kind,
    rowId,
    label,
    supportingRowId,
    requestId: getClientUploadId(),
    filename: file.name,
    sizeBytes: file.size
  });
  const pathname = prepared.pathname;
  try {
    const blob = await upload(pathname, file, {
      access: "private",
      handleUploadUrl: `/applications/${applicationId}/documents/upload`,
      clientPayload: JSON.stringify({
        attemptId: prepared.attemptId,
        applicationId,
        kind,
        rowId,
        label,
        filename: file.name,
        sizeBytes: file.size,
        contentType: file.type || null
      }),
      contentType: prepared.contentType
    });

    return {
      attemptId: prepared.attemptId,
      supportingRowId: prepared.supportingRowId,
      pathname: blob.pathname,
      storageVersion: blob.etag ?? null,
      originalFilename: file.name || "document",
      sizeBytes: file.size,
      contentType: file.type || null
    };
  } catch (error) {
    await cleanupApplicationDocumentDirectUploadsSafely({
      applicationId,
      blobs: [
        {
          ...prepared,
          storageVersion: null,
          originalFilename: file.name,
          sizeBytes: file.size,
          contentType: prepared.contentType
        }
      ]
    });
    throw error;
  }
}

function getDocumentUploadErrorMessage(error: unknown) {
  if (error instanceof Error && error.name === "AbortError") {
    return interruptedDocumentUploadError;
  }

  if (typeof Event !== "undefined" && error instanceof Event) {
    return interruptedDocumentUploadError;
  }

  return genericDocumentUploadError;
}

async function cleanupApplicationDocumentDirectUploadsSafely({
  applicationId,
  blobs
}: {
  applicationId: string;
  blobs: DirectDocumentUploadBlob[];
}) {
  if (blobs.length === 0) {
    return;
  }

  try {
    await cleanupApplicationDocumentDirectUploadsAction({
      applicationId,
      blobs
    });
  } catch {
    // Best effort only; upload cleanup errors should not replace the user-facing failure.
  }
}

function statusMeta(status: DocumentCollectionStatus): {
  tone: Tone;
  icon: LucideIcon;
} {
  switch (status) {
    case "Uploaded":
      return { tone: "green", icon: FileCheck };
    case "Partially received":
      return { tone: "amber", icon: Upload };
    case "Requested":
      return { tone: "blue", icon: Clock };
    case "Supporting docs only":
      return { tone: "teal", icon: Paperclip };
    case "Not requested":
      return { tone: "neutral", icon: Minus };
  }
}

function Pill({
  tone = "neutral",
  children
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        PILL[tone]
      )}
    >
      {children}
    </span>
  );
}

function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cn("size-2 shrink-0 rounded-full", DOT_TONE[tone])} />;
}

function PrimaryButton({
  icon: Icon,
  label,
  href,
  disabled,
  onClick
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    "inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors",
    disabled
      ? "cursor-not-allowed bg-[#0F766E] text-white opacity-45"
      : "bg-[#0F766E] text-white shadow-[0_8px_18px_-12px_rgba(15,118,110,0.8)] hover:bg-[#0B5E59]"
  );

  if (href && !disabled) {
    return (
      <Link href={href} className={className}>
        <Icon className="size-3.5" strokeWidth={2} />
        {label}
      </Link>
    );
  }

  return (
    <button type="button" disabled={disabled} onClick={onClick} className={className}>
      <Icon className="size-3.5" strokeWidth={2} />
      {label}
    </button>
  );
}

function SecondaryButton({
  icon: Icon,
  label,
  href,
  disabled,
  full,
  onClick
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
  disabled?: boolean;
  full?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    "inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium transition-colors",
    disabled
      ? "cursor-not-allowed border-[#E8EDF2] bg-[#F5F7FA] text-[#A6B0BC]"
      : "border-[#E5EAF0] bg-white text-[#3B4A5C] hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
    full && "w-full"
  );

  if (href && !disabled) {
    return (
      <Link
        href={href}
        className={className}
      >
        <Icon className="size-3.5" strokeWidth={1.9} />
        {label}
      </Link>
    );
  }

  return (
    <button type="button" disabled={disabled} onClick={onClick} className={className}>
      <Icon className="size-3.5" strokeWidth={1.9} />
      {label}
    </button>
  );
}

function TextActionButton({
  icon: Icon,
  label,
  href,
  disabled,
  nativeLink,
  onClick
}: {
  icon?: LucideIcon;
  label: string;
  href?: string;
  disabled?: boolean;
  nativeLink?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    "inline-flex h-8 items-center justify-center whitespace-nowrap text-[12px] font-medium transition-colors",
    Icon && "gap-1.5",
    disabled
      ? "cursor-not-allowed text-[#A6B0BC]"
      : "text-[#0F766E] hover:text-[#0B5E59]"
  );

  if (href && !disabled) {
    if (nativeLink) {
      return (
        <a href={href} className={className}>
          {Icon ? <Icon className="size-3.5" strokeWidth={1.9} /> : null}
          {label}
        </a>
      );
    }

    return (
      <Link href={href} className={className}>
        {Icon ? <Icon className="size-3.5" strokeWidth={1.9} /> : null}
        {label}
      </Link>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={className}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={1.9} /> : null}
      {label}
    </button>
  );
}

function IconButton({
  icon: Icon,
  label,
  href,
  disabled,
  emphasis,
  nativeLink,
  onClick
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
  disabled?: boolean;
  emphasis?: boolean;
  nativeLink?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    "inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-transparent transition-colors",
    disabled
      ? "cursor-not-allowed text-[#C5CCD6]"
      : emphasis
        ? "text-[#0F766E] hover:border-[#E5EAF0] hover:bg-[#FAFBFC] hover:text-[#0B5E59]"
        : "text-[#7A8696] hover:border-[#E5EAF0] hover:bg-[#FAFBFC] hover:text-[#3B4A5C]"
  );

  if (href && !disabled) {
    if (nativeLink) {
      return (
        <a href={href} aria-label={label} title={label} className={className}>
          <Icon className="size-4" strokeWidth={1.9} />
        </a>
      );
    }

    return (
      <Link href={href} aria-label={label} title={label} className={className}>
        <Icon className="size-4" strokeWidth={1.9} />
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={className}
    >
      <Icon className="size-4" strokeWidth={1.9} />
    </button>
  );
}

function ItemOverflow({ groups }: { groups: MenuItem[][] }) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const ignoreNextClickRef = useRef(false);
  const visibleGroups = groups.filter((group) => group.length > 0);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = Math.min(
      OVERFLOW_MENU_WIDTH,
      Math.max(0, window.innerWidth - OVERFLOW_MENU_VIEWPORT_GUTTER * 2)
    );
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const maxLeft = Math.max(
      OVERFLOW_MENU_VIEWPORT_GUTTER,
      window.innerWidth - menuWidth - OVERFLOW_MENU_VIEWPORT_GUTTER
    );
    const preferredLeft = triggerRect.right - menuWidth;
    const left = Math.min(
      Math.max(preferredLeft, OVERFLOW_MENU_VIEWPORT_GUTTER),
      maxLeft
    );
    let top = triggerRect.bottom + OVERFLOW_MENU_OFFSET;

    if (
      menuHeight > 0 &&
      top + menuHeight > window.innerHeight - OVERFLOW_MENU_VIEWPORT_GUTTER
    ) {
      top = Math.max(
        OVERFLOW_MENU_VIEWPORT_GUTTER,
        triggerRect.top - menuHeight - OVERFLOW_MENU_OFFSET
      );
    }

    setMenuPosition((currentPosition) =>
      currentPosition?.left === left &&
      currentPosition.top === top &&
      currentPosition.width === menuWidth
        ? currentPosition
        : { left, top, width: menuWidth }
    );
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function onDocumentMouseDown(event: MouseEvent) {
      const target = event.target as Node;

      if (
        ref.current &&
        !ref.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onDocumentMouseDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onDocumentMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }

    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useLayoutEffect(() => {
    if (open && menuRef.current) {
      updateMenuPosition();
    }
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  if (visibleGroups.length === 0) {
    return null;
  }

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onMouseDown={(event) => {
          if (event.button !== 0) {
            return;
          }

          event.preventDefault();
          event.stopPropagation();

          if (ignoreNextClickRef.current) {
            return;
          }

          ignoreNextClickRef.current = true;
          window.setTimeout(() => {
            ignoreNextClickRef.current = false;
          }, 500);
          triggerRef.current?.focus();
          setOpen((current) => !current);
        }}
        onPointerDown={(event) => {
          if (event.pointerType !== "touch" && event.pointerType !== "pen") {
            return;
          }

          event.preventDefault();
          event.stopPropagation();
          ignoreNextClickRef.current = true;
          window.setTimeout(() => {
            ignoreNextClickRef.current = false;
          }, 500);
          setOpen((current) => !current);
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();

          if (ignoreNextClickRef.current) {
            ignoreNextClickRef.current = false;
            return;
          }

          setOpen((current) => !current);
        }}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-[8px] border text-[#536170] transition-colors",
          open
            ? "border-[#C5CCD6] bg-[#F5F7FA]"
            : "border-transparent hover:border-[#E5EAF0] hover:bg-[#FAFBFC]"
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && menuPosition && typeof document !== "undefined" ? createPortal(
        <div
          ref={menuRef}
          onClick={(event) => event.stopPropagation()}
          className="fixed z-50 overflow-hidden rounded-[12px] border border-[#E8EDF2] bg-white p-1.5 shadow-[0_12px_36px_-10px_rgba(16,24,40,0.28)]"
          style={{
            left: menuPosition.left,
            top: menuPosition.top,
            width: menuPosition.width
          }}
        >
          {visibleGroups.map((group, groupIndex) => (
            <div
              key={groupIndex}
              className={cn(
                groupIndex > 0 && "mt-1.5 border-t border-[#F1F4F7] pt-1.5"
              )}
            >
              {group.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={item.disabled}
                  title={
                    item.disabled && item.disabledReason
                      ? item.disabledReason
                      : undefined
                  }
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();

                    if (item.disabled) {
                      return;
                    }

                    item.onSelect?.();
                    setOpen(false);
                  }}
                  className={cn(
                    "group/item flex w-full items-start gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium tracking-[-0.005em] transition-colors",
                    item.disabled
                      ? "cursor-not-allowed text-[#B4BECC]"
                      : item.danger
                        ? "text-[#B42318] hover:bg-[#FDECEC]"
                        : "text-[#3B4A5C] hover:bg-[#EAF6F4] hover:text-[#0F766E]"
                  )}
                >
                  <item.icon
                    className={cn(
                      "mt-0.5 size-4 shrink-0 transition-colors",
                      item.disabled
                        ? "text-[#C5CCD6]"
                        : item.danger
                          ? "text-[#D92D20]"
                          : "text-[#94A3B8] group-hover/item:text-[#0F766E]"
                    )}
                    strokeWidth={1.9}
                  />
                  <span className="min-w-0">
                    <span>{item.label}</span>
                    {item.disabled && item.disabledReason ? (
                      <span className="mt-0.5 block whitespace-normal text-[11px] font-normal leading-snug text-[#7A8696]">
                        {item.disabledReason}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>,
        document.body
      ) : null}
    </div>
  );
}

function getMerchantDocumentItems(workspace: DocumentWorkspace) {
  return workspace.requestedItems.filter((item) => item.source === "package_default");
}

function getAdditionalRequestItems(workspace: DocumentWorkspace) {
  return workspace.requestedItems.filter((item) => item.source !== "package_default");
}

function getRequiredReceivedSummary(items: DocumentWorkspaceItem[]) {
  const requiredItems = items.filter((item) => item.status !== "archived" && item.requirementLevel === "required");
  const received = requiredItems.filter((item) => item.files.length > 0).length;

  return {
    received,
    total: requiredItems.length
  };
}

function receivedTone(received: number, total: number): Tone {
  if (total === 0) {
    return "neutral";
  }

  return received === total ? "green" : "amber";
}

function HeaderActions({
  workspace,
  onCopyLink
}: {
  workspace: DocumentWorkspace;
  onCopyLink: () => void;
}) {
  const anyUploaded = workspace.activeFileCount > 0;
  const hasMerchantUploadLink = Boolean(
    workspace.merchantRequest.publicPath
  );

  return (
    <div className="flex flex-wrap items-center gap-4">
      {hasMerchantUploadLink ? (
        <TextActionButton icon={Copy} label="Copy upload link" onClick={onCopyLink} />
      ) : null}
      {anyUploaded ? (
        <TextActionButton
          icon={Download}
          label="Download all"
          href={`/applications/${workspace.applicationId}/documents/download-all`}
          nativeLink
        />
      ) : null}
    </div>
  );
}

function Header({
  workspace,
  onCopyLink
}: {
  workspace: DocumentWorkspace;
  onCopyLink: () => void;
}) {
  const meta = statusMeta(workspace.status);

  return (
    <div className="rounded-[14px] border border-[#E8EDF2] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <ProductChip product={workspace.product} size={44} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                style={serif}
                className="text-pretty text-[24px] font-medium leading-tight tracking-[-0.01em] text-[#172033]"
              >
                {workspace.merchantName}
              </h1>
              <Pill tone={meta.tone}>
                <StatusDot tone={meta.tone} />
                {workspace.status}
              </Pill>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#7A8696]">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="size-3.5 text-[#94A3B8]" strokeWidth={1.8} />
                {workspace.contact}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Landmark className="size-3.5 text-[#94A3B8]" strokeWidth={1.8} />
                {workspace.packageLabel} · {workspace.source}
              </span>
              <Link
                href={workspace.applicationHref}
                className="inline-flex items-center gap-1.5 font-medium text-[#0F766E] hover:text-[#0B5E59]"
              >
                <ExternalLink className="size-3.5" strokeWidth={1.9} />
                {workspace.applicationLabel}
              </Link>
            </div>
            <p className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#3B4A5C]">
              <meta.icon className={cn("size-4", TEXT_TONE[meta.tone])} strokeWidth={2} />
              {workspace.statusDetail}
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <HeaderActions
            workspace={workspace}
            onCopyLink={onCopyLink}
          />
        </div>
      </div>
    </div>
  );
}

function ArchivedDocumentWorkspaceBanner() {
  return (
    <section
      aria-labelledby="archived-documents-heading"
      className="rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#FEF3C7]">
          <Archive className="size-4 text-[#B45309]" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h2
            id="archived-documents-heading"
            className="text-[13px] font-semibold text-[#92400E]"
          >
            Application archived
          </h2>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#7A5A19]">
            Document history and files are preserved. Active requests, uploads, and message changes are unavailable.
          </p>
        </div>
      </div>
    </section>
  );
}

function SummaryCard({
  icon: Icon,
  tone,
  label,
  value,
  sub
}: {
  icon: LucideIcon;
  tone: Tone;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-[12px] border border-[#E8EDF2] bg-white p-4">
      <div className="flex items-center justify-between">
        <span className={cn("flex size-8 items-center justify-center rounded-[8px]", PILL[tone])}>
          <Icon className="size-4" strokeWidth={2} />
        </span>
        <StatusDot tone={tone} />
      </div>
      <p className="mt-3 text-[19px] font-semibold tracking-[-0.01em] text-[#172033]">
        {value}
      </p>
      <p className="text-[12.5px] font-medium text-[#3B4A5C]">{label}</p>
      <p className="mt-0.5 text-[11.5px] text-[#94A3B8]">{sub}</p>
    </div>
  );
}

function SummaryCards({ workspace }: { workspace: DocumentWorkspace }) {
  const merchantSummary = getRequiredReceivedSummary(
    getMerchantDocumentItems(workspace)
  );
  const additionalRequestItems = getAdditionalRequestItems(workspace);
  const additionalSummary = getRequiredReceivedSummary(additionalRequestItems);
  const hasActiveAdditionalRequests = additionalRequestItems.some(
    (item) => item.status !== "archived"
  );
  const internalFileCount = workspace.supportingItems.reduce(
    (total, item) => total + item.files.length,
    0
  );

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <SummaryCard
        icon={FileText}
        tone={receivedTone(merchantSummary.received, merchantSummary.total)}
        value={
          merchantSummary.total === 0
            ? "-"
            : `${merchantSummary.received}/${merchantSummary.total}`
        }
        label="Merchant documents"
        sub={merchantSummary.total === 0 ? "none required" : "required received"}
      />
      <SummaryCard
        icon={Send}
        tone={receivedTone(additionalSummary.received, additionalSummary.total)}
        value={
          additionalSummary.total === 0
            ? "-"
            : `${additionalSummary.received}/${additionalSummary.total}`
        }
        label="Additional requests"
        sub={
          additionalSummary.total > 0
            ? "required received"
            : hasActiveAdditionalRequests ? "none required" : "none requested"
        }
      />
      <SummaryCard
        icon={Paperclip}
        tone={internalFileCount > 0 ? "teal" : "neutral"}
        value={`${internalFileCount}`}
        label="Internal documents"
        sub={internalFileCount === 1 ? "file" : "files"}
      />
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  desc,
  right,
  children
}: {
  icon: LucideIcon;
  title: string;
  desc?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[14px] border border-[#E8EDF2] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex items-start justify-between gap-3 border-b border-[#EEF2F6] px-5 py-3.5">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-7 items-center justify-center rounded-[7px] bg-[#F4F6F9]">
            <Icon className="size-4 text-[#536170]" strokeWidth={1.9} />
          </span>
          <div>
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#172033]">
              {title}
            </h2>
            {desc ? <p className="mt-0.5 text-[12px] text-[#7A8696]">{desc}</p> : null}
          </div>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function InlineFeedback({ feedback }: { feedback: LocalFeedback }) {
  if (!feedback) {
    return null;
  }

  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed",
        PILL[feedback.tone]
      )}
    >
      <StatusDot tone={feedback.tone} />
      <span>{feedback.message}</span>
    </div>
  );
}

function StatusLine({ feedback }: { feedback: ScopedFeedback }) {
  return (
    <p
      className={cn(
        "mt-2 min-h-4 text-[11.5px] font-medium transition-colors",
        feedback
          ? feedback.tone === "error"
            ? "text-[#B42318]"
            : feedback.tone === "info"
              ? "text-[#2563A8]"
              : "text-[#0F766E]"
          : "text-transparent"
      )}
      aria-live="polite"
    >
      {feedback?.message ?? "\u00a0"}
    </p>
  );
}

function DocumentDraftForm({
  draft,
  saving,
  feedback,
  onDraftChange,
  onSave,
  onCancel
}: {
  draft: DocumentDraft;
  saving: boolean;
  feedback?: ScopedFeedback;
  onDraftChange: (draft: DocumentDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const required = draft.requirementLevel === "required";

  return (
    <div className="border-b border-[#EEF2F6] bg-[#FBFCFD] px-5 py-4">
      <p className="text-[13px] font-semibold text-[#172033]">
        {draft.id ? "Edit requested document" : "Add document"}
      </p>
      <label className="mt-3 block">
        <span className="block text-[11.5px] font-medium uppercase tracking-wide text-[#94A3B8]">
          Document name
        </span>
        <input
          value={draft.name}
          onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
          placeholder="e.g. Recent processing statement"
          className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE3EA] bg-white px-3 text-[12.5px] text-[#172033] outline-none transition-colors placeholder:text-[#B4BECC] focus:border-[#0F766E]"
        />
      </label>

      <button
        type="button"
        onClick={() =>
          onDraftChange({
            ...draft,
            requirementLevel: required ? "requested" : "required"
          })
        }
        className="mt-3 inline-flex items-center gap-2"
        aria-pressed={required}
      >
        <span
          className={cn(
            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
            required ? "bg-[#0F766E]" : "bg-[#CBD3DD]"
          )}
        >
          <span
            className={cn(
              "absolute size-4 rounded-full bg-white transition-transform",
              required ? "translate-x-[18px]" : "translate-x-0.5"
            )}
          />
        </span>
        <span className="text-[12.5px] font-medium text-[#172033]">Required</span>
      </button>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#7A8696]">
        {required
          ? "Merchant must upload this before the request is complete."
          : "Not required. Shown to the merchant, but does not block completion."}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <PrimaryButton
          icon={CheckCircle2}
          label={saving ? "Saving..." : "Save"}
          disabled={saving}
          onClick={onSave}
        />
        <SecondaryButton icon={Minus} label="Cancel" disabled={saving} onClick={onCancel} />
      </div>
      <StatusLine feedback={feedback ?? null} />
    </div>
  );
}

function SupportingDocumentDraftForm({
  draft,
  saving,
  feedback,
  onDraftChange,
  onUploadFiles,
  onCancel
}: {
  draft: SupportingDocumentDraft;
  saving: boolean;
  feedback?: ScopedFeedback;
  onDraftChange: (draft: SupportingDocumentDraft) => void;
  onUploadFiles: (files: File[]) => void;
  onCancel: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasName = draft.name.replace(/\s+/g, " ").trim().length > 0;
  const uploadDisabled = saving || !hasName;

  function openFilePicker() {
    if (uploadDisabled) {
      return;
    }

    fileInputRef.current?.click();
  }

  return (
    <div className="border-b border-[#EEF2F6] bg-[#FBFCFD] px-5 py-4">
      <p className="text-[13px] font-semibold text-[#172033]">Add supporting document</p>
      <p className="mt-1 text-[11.5px] text-[#7A8696]">
        Supporting uploads are internal documents and do not create merchant-facing requests.
      </p>
      <label className="mt-3 block">
        <span className="block text-[11.5px] font-medium uppercase tracking-wide text-[#94A3B8]">
          Supporting document name
        </span>
        <input
          value={draft.name}
          onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
          placeholder="e.g. Signed merchant agreement"
          className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE3EA] bg-white px-3 text-[12.5px] text-[#172033] outline-none transition-colors placeholder:text-[#B4BECC] focus:border-[#0F766E]"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <PrimaryButton
          icon={Upload}
          label={saving ? "Uploading..." : "Upload files"}
          disabled={uploadDisabled}
          onClick={openFilePicker}
        />
        <SecondaryButton icon={Minus} label="Cancel" disabled={saving} onClick={onCancel} />
      </div>
      <input
        ref={fileInputRef}
        className="sr-only"
        type="file"
        multiple
        accept={acceptedDocumentFileTypes}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";

          if (files.length > 0) {
            onUploadFiles(files);
          }
        }}
      />
      <p className="mt-2 text-[10.5px] text-[#94A3B8]">
        {acceptedDocumentFormatsLabel}.
      </p>
      <StatusLine feedback={feedback ?? null} />
    </div>
  );
}

function FileChildRow({
  file
}: {
  file: DocumentWorkspaceItem["files"][number];
}) {
  const meta = [file.fileType, file.sizeLabel, file.uploadedAtLabel].filter(Boolean);

  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <FileText className="size-3.5 shrink-0 text-[#B4BECC]" strokeWidth={1.9} />
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11.5px] text-[#94A3B8]">
          <span className="truncate font-mono text-[#536170]">
            {file.safeDisplayFilename}
          </span>
          {meta.map((part) => (
            <span key={part} className="inline-flex items-center gap-x-1.5">
              <span aria-hidden>·</span>
              <span>{part}</span>
            </span>
          ))}
          <span aria-hidden>·</span>
          <span className="font-medium text-[#7A8696]">{file.uploadedBy}</span>
        </p>
      </div>
      <IconButton
        icon={Download}
        label={`Download ${file.safeDisplayFilename}`}
        href={file.downloadHref}
        nativeLink
      />
    </div>
  );
}

function DocumentFiles({ item }: { item: DocumentWorkspaceItem }) {
  if (item.files.length === 0) {
    return null;
  }

  return (
    <div className="mt-1.5 border-l border-[#EEF2F6] pl-3">
      {item.files.map((file) => (
        <FileChildRow key={file.id} file={file} />
      ))}
    </div>
  );
}

function DocumentItemRow({
  item,
  variant = "merchant",
  uploadable = false,
  hideMenuUploadAction = false,
  uploadPending = false,
  onEdit,
  onArchive,
  onUploadFiles
}: {
  item: DocumentWorkspaceItem;
  variant?: RowVariant;
  uploadable?: boolean;
  hideMenuUploadAction?: boolean;
  uploadPending?: boolean;
  onEdit?: () => void;
  onArchive?: () => void;
  onUploadFiles?: (files: File[]) => void;
}) {
  const archived = item.status === "archived";
  const uploaded = item.files.length > 0;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadDisabled = uploadPending || !item.canUpload;
  const uploadActionSupported = uploadable && item.canUpload;
  const showInlineUpload = uploadable && !archived && !uploaded;
  const showMenuUpload =
    uploadActionSupported && uploaded && !hideMenuUploadAction;
  const showReceived = variant === "merchant" && uploaded;
  const showNotRequired =
    variant === "merchant" && !uploaded && item.requirementLevel !== "required";
  const merchantMenuGroups: MenuItem[][] = [
    [
      {
        label: "Edit requirement",
        icon: PenLine,
        disabled: !item.canEdit,
        disabledReason: item.canEdit ? null : item.editDisabledReason,
        onSelect: onEdit
      },
      ...(showMenuUpload
        ? [
            {
              label: "Upload another",
              icon: Upload,
              disabled: uploadDisabled,
              onSelect: () => fileInputRef.current?.click()
            }
          ]
        : [])
    ],
    [
      {
        label: "Archive requirement",
        icon: Archive,
        danger: true,
        disabled: !item.canRemove,
        disabledReason: item.canRemove ? null : item.removeDisabledReason,
        onSelect: onArchive
      }
    ]
  ];
  const internalMenuGroups: MenuItem[][] = [
    [],
    [
      {
        label: "Archive",
        icon: Archive,
        danger: true,
        disabled: !item.canRemove,
        disabledReason: item.canRemove ? null : item.removeDisabledReason,
        onSelect: onArchive
      }
    ]
  ];
  const menuGroups = variant === "internal" ? internalMenuGroups : merchantMenuGroups;

  return (
    <li className="px-5 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold tracking-[-0.005em] text-[#172033]">
              {item.name}
            </span>
            {archived ? <Pill tone="neutral">Archived</Pill> : showNotRequired ? <Pill tone="neutral">Optional</Pill> : null}
            {showReceived ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[11.5px] font-medium",
                  TEXT_TONE.green
                )}
              >
                <CheckCircle2 className="size-3.5" strokeWidth={2} />
                Received
              </span>
            ) : null}
          </div>
          {variant === "internal" && !uploaded ? (
            <p className="mt-0.5 text-[11.5px] text-[#94A3B8]">
              No files attached yet.
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {showInlineUpload ? (
            <IconButton
              icon={Upload}
              label={uploadPending ? "Uploading document" : "Upload document"}
              disabled={uploadDisabled}
              emphasis
              onClick={() => fileInputRef.current?.click()}
            />
          ) : null}
          {!archived ? <ItemOverflow groups={menuGroups} /> : null}
          {uploadable && !archived ? (
            <input
              ref={fileInputRef}
              className="sr-only"
              type="file"
              multiple
              accept={acceptedDocumentFileTypes}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";

                if (files.length > 0) {
                  onUploadFiles?.(files);
                }
              }}
            />
          ) : null}
        </div>
      </div>

      <DocumentFiles item={item} />

      {uploadable && !archived && !uploaded ? (
        <p className="mt-2 text-[10.5px] text-[#94A3B8] sm:hidden">
          Accepted formats: {acceptedDocumentFormatsLabel}.
        </p>
      ) : null}
    </li>
  );
}

function DocumentItemsSection({
  icon: Icon = FileText,
  title,
  desc,
  emptyTitle,
  emptyBody,
  items,
  documentDraft,
  documentActionPending,
  uploadingDocumentId,
  hideMenuUploadAction = false,
  onStartEdit,
  onDraftChange,
  onSaveDraft,
  onCancelDraft,
  onRemove,
  onUploadFiles,
  feedback = null
}: {
  icon?: LucideIcon;
  title: string;
  desc: string;
  emptyTitle: string;
  emptyBody: string;
  items: DocumentWorkspaceItem[];
  documentDraft: DocumentDraft | null;
  documentActionPending: boolean;
  uploadingDocumentId: string | null;
  hideMenuUploadAction?: boolean;
  onStartEdit: (item: DocumentWorkspaceItem) => void;
  onDraftChange: (draft: DocumentDraft) => void;
  onSaveDraft: () => void;
  onCancelDraft: () => void;
  onRemove: (item: DocumentWorkspaceItem) => void;
  onUploadFiles: (item: DocumentWorkspaceItem, files: File[]) => void;
  feedback?: ScopedFeedback;
}) {
  const showDraft =
    documentDraft &&
    !documentDraft.includeInCurrentRequest &&
    Boolean(documentDraft.id && items.some((item) => item.id === documentDraft.id));

  if (items.length === 0) {
    return (
      <Section
        icon={Icon}
        title={title}
        desc={desc}
      >
        {showDraft ? (
          <DocumentDraftForm
            draft={documentDraft}
            saving={documentActionPending}
            onDraftChange={onDraftChange}
            onSave={onSaveDraft}
            onCancel={onCancelDraft}
          />
        ) : null}
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-[#EAF6F4]">
            <Send className="size-5 text-[#0F766E]" strokeWidth={1.7} />
          </span>
          <p className="text-[13px] font-semibold text-[#172033]">{emptyTitle}</p>
          <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[#7A8696]">
            {emptyBody}
          </p>
        </div>
        <div className="px-5 pb-3 pt-1">
          <StatusLine feedback={feedback} />
        </div>
      </Section>
    );
  }

  return (
    <Section
      icon={Icon}
      title={title}
      desc={desc}
    >
      {showDraft ? (
        <DocumentDraftForm
          draft={documentDraft}
          saving={documentActionPending}
          onDraftChange={onDraftChange}
          onSave={onSaveDraft}
          onCancel={onCancelDraft}
        />
      ) : null}
      <ul className="divide-y divide-[#EEF2F6]">
        {items.map((item) => (
          <DocumentItemRow
            key={item.id}
            item={item}
            uploadable
            hideMenuUploadAction={hideMenuUploadAction}
            uploadPending={item.id === uploadingDocumentId}
            onEdit={() => onStartEdit(item)}
            onArchive={() => onRemove(item)}
            onUploadFiles={(files) => onUploadFiles(item, files)}
          />
        ))}
      </ul>
      <div className="px-5 pb-3 pt-1">
        <StatusLine feedback={feedback} />
      </div>
    </Section>
  );
}

function MerchantUploadLinkSection({
  workspace,
  linkActionPending,
  copyState,
  feedback,
  onStartRequestLink,
  onRevokeLink,
  onCopyLink
}: {
  workspace: DocumentWorkspace;
  linkActionPending: boolean;
  copyState: CopyState;
  feedback: ScopedFeedback;
  onStartRequestLink: () => void;
  onRevokeLink: () => void;
  onCopyLink: () => void;
}) {
  const merchantRequest = workspace.merchantRequest;
  const displayPublicPath =
    merchantRequest.publicPath;
  const linkDisplayValue =
    displayPublicPath ?? merchantRequest.linkDisplayValue;
  const showCreateLinkAction = merchantRequest.canCreateLink;
  const showRevokeAction = merchantRequest.canRevokeLink;

  return (
    <Section
      icon={LinkIcon}
      title="Merchant upload link"
      desc="The secure link the merchant uses to upload documents."
      right={
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {showCreateLinkAction ? (
            <TextActionButton
              icon={LinkIcon}
              label={linkActionPending ? "Creating..." : "Create link"}
              disabled={linkActionPending}
              onClick={onStartRequestLink}
            />
          ) : null}
          {showRevokeAction ? (
            <TextActionButton
              icon={Link2Off}
              label={linkActionPending ? "Revoking..." : "Revoke link"}
              disabled={linkActionPending}
              onClick={onRevokeLink}
            />
          ) : null}
        </div>
      }
    >
      <div className="px-5 py-4">
        {displayPublicPath ? (
          <div className="flex items-center gap-2 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#536170]">
              {displayPublicPath}
            </span>
            <button
              type="button"
              onClick={onCopyLink}
              disabled={linkActionPending}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 text-[12px] font-medium transition-colors",
                copyState === "copied"
                  ? "text-[#0F766E]"
                  : "text-[#0F766E] hover:text-[#0B5E59]"
              )}
              aria-label="Copy upload link"
            >
              {copyState === "copied" ? (
                <>
                  <Check className="size-3.5" strokeWidth={2.2} />
                  Copied
                </>
              ) : (
                <Copy className="size-4" strokeWidth={2} />
              )}
            </button>
          </div>
        ) : (
          <div className="rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2">
            <p className="truncate font-mono text-[12px] text-[#94A3B8]">
              {linkDisplayValue}
            </p>
            {merchantRequest.copyDisabledReason ? (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#7A8696]">
                {merchantRequest.copyDisabledReason}
              </p>
            ) : null}
          </div>
        )}
        <StatusLine feedback={feedback} />
      </div>
    </Section>
  );
}

function MerchantMessageSection({
  workspace,
  messageDraft,
  messageSaving,
  feedback,
  onStartMessageEdit,
  onMessageDraftChange,
  onSaveMessage,
  onCancelMessageEdit
}: {
  workspace: DocumentWorkspace;
  messageDraft: string | null;
  messageSaving: boolean;
  feedback: ScopedFeedback;
  onStartMessageEdit: () => void;
  onMessageDraftChange: (message: string) => void;
  onSaveMessage: () => void;
  onCancelMessageEdit: () => void;
}) {
  const merchantRequest = workspace.merchantRequest;
  const requestMessage =
    merchantRequest.requestMessage || merchantRequest.defaultMessage;

  return (
    <Section
      icon={Mail}
      title="Merchant message"
      desc="Shown at the top of the merchant's document upload form."
      right={
        messageDraft === null ? (
          <TextActionButton
            icon={PenLine}
            label="Edit message"
            disabled={!merchantRequest.canEditMessage}
            onClick={onStartMessageEdit}
          />
        ) : null
      }
    >
      <div className="px-5 py-4">
        {messageDraft === null ? (
          <p className="whitespace-pre-line rounded-[8px] border border-[#EEF2F6] bg-[#FBFCFD] px-3 py-2 text-[12.5px] leading-relaxed text-[#536170]">
            {requestMessage}
          </p>
        ) : (
          <div>
            <textarea
              aria-label="Merchant message"
              value={messageDraft}
              maxLength={maxRequestMessageLength}
              onChange={(event) => onMessageDraftChange(event.target.value)}
              className="min-h-28 w-full resize-y rounded-[8px] border border-[#DCE3EA] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#172033] outline-none transition-colors placeholder:text-[#B4BECC] focus:border-[#0F766E]"
              placeholder={merchantRequest.defaultMessage}
            />
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[11px] text-[#94A3B8]">
                {messageDraft.length}/{maxRequestMessageLength}
              </span>
              <div className="flex items-center gap-2">
                <PrimaryButton
                  icon={CheckCircle2}
                  label={messageSaving ? "Saving..." : "Save"}
                  disabled={messageSaving}
                  onClick={onSaveMessage}
                />
                <SecondaryButton
                  icon={Minus}
                  label="Cancel"
                  disabled={messageSaving}
                  onClick={onCancelMessageEdit}
                />
              </div>
            </div>
          </div>
        )}
        {merchantRequest.messageDisabledReason && messageDraft === null ? (
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#94A3B8]">
            {merchantRequest.messageDisabledReason}
          </p>
        ) : null}
        <StatusLine feedback={feedback} />
      </div>
    </Section>
  );
}

function AdditionalRequestsSection({
  workspace,
  items,
  documentDraft,
  documentActionPending,
  uploadingDocumentId,
  feedback,
  onStartAddDocument,
  onStartEdit,
  onDraftChange,
  onSaveDraft,
  onCancelDraft,
  onRemove,
  onUploadFiles
}: {
  workspace: DocumentWorkspace;
  items: DocumentWorkspaceItem[];
  documentDraft: DocumentDraft | null;
  documentActionPending: boolean;
  uploadingDocumentId: string | null;
  feedback: ScopedFeedback;
  onStartAddDocument: () => void;
  onStartEdit: (item: DocumentWorkspaceItem) => void;
  onDraftChange: (draft: DocumentDraft) => void;
  onSaveDraft: () => void;
  onCancelDraft: () => void;
  onRemove: (item: DocumentWorkspaceItem) => void;
  onUploadFiles: (item: DocumentWorkspaceItem, files: File[]) => void;
}) {
  const showDraft = Boolean(
    documentDraft &&
      ((documentDraft.includeInCurrentRequest && !documentDraft.id) ||
        (documentDraft.id && items.some((item) => item.id === documentDraft.id)))
  );

  return (
    <Section
      icon={Send}
      title="Additional requests"
      desc="Added to the merchant's upload link. Required unless marked Not required."
      right={
        showDraft ? null : (
          <TextActionButton
            label="+ Add document"
            disabled={!workspace.merchantRequest.canAddDocument}
            onClick={onStartAddDocument}
          />
        )
      }
    >
      {showDraft && documentDraft ? (
        <DocumentDraftForm
          draft={documentDraft}
          saving={documentActionPending}
          feedback={feedback}
          onDraftChange={onDraftChange}
          onSave={onSaveDraft}
          onCancel={onCancelDraft}
        />
      ) : null}

      {items.length === 0 && !showDraft ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
            <Send className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
          </span>
          <p className="text-[13px] font-semibold text-[#172033]">No additional requests</p>
          <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[#7A8696]">
            No additional requests yet. Use Add document to request one.
          </p>
        </div>
      ) : items.length > 0 ? (
        <ul className="divide-y divide-[#EEF2F6]">
          {items.map((item) => (
            <DocumentItemRow
              key={item.id}
              item={item}
              uploadable
              uploadPending={item.id === uploadingDocumentId}
              onEdit={() => onStartEdit(item)}
              onArchive={() => onRemove(item)}
              onUploadFiles={(files) => onUploadFiles(item, files)}
            />
          ))}
        </ul>
      ) : null}

      {!showDraft ? (
        <div className="px-5 pb-3 pt-1">
          <StatusLine feedback={feedback} />
        </div>
      ) : null}
    </Section>
  );
}

function SupportingSection({
  workspace,
  supportingDraft,
  supportingUploadPending,
  uploadingDocumentId,
  feedback,
  onStartSupportingUpload,
  onSupportingDraftChange,
  onCancelSupportingUpload,
  onUploadSupportingFiles,
  onArchiveSupportingDocument
}: {
  workspace: DocumentWorkspace;
  supportingDraft: SupportingDocumentDraft | null;
  supportingUploadPending: boolean;
  uploadingDocumentId: string | null;
  feedback: ScopedFeedback;
  onStartSupportingUpload: () => void;
  onSupportingDraftChange: (draft: SupportingDocumentDraft) => void;
  onCancelSupportingUpload: () => void;
  onUploadSupportingFiles: (files: File[]) => void;
  onArchiveSupportingDocument: (item: DocumentWorkspaceItem) => void;
}) {
  const supportingUploadDisabled =
    !workspace.actionAvailability.canUploadSupportingDocuments;
  const supportingUploadDisabledReason =
    workspace.actionAvailability.supportingUploadDisabledReason;

  return (
    <Section
      icon={Paperclip}
      title="Supporting / internal documents"
      desc="Internal-only uploads that support underwriting and the file. Never shown on merchant upload links."
      right={
        <TextActionButton
          label="+ Add document"
          disabled={supportingUploadDisabled}
          onClick={onStartSupportingUpload}
        />
      }
    >
      {supportingUploadDisabledReason ? (
        <p className="border-b border-[#EEF2F6] px-5 py-3 text-[11.5px] text-[#7A8696]">
          {supportingUploadDisabledReason}
        </p>
      ) : null}
      {supportingDraft ? (
        <SupportingDocumentDraftForm
          draft={supportingDraft}
          saving={supportingUploadPending}
          feedback={feedback}
          onDraftChange={onSupportingDraftChange}
          onUploadFiles={onUploadSupportingFiles}
          onCancel={onCancelSupportingUpload}
        />
      ) : null}
      {workspace.supportingItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
            <Paperclip className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
          </span>
          <p className="text-[13px] font-semibold text-[#172033]">No supporting documents</p>
          <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[#7A8696]">
            Add internal-only documents for review context without showing them on merchant upload links.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#EEF2F6]">
          {workspace.supportingItems.map((item) => (
            <DocumentItemRow
              key={item.id}
              item={item}
              variant="internal"
              uploadPending={item.id === uploadingDocumentId}
              onArchive={() => onArchiveSupportingDocument(item)}
            />
          ))}
        </ul>
      )}
      {!supportingDraft ? (
        <div className="px-5 pb-3 pt-1">
          <StatusLine feedback={feedback} />
        </div>
      ) : null}
    </Section>
  );
}

function ActivitySection({ workspace }: { workspace: DocumentWorkspace }) {
  return (
    <Section icon={Clock} title="Activity" desc="Selected document request and upload milestones.">
      {workspace.activityEvents.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
            <Clock className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
          </span>
          <p className="text-[13px] font-semibold text-[#172033]">No document activity yet</p>
          <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[#7A8696]">
            Activity will appear here as requests are activated, files are received, or documents are submitted.
          </p>
        </div>
      ) : (
        <ol className="px-5 py-4">
          {workspace.activityEvents.map((event, index) => {
            const last = index === workspace.activityEvents.length - 1;

            return (
              <li key={event.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", PILL[event.tone])}>
                    <Clock className="size-3.5" strokeWidth={2} />
                  </span>
                  {!last ? <span className="my-1 w-px flex-1 bg-[#EEF2F6]" /> : null}
                </div>
                <div className={cn("min-w-0", last ? "pb-0" : "pb-4")}>
                  <p className="text-[12.5px] font-medium text-[#3B4A5C]">{event.label}</p>
                  <p className="mt-0.5 text-[11.5px] text-[#94A3B8]">{event.time}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}

function RailRow({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-[12px] text-[#94A3B8]">{label}</span>
      <span className="min-w-0 truncate text-right text-[12.5px] font-medium text-[#3B4A5C]">
        {children}
      </span>
    </div>
  );
}

function DocumentSignedAgreementRailSection({
  signedAgreement
}: {
  signedAgreement: DocumentSignedAgreement | null;
}) {
  if (!signedAgreement) {
    return null;
  }

  return (
    <SignedAgreementFinalizedRailSection
      signedApplicationHref={signedAgreement.signedApplicationDownloadUrl}
      signatureCertificateHref={signedAgreement.signatureCertificateDownloadUrl}
      metadata={[
        `v${signedAgreement.artifactVersion}`,
        signedAgreement.finalizedLabel
      ]
        .filter(Boolean)
        .join(" · ")}
      isSyntheticFixture={signedAgreement.isSyntheticFixture}
    />
  );
}

function RightRail({
  workspace,
  signedAgreement
}: {
  workspace: DocumentWorkspace;
  signedAgreement: DocumentSignedAgreement | null;
}) {
  return (
    <div className="space-y-4">
      <DocumentSignedAgreementRailSection signedAgreement={signedAgreement} />

      <div className="rounded-[14px] border border-[#E8EDF2] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#94A3B8]">
          Related application
        </h3>
        <Link
          href={workspace.applicationHref}
          className="mt-2 flex items-center justify-between gap-2 rounded-[10px] border border-[#E8EDF2] bg-[#FBFCFD] px-3 py-2.5 transition-colors hover:border-[#C5CCD6]"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[#EAF6F4]">
              <Landmark className="size-3.5 text-[#0F766E]" strokeWidth={1.9} />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-[12px] text-[#172033]">
                {workspace.applicationLabel}
              </span>
              <span className="block text-[11px] text-[#94A3B8]">{workspace.packageLabel}</span>
            </span>
          </span>
          <ExternalLink className="size-3.5 shrink-0 text-[#94A3B8]" strokeWidth={1.9} />
        </Link>

        <div className="mt-1 divide-y divide-[#F1F4F7]">
          <RailRow label="Application status">
            <Pill tone="neutral">{workspace.applicationStatusLabel}</Pill>
          </RailRow>
          <RailRow label="Source">{workspace.source}</RailRow>
          <RailRow label="Assigned owner">{workspace.owner}</RailRow>
          <RailRow label="Last activity">{workspace.lastActivitySub}</RailRow>
        </div>

        <div className="mt-3">
          <SecondaryButton
            icon={ExternalLink}
            label="Open application"
            href={workspace.applicationHref}
            full
          />
        </div>
      </div>

      <div className="rounded-[14px] border border-[#E8EDF2] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#94A3B8]">
          Related merchant
        </h3>
        {workspace.merchantHref ? (
          <>
            <p className="mt-2 text-[13px] font-semibold text-[#172033]">{workspace.merchantName}</p>
            <p className="mt-0.5 text-[12px] text-[#7A8696]">
              This collection can surface merchant context because the Application is linked.
            </p>
            <div className="mt-3">
              <SecondaryButton
                icon={ExternalLink}
                label="Open merchant"
                href={workspace.merchantHref}
                full
              />
            </div>
          </>
        ) : (
          <p className="mt-2 text-[12px] leading-relaxed text-[#7A8696]">
            No linked Merchant yet. The document workspace remains Application-backed until promotion links a Merchant.
          </p>
        )}
      </div>

    </div>
  );
}

function DesktopTabs({
  active,
  setActive,
  id
}: {
  active: DocumentWorkspaceTabId;
  setActive: (id: DocumentWorkspaceTabId) => void;
  id: string;
}) {
  const [focused, setFocused] = useState(active);
  useEffect(() => setFocused(active), [active]);
  return (
    <div className="border-b border-[#EEF2F6]">
      <div
        role="tablist"
        aria-label="Document sections"
        className="flex items-center gap-0.5 overflow-x-auto"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(active);
        }}
        onKeyDown={(event) => {
          const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const index = tabs.indexOf(event.target as HTMLButtonElement);
          let next: number;
          if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          else return;
          event.preventDefault();
          tabs[next]?.focus();
        }}
      >
        {DOCUMENT_WORKSPACE_TABS.map((tab) => {
          const isActive = tab.id === active;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`${id}-panel`}
              tabIndex={focused === tab.id ? 0 : -1}
              onFocus={() => setFocused(tab.id)}
              onClick={() => setActive(tab.id)}
              className={cn(
                "relative whitespace-nowrap px-3 py-2.5 text-[13px] font-medium transition-colors",
                isActive
                  ? "text-[#0F766E]"
                  : "text-[#7A8696] hover:text-[#3B4A5C]"
              )}
            >
              {tab.label}
              {isActive ? (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#0F766E]" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DocumentWorkspaceClient({
  workspace,
  signedAgreement
}: {
  workspace: DocumentWorkspace;
  signedAgreement: DocumentSignedAgreement | null;
}) {
  const {
    containerRef,
    hasMeasuredWorkspaceWidth,
    isWorkspaceNarrow
  } = useWorkspaceNarrow();
  const router = useRouter();
  const sectionTabsId = useId();
  const [activeTab, setActiveTab] =
    useState<DocumentWorkspaceTabId>("all");
  const [documentDraft, setDocumentDraft] = useState<DocumentDraft | null>(null);
  const [supportingDraft, setSupportingDraft] =
    useState<SupportingDocumentDraft | null>(null);
  const [localFeedback, setLocalFeedback] = useState<LocalFeedback>(null);
  const [uploadingDocumentId, setUploadingDocumentId] = useState<string | null>(
    null
  );
  const [messageDraft, setMessageDraft] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [linkFeedback, setLinkFeedback] = useState<ScopedFeedback>(null);
  const [messageFeedback, setMessageFeedback] = useState<ScopedFeedback>(null);
  const [requestFeedback, setRequestFeedback] = useState<ScopedFeedback>(null);
  const [allRequestsUploadFeedback, setAllRequestsUploadFeedback] =
    useState<AllRequestsUploadFeedback>(null);
  const [supportingFeedback, setSupportingFeedback] = useState<ScopedFeedback>(null);
  const [supportingUploadPending, setSupportingUploadPending] = useState(false);
  const pageContext = useMemo(() => {
    const requestItems = [
      ...workspace.requestedItems,
      ...workspace.supportingItems
    ];
    const cappedRequests = capAssistantPageContextItems(
      requestItems,
      ASSISTANT_DOCUMENT_REQUEST_LIMIT
    );
    const publicPath =
      workspace.merchantRequest.publicPath;
    const safeApplicationLabel = assistantApplicationLabel(
      workspace.applicationLabel
    );
    const safeProductName = assistantProductName(workspace.product);

    return createAssistantPageContextSnapshot({
      route: `/documents/${workspace.applicationId}`,
      routePattern: "/documents/[id]",
      pageType: "document_detail",
      pageTitle: "Document workspace",
      workspace: "documents",
      activeTab:
        DOCUMENT_WORKSPACE_TABS.find((tab) => tab.id === activeTab)?.label ??
        activeTab,
      tabs: DOCUMENT_WORKSPACE_TABS.map((tab) => ({
        label: tab.label,
        active: tab.id === activeTab
      })),
      sections: [
        {
          label: "Document status",
          summary: `${workspace.status}; ${workspace.statusDetail}`
        },
        {
          label: "Merchant request link",
          summary: publicPath
            ? "Upload link is available to copy"
            : workspace.merchantRequest.copyDisabledReason ??
              "Upload link is not currently available"
        },
        {
          label: "Supporting documents",
          summary: `${workspace.supportingItems.length} internal document rows`
        }
      ],
      currentRecord: {
        type: "document_workspace",
        id: workspace.applicationId,
        title: workspace.merchantHref
          ? workspace.merchantName
          : "this Documents workspace",
        summary: workspace.contact,
        status: workspace.status,
        package: workspace.packageLabel,
        source: workspace.source,
        product: safeProductName,
        merchant: workspace.merchantHref ? workspace.merchantName : undefined,
        application: safeApplicationLabel,
        href: `/documents/${workspace.applicationId}`,
        fields: [
          { label: "Application", value: safeApplicationLabel },
          {
            label: "Linked merchant",
            value: workspace.merchantHref
              ? workspace.merchantName
              : "No linked Merchant yet"
          },
          { label: "Owner", value: workspace.owner },
          { label: "Last activity", value: workspace.lastActivitySub }
        ]
      },
      documents: {
        counts: {
          activeFileCount: workspace.activeFileCount,
          requestedItemCount: workspace.requestedCount,
          supportingItemCount: workspace.supportingItems.length
        },
        requests: cappedRequests.items.map((item) => ({
          name: item.name,
          status: item.status,
          required: item.requirementLevel === "required",
          files: item.files.slice(0, ASSISTANT_FILES_PER_REQUEST_LIMIT).map((file) => ({
            filename: file.safeDisplayFilename,
            status: file.uploadedBy
          })),
          actions: [
            {
              label: item.files.length > 0 ? "Upload another" : "Upload document",
              kind: "upload",
              disabled: !item.canUpload,
              disabledReason: item.uploadDisabledReason ?? undefined
            },
            ...item.files.slice(0, ASSISTANT_FILES_PER_REQUEST_LIMIT).map((file) => ({
              label: `Download ${file.safeDisplayFilename}`,
              kind: "download",
              href: file.downloadHref
            }))
          ]
        }))
      },
      links: [
        {
          label: "Related application",
          href: workspace.applicationHref,
          kind: "internal"
        },
        ...(workspace.merchantHref
          ? [
              {
                label: "Related merchant",
                href: workspace.merchantHref,
                kind: "internal" as const
              }
            ]
          : []),

      ],
      actions: [
        {
          label: publicPath ? "Copy upload link" : "Create link",
          kind: "copy_or_create_upload_link",
          // Bearer URLs must never enter Assistant context.
          href: `/documents/${workspace.applicationId}`,
          disabled: Boolean(workspace.merchantRequest.copyDisabledReason),
          disabledReason: workspace.merchantRequest.copyDisabledReason ?? undefined
        },
        {
          label: "Download all",
          kind: "download",
          href:
            workspace.activeFileCount > 0
              ? `/applications/${workspace.applicationId}/documents/download-all`
              : undefined,
          disabled: workspace.activeFileCount === 0,
          disabledReason:
            workspace.activeFileCount === 0 ? "No active files to download" : undefined
        },
        {
          label: "Upload supporting document",
          kind: "upload",
          disabled: !workspace.actionAvailability.canUploadSupportingDocuments,
          disabledReason:
            workspace.actionAvailability.supportingUploadDisabledReason ?? undefined
        }
      ],
      limits: {
        documentRequestsLimit: ASSISTANT_DOCUMENT_REQUEST_LIMIT,
        documentRequestsTotal: cappedRequests.total,
        filesPerRequestLimit: ASSISTANT_FILES_PER_REQUEST_LIMIT,
        truncated:
          cappedRequests.truncated ||
          requestItems.some((item) => item.files.length > ASSISTANT_FILES_PER_REQUEST_LIMIT)
      }
    });
  }, [activeTab, workspace]);

  useAssistantPageContextRegistration(pageContext);
  const [documentActionPending, startDocumentTransition] = useTransition();
  const [messageActionPending, startMessageTransition] = useTransition();

  useEffect(() => {
    if (copyState !== "copied") {
      return;
    }

    const timeoutId = window.setTimeout(() => setCopyState("idle"), 1600);
    return () => window.clearTimeout(timeoutId);
  }, [copyState]);

  function cancelDocumentDraft() {
    setDocumentDraft(null);
  }

  function setDocumentUploadFeedback(
    placement: UploadFeedbackPlacement,
    feedback: VisibleScopedFeedback
  ) {
    if (placement.kind === "all") {
      setAllRequestsUploadFeedback({
        section: placement.section,
        feedback
      });
      return;
    }

    if (placement.kind === "additional") {
      setRequestFeedback(feedback);
      return;
    }

    setLocalFeedback({
      tone:
        feedback.tone === "ok"
          ? "teal"
          : feedback.tone === "info"
            ? "blue"
            : "amber",
      message: feedback.message
    });
  }

  function clearDocumentUploadFeedback(placement: UploadFeedbackPlacement) {
    if (placement.kind === "all") {
      setAllRequestsUploadFeedback(null);
      return;
    }

    if (placement.kind === "additional") {
      setRequestFeedback(null);
      return;
    }

    setLocalFeedback(null);
  }

  function startDocumentAdd(options: { includeInCurrentRequest?: boolean } = {}) {
    const includeInCurrentRequest = Boolean(options.includeInCurrentRequest);

    if (includeInCurrentRequest && !workspace.merchantRequest.canAddDocument) {
      setLocalFeedback({
        tone: "blue",
        message:
          workspace.merchantRequest.addDocumentDisabledReason ??
          "Document-only link setup is required before adding documents to the merchant request."
      });
      return;
    }

    if (!includeInCurrentRequest && !workspace.actionAvailability.canAddRequestedRows) {
      setLocalFeedback({
        tone: "blue",
        message:
          workspace.actionAvailability.requestedRowsDisabledReason ??
          "Requested document changes are limited for this application state."
      });
      return;
    }

    setDocumentDraft({
      name: "",
      requirementLevel: "required",
      includeInCurrentRequest
    });
    setSupportingDraft(null);
    setRequestFeedback(null);
    setAllRequestsUploadFeedback(null);
    setLocalFeedback(null);
  }

  function startDocumentEdit(item: DocumentWorkspaceItem) {
    if (!item.canEdit) {
      setLocalFeedback({
        tone: "blue",
        message:
          item.editDisabledReason ??
          "Requested document changes are limited for this application state."
      });
      return;
    }

    setDocumentDraft({
      id: item.id,
      name: item.name,
      requirementLevel: item.requirementLevel,
      includeInCurrentRequest: false
    });
    setSupportingDraft(null);
    setRequestFeedback(null);
    setAllRequestsUploadFeedback(null);
    setLocalFeedback(null);
  }

  function saveDocumentDraft() {
    if (!documentDraft || documentActionPending) {
      return;
    }

    const draftItem = documentDraft.id
      ? workspace.requestedItems.find((item) => item.id === documentDraft.id)
      : null;

    if (documentDraft.id && !draftItem?.canEdit) {
      const feedback = {
        tone: "info" as const,
        message:
          draftItem?.editDisabledReason ??
          "Requested document changes are limited for this application state."
      };
      if (documentDraft.includeInCurrentRequest) {
        setRequestFeedback(feedback);
      } else {
        setLocalFeedback({ tone: "blue", message: feedback.message });
      }
      return;
    }

    if (!documentDraft.id && !workspace.actionAvailability.canAddRequestedRows) {
      const feedback = {
        tone: "info" as const,
        message:
          workspace.actionAvailability.requestedRowsDisabledReason ??
          "Requested document changes are limited for this application state."
      };
      if (documentDraft.includeInCurrentRequest) {
        setRequestFeedback(feedback);
      } else {
        setLocalFeedback({ tone: "blue", message: feedback.message });
      }
      return;
    }

    setRequestFeedback(null);
    startDocumentTransition(async () => {
      try {
        const savedDocumentName = documentDraft.name.replace(/\s+/g, " ").trim();
        const result = documentDraft.id
          ? await updateDocumentRequestRowAction({
              scopeType: "application",
              scopeId: workspace.applicationId,
              rowId: documentDraft.id,
              label: documentDraft.name,
              requirementLevel: documentDraft.requirementLevel
            })
          : documentDraft.includeInCurrentRequest
            ? await createDocumentRequestRowForCurrentRoundAction({
                applicationId: workspace.applicationId,
                label: documentDraft.name,
                requirementLevel: documentDraft.requirementLevel
              })
            : await createDocumentRequestRowAction({
                scopeType: "application",
                scopeId: workspace.applicationId,
                label: documentDraft.name,
                requirementLevel: documentDraft.requirementLevel
              });

        if (result.error) {
          if (documentDraft.includeInCurrentRequest) {
            setRequestFeedback({ tone: "error", message: result.error });
          } else {
            setLocalFeedback({ tone: "amber", message: result.error });
          }
          return;
        }
        setDocumentDraft(null);
        if (documentDraft.includeInCurrentRequest) {
          setRequestFeedback({
            tone: "ok",
            message: `${savedDocumentName || "Document"} added to the request.`
          });
        } else {
          setLocalFeedback({
            tone: "teal",
            message: documentDraft.id ? "Document row updated." : "Document row added."
          });
        }
        router.refresh();
      } catch {
        setLocalFeedback({ tone: "amber", message: "The request change could not be confirmed. Refresh to check its current state before trying again." });
      }
    });
  }

  function removeDocument(item: DocumentWorkspaceItem) {
    if (documentActionPending) return;
    if (!item.canRemove) {
      setLocalFeedback({
        tone: "blue",
        message:
          item.removeDisabledReason ??
          "Requested document changes are limited for this application state."
      });
      return;
    }

    startDocumentTransition(async () => {
      try {
        const result = await removeDocumentRequestRowAction({
          scopeType: "application",
          scopeId: workspace.applicationId,
          rowId: item.id
        });

        if (result.error) {
          setLocalFeedback({ tone: "amber", message: result.error });
          return;
        }

        if (documentDraft?.id === item.id) {
          setDocumentDraft(null);
        }
        setLocalFeedback({
          tone: "teal",
          message: "Document row archived."
        });
        router.refresh();
      } catch {
        setLocalFeedback({ tone: "amber", message: "The request change could not be confirmed. Refresh to check its current state before trying again." });
      }
    });
  }

  function uploadDocumentFiles(
    item: DocumentWorkspaceItem,
    files: File[],
    placement: UploadFeedbackPlacement = { kind: "global" }
  ) {
    if (!item.canUpload) {
      setDocumentUploadFeedback(placement, {
        tone: "info",
        message:
          item.uploadDisabledReason ??
          "This document request is not writable from this workspace state."
      });
      return;
    }

    if (files.length === 0) {
      return;
    }

    const validationError = getDocumentUploadValidationError(files);

    if (validationError) {
      setDocumentUploadFeedback(placement, {
        tone: "error",
        message: validationError
      });
      return;
    }

    setUploadingDocumentId(item.id);
    clearDocumentUploadFeedback(placement);
    startDocumentTransition(() => {
      void (async () => {
        let unfinalizedBlob: DirectDocumentUploadBlob | null = null;

        try {
          for (const file of files) {
            const blob = await uploadApplicationDocumentBlob({
              applicationId: workspace.applicationId,
              kind: "requested",
              rowId: item.id,
              file
            });

            unfinalizedBlob = blob;
            const result = await finalizeAgentDocumentUploadToRequestRowAction({
              applicationId: workspace.applicationId,
              rowId: item.id,
              blob
            });

            if (result.error) {
              setDocumentUploadFeedback(placement, {
                tone: "error",
                message:
                  files.length > 1
                    ? `${file.name}: ${result.error}`
                    : result.error
              });
              router.refresh();
              return;
            }

            unfinalizedBlob = null;
            captureWorkflowEvent("workflow_supporting_document_uploaded", {
              workflow_area: "document_upload",
              route: "/documents/[id]",
              document_kind: "requested",
              document_count: 1,
              response_status: "success"
            });
          }

          setDocumentUploadFeedback(placement, {
            tone: "ok",
            message:
              files.length > 1
                ? `${files.length} documents uploaded.`
                : "Document uploaded."
          });
          router.refresh();
        } catch (error) {
          if (unfinalizedBlob) {
            await cleanupApplicationDocumentDirectUploadsSafely({
              applicationId: workspace.applicationId,
              blobs: [unfinalizedBlob]
            });
          }

          setDocumentUploadFeedback(placement, {
            tone: "error",
            message: getDocumentUploadErrorMessage(error)
          });
        } finally {
          setUploadingDocumentId(null);
        }
      })();
    });
  }

  function startSupportingUpload() {
    if (!workspace.actionAvailability.canUploadSupportingDocuments) {
      setSupportingFeedback({
        tone: "info",
        message:
          workspace.actionAvailability.supportingUploadDisabledReason ??
          "Supporting uploads are not available for this application state."
      });
      return;
    }

    setSupportingDraft({ name: "" });
    setDocumentDraft(null);
    setSupportingFeedback(null);
    setLocalFeedback(null);
  }

  function startMessageEdit() {
    if (!workspace.merchantRequest.canEditMessage) {
      setMessageFeedback({
        tone: "info",
        message:
          workspace.merchantRequest.messageDisabledReason ??
          "Message editing is available when an active document-only link exists."
      });
      return;
    }

    setMessageDraft(
      workspace.merchantRequest.requestMessage ??
        workspace.merchantRequest.defaultMessage
    );
    setDocumentDraft(null);
    setSupportingDraft(null);
    setMessageFeedback(null);
    setLocalFeedback(null);
  }

  function saveRequestMessage() {
    const currentMessageDraft = messageDraft;
    const currentLinkId =
      workspace.merchantRequest.linkId;

    if (currentMessageDraft === null) {
      return;
    }

    if (!workspace.merchantRequest.canEditMessage) {
      setMessageFeedback({
        tone: "info",
        message:
          workspace.merchantRequest.messageDisabledReason ??
          "Message editing is available when an active document-only link exists."
      });
      return;
    }

    startMessageTransition(() => {
      void (async () => {
        setMessageFeedback(null);
        const result = await updateDocumentRequestMessageAction({
          applicationId: workspace.applicationId,
          linkId: currentLinkId,
          message: currentMessageDraft
        });

        if (result.error) {
          setMessageFeedback({ tone: "error", message: result.error });
          return;
        }
        setMessageDraft(null);
        setMessageFeedback({ tone: "ok", message: "Message saved." });
        router.refresh();
      })();
    });
  }

  function startRequestLink() {
    startMessageTransition(async () => {
      setLinkFeedback(null);
      try {
        const result = await startDocumentRequestLinkAction({ applicationId: workspace.applicationId });
        setLinkFeedback(result.error
          ? { tone: "error", message: result.error }
          : result.publicPath
            ? { tone: "ok", message: "Document request link created." }
            : { tone: "info", message: "This existing link has no stored URL. Refresh for revoke/create options." });
      } catch {
        setLinkFeedback({ tone: "error", message: "Link creation could not be confirmed. Refresh to check its status." });
      }
      router.refresh();
    });
  }

  function revokeRequestLink() {
    const { linkId, linkUpdatedAt } = workspace.merchantRequest;
    if (!linkId || !linkUpdatedAt) return;
    startMessageTransition(async () => {
      setCopyState("idle");
      setLinkFeedback(null);
      try {
        const result = await revokeDocumentRequestLinkAction({
          applicationId: workspace.applicationId, linkId, expectedUpdatedAt: linkUpdatedAt,
          expectedPublicPath: workspace.merchantRequest.publicPath,
        });
        setLinkFeedback(result.error
          ? { tone: "error", message: result.error }
          : { tone: "ok", message: "Link revoked." });
      } catch {
        setLinkFeedback({ tone: "error", message: "Revocation could not be confirmed. Refresh to check its status." });
      }
      router.refresh();
    });
  }

  async function copyMerchantUploadLink() {
    try {
      const result = await getDocumentRequestLinkForCopyAction({ applicationId: workspace.applicationId });
      if (result.error || !result.publicPath) {
        setCopyState("error");
        setLinkFeedback({ tone: "error", message: result.error ?? "Link is unavailable to copy." });
        router.refresh();
        return;
      }
      await navigator.clipboard.writeText(new URL(result.publicPath, window.location.origin).toString());
      setCopyState("copied");
      setLinkFeedback(null);
    } catch {
      setCopyState("error");
      setLinkFeedback({ tone: "error", message: "Copy link is unavailable in this browser context." });
    }
  }

  function uploadSupportingFiles(files: File[]) {
    if (!workspace.actionAvailability.canUploadSupportingDocuments) {
      setSupportingFeedback({
        tone: "info",
        message:
          workspace.actionAvailability.supportingUploadDisabledReason ??
          "Supporting uploads are not available for this application state."
      });
      return;
    }

    if (!supportingDraft) {
      return;
    }

    const cleanName = supportingDraft.name.replace(/\s+/g, " ").trim();

    if (!cleanName) {
      setSupportingFeedback({ tone: "error", message: "Document name is required." });
      return;
    }

    if (files.length === 0) {
      setSupportingFeedback({ tone: "error", message: "Choose at least one file." });
      return;
    }

    const validationError = getDocumentUploadValidationError(files);

    if (validationError) {
      setSupportingFeedback({ tone: "error", message: validationError });
      return;
    }

    setSupportingUploadPending(true);
    setSupportingFeedback(null);
    setLocalFeedback(null);
    startDocumentTransition(() => {
      void (async () => {
        const unfinalizedBlobs: DirectDocumentUploadBlob[] = [];

        try {
          for (const file of files) {
            const blob = await uploadApplicationDocumentBlob({
              applicationId: workspace.applicationId,
              kind: "supporting",
              supportingRowId: unfinalizedBlobs[0]?.supportingRowId,
              label: cleanName,
              file
            });

            unfinalizedBlobs.push(blob);
          }

          const result = await finalizeSupportingApplicationDocumentsUploadAction({
            applicationId: workspace.applicationId,
            label: cleanName,
            blobs: unfinalizedBlobs
          });

          if (result.error) {
            setSupportingFeedback({ tone: "error", message: result.error });
            router.refresh();
            return;
          }

          unfinalizedBlobs.length = 0;
          captureWorkflowEvent("workflow_supporting_document_uploaded", {
            workflow_area: "document_upload",
            route: "/documents/[id]",
            document_kind: "supporting",
            document_count: files.length,
            response_status: "success"
          });
          setSupportingDraft(null);
          setSupportingFeedback({
            tone: "ok",
            message:
              files.length > 1
                ? `${files.length} supporting files uploaded.`
                : "Supporting document uploaded."
          });
          router.refresh();
        } catch (error) {
          if (unfinalizedBlobs.length > 0) {
            await cleanupApplicationDocumentDirectUploadsSafely({
              applicationId: workspace.applicationId,
              blobs: unfinalizedBlobs
            });
          }

          setSupportingFeedback({
            tone: "error",
            message: getDocumentUploadErrorMessage(error)
          });
        } finally {
          setSupportingUploadPending(false);
        }
      })();
    });
  }

  const merchantDocumentItems = getMerchantDocumentItems(workspace);
  const additionalRequestItems = getAdditionalRequestItems(workspace);

  function renderDocumentItemsSection({
    icon,
    title,
    desc,
    emptyTitle,
    emptyBody,
    items,
    uploadFeedbackSection,
    hideMenuUploadAction = false
  }: {
    icon?: LucideIcon;
    title: string;
    desc: string;
    emptyTitle: string;
    emptyBody: string;
    items: DocumentWorkspaceItem[];
    uploadFeedbackSection?: "additional" | "merchant";
    hideMenuUploadAction?: boolean;
  }) {
    const sectionFeedback =
      uploadFeedbackSection &&
      allRequestsUploadFeedback?.section === uploadFeedbackSection
        ? allRequestsUploadFeedback.feedback
        : null;

    return (
      <DocumentItemsSection
        icon={icon}
        title={title}
        desc={desc}
        emptyTitle={emptyTitle}
        emptyBody={emptyBody}
        items={items}
        documentDraft={documentDraft}
        documentActionPending={documentActionPending}
        uploadingDocumentId={uploadingDocumentId}
        hideMenuUploadAction={hideMenuUploadAction}
        onStartEdit={startDocumentEdit}
        onDraftChange={setDocumentDraft}
        onSaveDraft={saveDocumentDraft}
        onCancelDraft={cancelDocumentDraft}
        onRemove={removeDocument}
        feedback={sectionFeedback}
        onUploadFiles={(item, files) =>
          uploadDocumentFiles(
            item,
            files,
            uploadFeedbackSection
              ? { kind: "all", section: uploadFeedbackSection }
              : { kind: "global" }
          )
        }
      />
    );
  }

  function renderAllRequestsTab() {
    return (
      <div className="space-y-4">
        {renderDocumentItemsSection({
          icon: FileText,
          title: "Initial documents",
          desc: "Gathered with the merchant's application.",
          emptyTitle: "No initial documents",
          emptyBody: "No initial document requests are on file for this merchant.",
          items: merchantDocumentItems,
          uploadFeedbackSection: "merchant",
          hideMenuUploadAction: !workspace.actionAvailability.canManageRequestedRows
        })}
        {renderDocumentItemsSection({
          icon: Send,
          title: "Additional requests",
          desc: "Documents requested after the initial submission.",
          emptyTitle: "No additional requests",
          emptyBody: "No additional requests yet. Compose merchant-facing requests from the Additional Requests tab.",
          items: additionalRequestItems,
          uploadFeedbackSection: "additional"
        })}
      </div>
    );
  }

  function renderAdditionalRequestsTab() {
    return (
      <div className="space-y-4">
        <MerchantUploadLinkSection
          workspace={workspace}
          linkActionPending={messageActionPending}
          copyState={copyState}
          feedback={linkFeedback}
          onStartRequestLink={startRequestLink}
          onRevokeLink={revokeRequestLink}
          onCopyLink={copyMerchantUploadLink}
        />
        <MerchantMessageSection
          workspace={workspace}
          messageDraft={messageDraft}
          messageSaving={messageActionPending}
          feedback={messageFeedback}
          onStartMessageEdit={startMessageEdit}
          onMessageDraftChange={setMessageDraft}
          onSaveMessage={saveRequestMessage}
          onCancelMessageEdit={() => {
            setMessageDraft(null);
            setMessageFeedback(null);
          }}
        />
        <AdditionalRequestsSection
          workspace={workspace}
          items={additionalRequestItems.filter((item) => item.status !== "archived")}
          documentDraft={documentDraft}
          documentActionPending={documentActionPending}
          uploadingDocumentId={uploadingDocumentId}
          feedback={requestFeedback}
          onStartAddDocument={() =>
            startDocumentAdd({ includeInCurrentRequest: true })
          }
          onStartEdit={startDocumentEdit}
          onDraftChange={setDocumentDraft}
          onSaveDraft={saveDocumentDraft}
          onCancelDraft={() => {
            cancelDocumentDraft();
            setRequestFeedback(null);
          }}
          onRemove={removeDocument}
          onUploadFiles={(item, files) =>
            uploadDocumentFiles(item, files, { kind: "additional" })
          }
        />
      </div>
    );
  }

  function renderTabBody() {
    switch (activeTab) {
      case "all":
        return renderAllRequestsTab();
      case "additional":
        return renderAdditionalRequestsTab();
      case "internal":
        return (
          <SupportingSection
            workspace={workspace}
            supportingDraft={supportingDraft}
            supportingUploadPending={supportingUploadPending}
            uploadingDocumentId={uploadingDocumentId}
            feedback={supportingFeedback}
            onStartSupportingUpload={startSupportingUpload}
            onSupportingDraftChange={setSupportingDraft}
            onCancelSupportingUpload={() => {
              setSupportingDraft(null);
              setSupportingFeedback(null);
            }}
            onUploadSupportingFiles={uploadSupportingFiles}
            onArchiveSupportingDocument={removeDocument}
          />
        );
      case "activity":
        return <ActivitySection workspace={workspace} />;
    }
  }

  return (
    <div className="min-h-full bg-[#FCFCFD]">
      <div
        ref={containerRef}
        className="mx-auto max-w-[1180px] px-4 py-5 md:px-6"
      >
        <PageBackLink href="/documents" label="Documents" />

        <div className="mt-3">
          <Header
            workspace={workspace}
            onCopyLink={copyMerchantUploadLink}
          />
        </div>

        {workspace.archivedAt ? (
          <div className="mt-4">
            <ArchivedDocumentWorkspaceBanner />
          </div>
        ) : null}

        <div className="mt-4">
          <SummaryCards workspace={workspace} />
        </div>

        {!hasMeasuredWorkspaceWidth || !isWorkspaceNarrow ? (
          <div
            className={cn(
              "mt-5",
              !hasMeasuredWorkspaceWidth && "hidden lg:block"
            )}
          >
            <DesktopTabs id={sectionTabsId} active={activeTab} setActive={setActiveTab} />
            <div className="grid grid-cols-[minmax(0,1fr)_320px] gap-6 pt-5">
              <div
                role="tabpanel"
                id={`${sectionTabsId}-panel`}
                aria-labelledby={`${sectionTabsId}-tab-${activeTab}`}
                tabIndex={0}
                className="min-w-0 space-y-4"
              >
                <InlineFeedback feedback={localFeedback} />
                {renderTabBody()}
              </div>
              <aside className="self-start">
                <div className="sticky top-5">
                  <RightRail
                    workspace={workspace}
                    signedAgreement={signedAgreement}
                  />
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {!hasMeasuredWorkspaceWidth || isWorkspaceNarrow ? (
          <div className={cn(!hasMeasuredWorkspaceWidth && "lg:hidden")}>
          <div className="sticky top-0 z-10 mb-4 mt-5 border-y border-[#EEF2F6] bg-[#FCFCFD]/95 py-2 backdrop-blur">
            <label className="sr-only" htmlFor="document-workspace-tab">
              Select section
            </label>
            <div className="relative">
              <select
                id="document-workspace-tab"
                value={activeTab}
                onChange={(event) =>
                  setActiveTab(event.target.value as DocumentWorkspaceTabId)
                }
                className="w-full appearance-none rounded-[9px] border border-[#DCE3EA] bg-white py-2.5 pl-3.5 pr-9 text-[13px] font-medium text-[#172033]"
              >
                {DOCUMENT_WORKSPACE_TABS.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {tab.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[#94A3B8]"
                strokeWidth={2}
              />
            </div>
          </div>

          <div className="space-y-4">
            <InlineFeedback feedback={localFeedback} />
            {renderTabBody()}
          </div>

          <div className="mt-8">
            <RightRail
              workspace={workspace}
              signedAgreement={signedAgreement}
            />
          </div>
        </div>
        ) : null}
      </div>
    </div>
  );
}
