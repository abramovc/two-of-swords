import { ClerkRouteProvider } from "@/components/auth/clerk-route-provider";

export default function SignInLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <ClerkRouteProvider>{children}</ClerkRouteProvider>;
}
