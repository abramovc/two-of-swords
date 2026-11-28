import { SignUp } from "@clerk/nextjs";

import { getSafeClerkRedirectUrl } from "@/lib/auth-redirects";

type SignUpPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const safeRedirectUrl = getSafeClerkRedirectUrl(
    (await searchParams) ?? {}
  );

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12">
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/sign-in"
        forceRedirectUrl={safeRedirectUrl}
        fallbackRedirectUrl="/"
        signInForceRedirectUrl={safeRedirectUrl}
        signInFallbackRedirectUrl="/"
      />
    </main>
  );
}
