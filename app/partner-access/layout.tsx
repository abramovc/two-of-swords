import { ClerkRouteProvider } from "@/components/auth/clerk-route-provider";
export default function PartnerAccessLayout({ children }: { children: React.ReactNode }) {
  return <ClerkRouteProvider>{children}</ClerkRouteProvider>;
}
