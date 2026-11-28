import { ClerkRouteProvider } from "@/components/auth/clerk-route-provider";

export default function AccessPendingLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <ClerkRouteProvider>{children}</ClerkRouteProvider>;
}
