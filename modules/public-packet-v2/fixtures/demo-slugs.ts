export type PacketV2DemoMode = "happy-path" | "manual-review" | "multi-account"
export type PacketV2DemoConnectionOutcome =
  | "success"
  | "failed"
  | "cancelled"
  | "unsupported"
export type PacketV2AccountMode = "single" | "multiple"
export type PacketV2DemoConnectionState =
  | "idle"
  | "opening"
  | "returning"
  | "setup"
  | "success"
  | "failed"
  | "cancelled"
  | "unsupported"

export type PacketV2DemoFixture = {
  slug: string
  label: string
  mode: PacketV2DemoMode
  description: string
  enabled: boolean
  initialStep: number
  connectionOutcome: PacketV2DemoConnectionOutcome
  accountMode: PacketV2AccountMode
}

const PACKET_V2_DEMO_FIXTURES = [
  {
    slug: "bayside-coffee-demo",
    label: "Bayside Coffee demo",
    mode: "happy-path",
    description: "Canonical fixture-backed Packet v2 demo.",
    enabled: true,
    initialStep: 0,
    connectionOutcome: "success",
    accountMode: "single",
  },
  {
    slug: "manual-review-demo",
    label: "Manual review demo",
    mode: "manual-review",
    description: "Fixture slug reserved for the failed/cancelled bank connection path.",
    enabled: true,
    initialStep: 0,
    connectionOutcome: "unsupported",
    accountMode: "single",
  },
  {
    slug: "multi-account-demo",
    label: "Multi-account demo",
    mode: "multi-account",
    description: "Fixture slug reserved for multiple-account selection mechanics.",
    enabled: true,
    initialStep: 0,
    connectionOutcome: "success",
    accountMode: "multiple",
  },
] as const satisfies PacketV2DemoFixture[]

export const PACKET_V2_DEMO_SLUGS = PACKET_V2_DEMO_FIXTURES.map(
  (fixture) => fixture.slug,
)

export function getPacketV2DemoFixture(slug: string) {
  return PACKET_V2_DEMO_FIXTURES.find(
    (fixture) => fixture.enabled && fixture.slug === slug,
  ) ?? null
}
