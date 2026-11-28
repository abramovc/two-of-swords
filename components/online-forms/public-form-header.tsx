import { HelpCircle, ShieldCheck } from "lucide-react";

import { PublicFormHelpCopy } from "@/components/online-forms/public-form-help-copy";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";

type PublicFormHeaderProps = {
  alwaysShowTrustLabel?: boolean;
  compact?: boolean;
  publicContact?: PublicFormContact | null;
  trustLabel?: string;
};

function PaylinePublicWordmark({ compact }: { compact: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        className={`font-light leading-none tracking-normal text-white ${
          compact ? "text-[20px]" : "text-[22px]"
        }`}
      >
        Two of Swords
      </span>
      <svg
        viewBox="0 0 80 88"
        aria-hidden="true"
        className={`w-auto translate-y-[1px] ${compact ? "h-[15px]" : "h-[16px]"}`}
      >
        <defs>
          <linearGradient
            id="public-payline-wordmark-gradient"
            x1="0%"
            y1="0%"
            x2="100%"
            y2="0%"
          >
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="100%" stopColor="#0F766E" />
          </linearGradient>
        </defs>
        <path
          d="M14 12 L66 70 M66 12 L14 70 M8 60 L24 76 M56 76 L72 60"
          fill="url(#public-payline-wordmark-gradient)"
          stroke="url(#public-payline-wordmark-gradient)"
          strokeLinejoin="round"
          strokeWidth="7"
        />
      </svg>
    </div>
  );
}

export function PublicFormHeader({
  alwaysShowTrustLabel = false,
  compact = false,
  publicContact = null,
  trustLabel,
}: PublicFormHeaderProps) {
  const secureLabel = trustLabel ?? (compact ? "Secure" : "Secure session");

  return (
    <header
      className="sticky top-0 z-50 overflow-visible border-b border-white/10 bg-[#16243C]"
      style={{
        backgroundImage: [
          "radial-gradient(70% 140% at 88% -10%, rgba(94,234,212,0.16) 0%, rgba(94,234,212,0) 60%)",
          "linear-gradient(180deg, #16243C 0%, #0C3E3B 100%)",
        ].join(", "),
      }}
    >
      <div
        className={`mx-auto flex h-[56px] items-center justify-between gap-4 ${
          compact ? "max-w-[540px] px-5" : "max-w-[1200px] px-4 sm:px-6"
        }`}
      >
        <PaylinePublicWordmark compact={compact} />
        <div className="flex items-center gap-3">
          <div
            className={`items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11.5px] font-medium text-[#C9F2EA] ring-1 ring-inset ring-white/15 ${
              compact || alwaysShowTrustLabel ? "flex" : "hidden sm:flex"
            }`}
          >
            <ShieldCheck className="size-3.5" strokeWidth={2.2} />
            <span>{secureLabel}</span>
          </div>
          <details className="group relative [&>summary::-webkit-details-marker]:hidden">
            <summary
              className="flex size-8 cursor-pointer list-none items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]"
              aria-label="Help"
            >
              <HelpCircle className="size-4" />
            </summary>
            <div className="absolute right-0 top-10 z-[60] w-[min(280px,calc(100vw-2rem))] rounded-lg border border-[#E5EAF0] bg-white p-4 text-left shadow-[0_12px_32px_rgba(23,32,51,0.12)]">
              <p className="text-[13px] font-semibold text-[#172033]">
                Need help?
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#536170]">
                <PublicFormHelpCopy publicContact={publicContact} />
              </p>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
