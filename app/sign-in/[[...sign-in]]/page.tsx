import { auth } from "@clerk/nextjs/server";
import { SignIn } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { Inter } from "next/font/google";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getLegalDocumentUrls } from "@/lib/legal-links";

import { getSafeClerkRedirectUrl } from "@/lib/auth-redirects";

const inter = Inter({
  subsets: ["latin"],
  display: "swap"
});

type SignInPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function PaylineWordmark({ className }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3.5 ${className ?? ""}`}>
      <span className="text-5xl font-light leading-none tracking-tight text-white">
        Two of Swords
      </span>
      <svg
        viewBox="0 0 80 88"
        aria-hidden="true"
        className="h-[34px] w-auto translate-y-[3px]"
      >
        <defs>
          <linearGradient id="paylineMint" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="100%" stopColor="#0F766E" />
          </linearGradient>
        </defs>
        <path
          d="M14 12 L66 70 M66 12 L14 70 M8 60 L24 76 M56 76 L72 60"
          fill="url(#paylineMint)"
          stroke="url(#paylineMint)"
          strokeLinejoin="round"
          strokeWidth="7"
        />
      </svg>
    </div>
  );
}

function MobilePaylineMark() {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-[#0A1330] px-4 py-2">
      <span className="text-xl font-light leading-none tracking-tight text-white">
        Two of Swords
      </span>
      <svg viewBox="0 0 88 100" aria-hidden="true" className="h-4 w-auto">
        <defs>
          <linearGradient
            id="paylineMintSm"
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
          fill="url(#paylineMintSm)"
          stroke="url(#paylineMintSm)"
          strokeLinejoin="round"
          strokeWidth="7"
        />
      </svg>
    </div>
  );
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const safeRedirectUrl = getSafeClerkRedirectUrl(
    (await searchParams) ?? {}
  ) ?? "/";
  const { userId } = await auth({ treatPendingAsSignedOut: true });

  // Authentication is not admission: the destination keeps its server checks.
  if (userId) redirect(safeRedirectUrl);

  const legalUrls = getLegalDocumentUrls();

  return (
    <main className={`${inter.className} flex min-h-screen`}>
      <section
        className="relative hidden overflow-hidden lg:flex lg:w-1/2"
        style={{
          backgroundImage: [
            "radial-gradient(80% 45% at 50% 105%, rgba(13,160,155,0.4) 0%, rgba(13,160,155,0) 55%)",
            "linear-gradient(180deg, #16243C 0%, #0C3E3B 100%)"
          ].join(", ")
        }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ boxShadow: "inset 0 0 150px 50px rgba(4,12,22,0.55)" }}
        />
        <div
          className="pointer-events-none absolute inset-0 mix-blend-overlay"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
            opacity: 0.05
          }}
        />

        <div className="relative z-10 flex w-full flex-col items-center justify-center px-12">
          <PaylineWordmark className="h-12" />
        </div>
      </section>

      <section className="flex flex-1 flex-col bg-[#FAF9F7]">
        <div className="p-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[14px] text-[#78716C] transition-colors hover:text-[#1C1917]"
          >
            <ArrowLeft className="size-4" strokeWidth={2} aria-hidden="true" />
            Home
          </Link>
        </div>

        <div className="flex flex-1 items-center justify-center px-6 pb-12">
          <div className="w-full max-w-[400px]">
            <div className="mb-8 text-center">
              <div className="mb-6 flex justify-center lg:hidden">
                <MobilePaylineMark />
              </div>

              <h1 className="mb-2 text-[28px] font-semibold tracking-[-0.02em] text-[#1C1917]">
                Sign in to Two of Swords
              </h1>
              <p className="text-[15px] text-[#78716C]">
                Welcome back! Please sign in to continue
              </p>
            </div>

            <SignIn
              routing="path"
              path="/sign-in"
              signUpUrl="/sign-up"
              forceRedirectUrl={safeRedirectUrl}
              fallbackRedirectUrl={safeRedirectUrl}
              signUpForceRedirectUrl={safeRedirectUrl}
              signUpFallbackRedirectUrl={safeRedirectUrl}
              appearance={{
                variables: {
                  colorPrimary: "#0F766E",
                  colorText: "#1C1917",
                  colorTextSecondary: "#78716C",
                  colorBackground: "#FFFFFF",
                  colorInputBackground: "#FFFFFF",
                  colorInputText: "#1C1917",
                  borderRadius: "12px",
                  fontFamily: inter.style.fontFamily
                },
                elements: {
                  // Reserve the email step's space so password reveal cannot shrink the shell.
                  rootBox: "mx-auto min-h-[21rem] w-full overflow-visible",
                  cardBox: "w-full overflow-visible pt-0 shadow-none",
                  card:
                    "w-full overflow-visible rounded-none border-0 bg-transparent px-0 pb-0 pt-0 shadow-none",
                  header: "hidden",
                  main: "overflow-visible",
                  socialButtonsRoot: "mb-4 overflow-visible pt-0",
                  socialButtons: "overflow-visible",
                  socialButtonsBlockButton:
                    "h-[48px] overflow-visible rounded-xl border border-[#E8E4DF] bg-white text-[15px] font-medium text-[#1C1917] shadow-none ring-0 transition-colors hover:border-[#0F766E]/30 hover:bg-[#FDFCFB] focus-visible:ring-2 focus-visible:ring-[#0F766E]/15",
                  socialButtonsBlockButtonText:
                    "text-[15px] font-medium text-[#1C1917]",
                  dividerRow: "mb-5 mt-0 gap-4",
                  dividerLine: "bg-[#E8E4DF]",
                  dividerText: "text-[14px] text-[#A8A29E]",
                  form: "space-y-4",
                  formFieldLabel:
                    "mb-2 text-[14px] font-medium text-[#1C1917]",
                  formFieldInputGroup: "mt-0 overflow-visible",
                  formFieldInput:
                    "h-[48px] rounded-xl border border-[#E8E4DF] bg-white px-4 text-[15px] text-[#1C1917] shadow-none ring-0 transition-colors placeholder:text-[#A8A29E] hover:border-[#D8D1C8] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10",
                  otpCodeFieldInputs: "gap-2 overflow-visible pt-1",
                  otpCodeFieldInput:
                    "h-11 w-10 rounded-xl border border-[#E8E4DF] bg-white text-[#1C1917] shadow-none ring-0 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/10",
                  formButtonPrimary:
                    "h-[48px] rounded-xl bg-gradient-to-r from-[#087F7A] to-[#0ABAB5] text-[15px] font-semibold text-white shadow-none transition-all hover:from-[#065E5A] hover:to-[#087F7A] active:scale-[0.98] after:ml-2 after:content-['→']",
                  footer: "hidden",
                  footerActionText: "text-[#78716C]",
                  footerActionLink:
                    "font-medium text-[#0F766E] hover:text-[#0B5E59]",
                  identityPreviewText: "text-[#1C1917]",
                  formResendCodeLink:
                    "font-medium text-[#0F766E] hover:text-[#0B5E59]"
                }
              }}
            />
          </div>
        </div>

        <div className="border-t border-[#EEF2F6] px-6 py-4">
          <div className="flex items-center justify-center gap-4 text-[12px] text-[#7A8696]">
            {legalUrls.privacy ? (
              <Link href={legalUrls.privacy} className="transition-colors hover:text-[#536170]">Privacy Policy</Link>
            ) : <span>Privacy Policy</span>}
            <span aria-hidden="true">·</span>
            {legalUrls.terms ? (
              <Link href={legalUrls.terms} className="transition-colors hover:text-[#536170]">Terms of Service</Link>
            ) : <span>Terms of Service</span>}
          </div>
        </div>
      </section>
    </main>
  );
}
