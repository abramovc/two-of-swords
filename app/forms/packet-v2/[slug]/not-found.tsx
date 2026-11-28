import { AlertCircle } from "lucide-react";

import { PacketV2Wordmark } from "@/modules/public-packet-v2/components/packet-v2-wordmark";

export default function PacketV2DemoNotFound() {
  return (
    <main className="flex min-h-screen items-center bg-slate-50 px-5 py-12 text-slate-900">
      <section className="mx-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="flex justify-center">
          <PacketV2Wordmark />
        </div>
        <div className="mx-auto mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-700">
          <AlertCircle className="h-5 w-5" />
        </div>
        <p className="mt-5 text-[11px] font-medium uppercase tracking-[0.22em] text-teal-700">
          Packet v2 demo
        </p>
        <h1 className="mt-2 font-[family-name:var(--font-fraunces)] text-[30px] font-light leading-[1.1] tracking-tight">
          Demo unavailable
        </h1>
        <p className="mt-3 text-[14px] leading-relaxed text-slate-500">
          This Packet v2 demo link is not one of the available fixture slugs.
          Check the link or use a known demo URL.
        </p>
      </section>
    </main>
  );
}
