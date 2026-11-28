import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  getPacketV2DemoFixture,
  PACKET_V2_DEMO_SLUGS,
  PacketV2DemoRouteShell,
} from "@/modules/public-packet-v2";

export const metadata: Metadata = {
  title: "Packet v2 demo · Two of Swords",
  description: "Fixture-backed Packet v2 public application demo.",
  robots: {
    index: false,
    follow: false,
  },
};

type PublicPacketV2DemoPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export function generateStaticParams() {
  return PACKET_V2_DEMO_SLUGS.map((slug) => ({ slug }));
}

export default async function PublicPacketV2DemoPage({
  params,
}: PublicPacketV2DemoPageProps) {
  const { slug } = await params;
  const fixture = getPacketV2DemoFixture(slug);

  if (!fixture) {
    notFound();
  }

  return <PacketV2DemoRouteShell fixture={fixture} />;
}
