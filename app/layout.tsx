import type { Metadata } from "next";
import { Fraunces } from "next/font/google";

import { ProductionAnalytics } from "@/components/analytics/production-analytics";

import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
  axes: ["opsz", "SOFT"]
});

export const metadata: Metadata = {
  title: "Two of Swords",
  description: "Lean merchant intake and boarding platform foundation."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={fraunces.variable}>
      <body className="font-sans antialiased">
        {children}
        {process.env.VERCEL_TARGET_ENV !== "partner-sandbox" && <ProductionAnalytics />}
      </body>
    </html>
  );
}
