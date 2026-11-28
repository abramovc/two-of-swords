import type { ReactNode } from "react";
import { Eye, Save, Send } from "lucide-react";

import { builderFocusClassName } from "./styles";

type PacketRailActionsProps = {
  sendActionLabel: string;
  saveDraftLabel?: string;
  previewLabel?: string;
  showSendAction?: boolean;
  showPreviewAction?: boolean;
  onPreviewPacketClick?: () => void;
  saveDraftAction?: (formData: FormData) => void | Promise<void>;
  saveDraftDisabled?: boolean;
  saveDraftHiddenFields?: ReactNode;
};

export function PacketRailActions({
  sendActionLabel,
  saveDraftLabel = "Save draft",
  previewLabel = "Preview packet",
  showSendAction = true,
  showPreviewAction = true,
  onPreviewPacketClick,
  saveDraftAction,
  saveDraftDisabled = false,
  saveDraftHiddenFields
}: PacketRailActionsProps) {
  return (
    <div className="space-y-2">
      {saveDraftAction ? (
        <form action={saveDraftAction}>
          {saveDraftHiddenFields}
          <button
            type="submit"
            disabled={saveDraftDisabled}
            className={`flex h-[36px] w-full items-center justify-center gap-1.5 rounded-[9px] border border-[#E5EAF0] bg-white text-[13px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#F8FAFB] disabled:cursor-not-allowed disabled:bg-[#F8FAFB] disabled:text-[#94A3B8] ${builderFocusClassName}`}
          >
            <Save className="size-4" strokeWidth={2} />
            {saveDraftLabel}
          </button>
        </form>
      ) : (
        <button
          type="button"
          className={`flex h-[36px] w-full items-center justify-center gap-1.5 rounded-[9px] border border-[#E5EAF0] bg-[#F8FAFB] text-[13px] font-medium text-[#94A3B8] disabled:cursor-not-allowed ${builderFocusClassName}`}
          disabled
        >
          <Save className="size-4" strokeWidth={2} />
          {saveDraftLabel}
        </button>
      )}
      {showPreviewAction ? (
        <button
          type="button"
          onClick={onPreviewPacketClick}
          className={`flex h-[36px] w-full items-center justify-center gap-1.5 rounded-[9px] border border-[#E5EAF0] bg-white text-[13px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#F8FAFB] disabled:cursor-not-allowed disabled:bg-[#F8FAFB] disabled:text-[#94A3B8] ${builderFocusClassName}`}
          disabled={!onPreviewPacketClick}
        >
          <Eye className="size-4" strokeWidth={2} />
          {previewLabel}
        </button>
      ) : null}
      {showSendAction ? (
        <button
          type="button"
          className={`flex h-[36px] w-full items-center justify-center gap-1.5 rounded-[9px] bg-[#F5F7F9] text-[13px] font-medium text-[#94A3B8] transition-colors disabled:cursor-not-allowed ${builderFocusClassName}`}
          disabled
        >
          <Send className="size-4" strokeWidth={2} />
          {sendActionLabel}
        </button>
      ) : null}
    </div>
  );
}
