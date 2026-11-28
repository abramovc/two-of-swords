import { PACKET_V2_SELECTED_FLOW_ENTRIES } from "./selected-flow-entries"

// Demo/presentation-only preview shell for the selected Packet v2 v0 design.
export function PublicPacketV2SelectedShell() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <header className="max-w-2xl">
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-teal-700">
            Selected flow
          </p>
          <h1 className="mt-3 text-balance font-[family-name:var(--font-fraunces)] text-4xl font-light leading-[1.1] tracking-tight text-slate-900">
            The canonical application, desktop and mobile
          </h1>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-slate-500">
            The selected Editorial Minimal flow, shown as full desktop screens paired
            with their mobile counterparts. Merchant-facing throughout — no internal
            sidebar, controlled content width, and a two-column layout only where it
            genuinely helps. Required and incomplete states read as soft amber; nothing
            turns red unless there&apos;s a true validation failure. Placeholder data only —
            no real Plaid connection or production integration.
          </p>
        </header>

        <div className="mt-14 space-y-20">
          {PACKET_V2_SELECTED_FLOW_ENTRIES.map(({ n, title, phase, Desktop, Mobile }) => (
            <section key={n} className="scroll-mt-8">
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[12px] font-semibold tabular-nums text-white">
                  {n}
                </span>
                <div>
                  <h2 className="text-[15px] font-semibold text-slate-800">{title}</h2>
                  <p className="text-[12px] text-slate-400">{phase}</p>
                </div>
              </div>

              <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start">
                {/* Desktop screen — primary */}
                <div className="min-w-0">
                  <p className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
                    Desktop
                  </p>
                  <Desktop />
                </div>

                {/* Mobile counterpart */}
                <div className="justify-self-start xl:justify-self-end">
                  <p className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
                    Mobile
                  </p>
                  <Mobile />
                </div>
              </div>
            </section>
          ))}
        </div>

        <p className="mt-16 text-center text-[12px] text-slate-400">
          Concept only · placeholder data · no real Plaid or production integration
        </p>
      </div>
    </main>
  )
}

export const PacketV2SelectedFlowPreview = PublicPacketV2SelectedShell
