"use client"

import { createContext, useContext } from "react"

import type {
  PacketV2DemoConnectionState,
  PacketV2DemoFixture,
} from "../fixtures/demo-slugs"
import type {
  DbaState,
  PacketV2CompletionState,
  RelationshipDecision,
  TaxIdState,
} from "../fixtures/demo-completion"
import type { DocState } from "../fixtures/selected-flow"

export type PacketV2DemoContextValue = {
  fixture: PacketV2DemoFixture
  currentStep: number
  connectionState: PacketV2DemoConnectionState
  completion: PacketV2CompletionState
  goNextStep: () => void
  goPreviousStep: () => void
  startFakeConnection: () => void
  retryFakeConnection: () => void
  continueManualReview: () => void
  manualReviewAccepted: boolean
  depositAccountId: string
  setDepositAccountId: (accountId: string) => void
  useSameAccountForFees: boolean
  setUseSameAccountForFees: (value: boolean) => void
  feeWithdrawalAccountId: string
  setFeeWithdrawalAccountId: (accountId: string) => void
  setRelationshipDecision: (relationshipId: string, decision: RelationshipDecision) => void
  updateBusinessField: (fieldLabel: string, value: string) => void
  updateOwnerField: (fieldKey: string, value: string) => void
  updateProcessingField: (fieldLabel: string, value: string) => void
  updateSalesMethod: (methodId: string, value: number) => void
  setDba: (dba: DbaState) => void
  setTaxId: (taxId: TaxIdState) => void
  setDocumentState: (documentId: string, state: DocState) => void
  toggleAgreement: (agreementId: string) => void
  updateSignature: (
    signature: Partial<PacketV2CompletionState["signature"]>,
  ) => void
  adoptSignature: () => void
  markSubmitted: () => void
}

const PacketV2DemoContext = createContext<PacketV2DemoContextValue | null>(null)

export function PacketV2DemoProvider({
  value,
  children,
}: {
  value: PacketV2DemoContextValue
  children: React.ReactNode
}) {
  return (
    <PacketV2DemoContext.Provider value={value}>
      {children}
    </PacketV2DemoContext.Provider>
  )
}

export function usePacketV2Demo() {
  return useContext(PacketV2DemoContext)
}
