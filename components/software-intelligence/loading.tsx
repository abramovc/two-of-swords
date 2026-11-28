/** Placeholders contain no source results or freshness claims. */
export function SoftwareIntelligenceSourceLoading({ label }: { label: string }) {
  return (
    <section aria-label={label} aria-busy="true" className="text-[#DCEAE7]">
      <p className="text-[13px] font-medium uppercase tracking-wide">{label}</p>
      <p role="status" className="mt-3 text-sm">Loading {label}…</p>
      <div aria-hidden="true" className="mt-6 space-y-3">
        <div className="h-5 w-2/3 rounded bg-white/10" />
        <div className="h-5 w-full rounded bg-white/10" />
        <div className="h-5 w-5/6 rounded bg-white/10" />
      </div>
    </section>
  );
}
