import { redirect } from "next/navigation";
import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { UserButton } from "@clerk/nextjs";
import Link from "next/link";

export default function AccessPendingPage() {
  if (isSandboxWorkspace()) redirect("/partner-access");
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAF9F7] px-6 py-12 text-foreground">
      <section className="w-full max-w-[440px] rounded-lg border border-[#E7ECF2] bg-white px-6 py-7 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-12 items-center justify-center rounded-lg bg-[#E6FAF8] px-4 text-[14px] font-semibold text-[#087F7A]">
          Two of Swords
        </div>
        <h1 className="text-[24px] font-semibold leading-[30px] tracking-normal text-[#172033]">
          Access pending
        </h1>
        <p className="mt-3 text-[15px] leading-6 text-[#5D6673]">
          You&apos;re signed in, but your Two of Swords access has not been activated
          yet. Please contact your Two of Swords admin.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <UserButton />
          <Link
            href="/sign-in"
            className="text-[14px] font-medium text-[#087F7A] hover:text-[#065E5A]"
          >
            Sign in with another account
          </Link>
        </div>
      </section>
    </main>
  );
}
