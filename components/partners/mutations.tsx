"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PartnerDetail, TermRow } from "@/modules/partners/contracts";
import { cancelPartnerTermAction } from "@/modules/partners/actions";
import { Panel, Field, inputClass } from "./presentation";
import { AppSelect } from "./pinned/app-select";
import { SaveControls, usePartnerSave } from "./forms";
export function IdentityEditor({
  detail: d,
  close,
}: {
  detail: PartnerDetail;
  close: () => void;
}) {
  const save = usePartnerSave();
  const [user, setUser] = useState(d.partner.userId ?? "");
  const [reason, setReason] = useState("");
  return (
    <Panel title="Verified workspace identity">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save.submit(
            {
              operation: "linkPartnerUser",
              payeeId: d.partner.id,
              expectedStamp: d.partner.stamp,
              userId: user || null,
              reason,
            },
            close,
          );
        }}
      >
        <fieldset disabled={save.locked} className="space-y-4">
          <Field label="Verified existing user">
            <AppSelect
              aria-label="Verified existing user"
              className={inputClass}
              value={user}
              onValueChange={setUser}
              disabled={save.locked}
              options={[
                { value: "", label: "No linked identity" },
                ...d.candidates.map((u) => ({
                  value: u.id,
                  label: `${u.name} · ${u.email}`,
                })),
              ]}
            />
          </Field>
          <Field label="Reason for identity change">
            <input
              className={inputClass}
              required
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </fieldset>
        <p className="mt-3 text-sm text-[#66727F]">
          Link only the verified person this Partner represents. This grants
          access to this Partner’s own economics and agreements, not Merchant
          workspaces.
        </p>
        <SaveControls {...save} cancel={close} />
      </form>
    </Panel>
  );
}
export function Cancellation({
  detail: d,
  term,
  close,
}: {
  detail: PartnerDetail;
  term: TermRow;
  close: () => void;
}) {
  const router = useRouter();
  const pending = useRef<Parameters<typeof cancelPartnerTermAction>[0] | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  return (
    <Panel title={`Cancel scheduled change · ${term.month.slice(0, 7)}`}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          pending.current ??= {
            requestId: crypto.randomUUID(),
            payeeId: d.partner.id,
            scheduleId: term.scheduleId,
            termVersionId: term.id,
            expectedGeneration: d.generation,
            reason,
          };
          setBusy(true);
          try {
            const result = await cancelPartnerTermAction(pending.current);
            if (result.ok) {
              router.refresh();
              close();
            } else {
              setError(result.error);
              if (result.error !== "unconfirmed") pending.current = null;
            }
          } catch {
            setError("unconfirmed");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Reason for cancellation">
          <input
            className={inputClass}
            required
            maxLength={2000}
            disabled={busy || error === "unconfirmed"}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <p className="mt-3 text-sm text-[#66727F]">
          Only this future change is cancelled. Other boundaries and recorded
          history are preserved.
        </p>
        <SaveControls
          busy={busy}
          error={error}
          label="Cancel scheduled change"
          cancel={close}
        />
      </form>
    </Panel>
  );
}
