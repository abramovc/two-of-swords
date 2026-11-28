import { AlertCircle } from "lucide-react";

import { PublicFormHeader } from "@/components/online-forms/public-form-header";

export function PublicFormUnavailable() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8]">
      <PublicFormHeader />

      <main className="mx-auto flex w-full max-w-[560px] flex-1 items-center px-4 py-12 sm:px-6">
        <div className="w-full overflow-hidden rounded-[16px] border border-[#E6EAEF] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="p-5 text-center sm:p-6">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0F766E]">
              <AlertCircle className="size-5" />
            </div>
            <h1 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-[#172033]">
              This application link is unavailable
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#536170]">
              This link is no longer available. Contact the person who sent it
              for help.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
