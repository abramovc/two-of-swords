"use client"

import { Check } from "lucide-react"

import { cn } from "@/lib/utils"

import {
  ACCOUNT_SELECTION_COPY,
  formatPacketV2Account,
  PACKET_V2_FAKE_ACCOUNTS,
} from "../fixtures/selected-flow"
import { usePacketV2Demo } from "./packet-v2-demo-context"

function AccountChoice({
  accountId,
  selected,
  onSelect,
}: {
  accountId: string
  selected: boolean
  onSelect: (accountId: string) => void
}) {
  const account = PACKET_V2_FAKE_ACCOUNTS.find((item) => item.id === accountId)

  if (!account) {
    return null
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(account.id)}
      className={cn(
        "flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
        selected
          ? "border-teal-300 bg-teal-50/70 text-teal-900"
          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300",
      )}
    >
      <span>
        <span className="block text-[14px] font-medium">
          {account.label} ending in {account.ending}
        </span>
        <span className="mt-0.5 block text-[12px] text-slate-400">
          {account.description}
        </span>
      </span>
      {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />}
    </button>
  )
}

function SameAccountChoice({
  active,
  children,
  onClick,
}: {
  active: boolean
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
        active
          ? "border-teal-300 bg-teal-50 text-teal-800"
          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800",
      )}
    >
      {active && <Check className="h-3.5 w-3.5" />}
      {children}
    </button>
  )
}

export function PacketV2AccountSelection() {
  const demo = usePacketV2Demo()

  if (!demo || demo.fixture.accountMode !== "multiple") {
    return null
  }

  const depositAccount = PACKET_V2_FAKE_ACCOUNTS.find(
    (account) => account.id === demo.depositAccountId,
  )
  const feeAccount = PACKET_V2_FAKE_ACCOUNTS.find(
    (account) => account.id === demo.feeWithdrawalAccountId,
  )

  return (
    <div className="mt-5 space-y-5 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
      <div>
        <p className="text-[12px] font-medium text-slate-500">
          {ACCOUNT_SELECTION_COPY.depositQuestion}
        </p>
        <div className="mt-3 space-y-2.5">
          {PACKET_V2_FAKE_ACCOUNTS.map((account) => (
            <AccountChoice
              key={account.id}
              accountId={account.id}
              selected={demo.depositAccountId === account.id}
              onSelect={demo.setDepositAccountId}
            />
          ))}
        </div>
      </div>

      <div>
        <p className="text-[13px] text-slate-500">
          {ACCOUNT_SELECTION_COPY.sameQuestion}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <SameAccountChoice
            active={demo.useSameAccountForFees}
            onClick={() => demo.setUseSameAccountForFees(true)}
          >
            Yes, use this account
          </SameAccountChoice>
          <SameAccountChoice
            active={!demo.useSameAccountForFees}
            onClick={() => demo.setUseSameAccountForFees(false)}
          >
            No, choose another
          </SameAccountChoice>
        </div>
      </div>

      {!demo.useSameAccountForFees && (
        <div>
          <p className="text-[12px] font-medium text-slate-500">
            {ACCOUNT_SELECTION_COPY.feesQuestion}
          </p>
          <div className="mt-3 space-y-2.5">
            {PACKET_V2_FAKE_ACCOUNTS.map((account) => (
              <AccountChoice
                key={account.id}
                accountId={account.id}
                selected={demo.feeWithdrawalAccountId === account.id}
                onSelect={demo.setFeeWithdrawalAccountId}
              />
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg border border-teal-100 bg-white px-3.5 py-3">
        <p className="text-[12px] font-medium text-teal-800">
          {demo.useSameAccountForFees
            ? ACCOUNT_SELECTION_COPY.sameSummary
            : ACCOUNT_SELECTION_COPY.separateSummary}
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
          Deposits: {depositAccount ? formatPacketV2Account(depositAccount) : "Select an account"}
          <br />
          Fees/withdrawals:{" "}
          {demo.useSameAccountForFees
            ? depositAccount
              ? formatPacketV2Account(depositAccount)
              : "Select an account"
            : feeAccount
              ? formatPacketV2Account(feeAccount)
              : "Select an account"}
        </p>
      </div>
    </div>
  )
}
