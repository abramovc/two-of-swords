import { ClerkProvider } from "@clerk/nextjs";

import { AssistantSessionCleanup } from "@/components/auth/assistant-session-cleanup";

export function ClerkRouteProvider({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/sign-in"
    >
      <AssistantSessionCleanup />
      {children}
    </ClerkProvider>
  );
}
