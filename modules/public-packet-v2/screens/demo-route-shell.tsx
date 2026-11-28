"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { PacketV2DemoProvider } from "../components/packet-v2-demo-context"
import {
  createInitialCompletionState,
  type DbaState,
  type PacketV2CompletionState,
  type RelationshipDecision,
  type TaxIdState,
} from "../fixtures/demo-completion"
import type { PacketV2DemoFixture } from "../fixtures/demo-slugs"
import type { PacketV2DemoConnectionState } from "../fixtures/demo-slugs"
import { PACKET_V2_FAKE_ACCOUNTS, type DocState } from "../fixtures/selected-flow"
import { PACKET_V2_SELECTED_FLOW_ENTRIES } from "./selected-flow-entries"

type PacketV2DemoRouteShellProps = {
  fixture: PacketV2DemoFixture
}

function clampStep(step: number) {
  return Math.min(Math.max(step, 0), PACKET_V2_SELECTED_FLOW_ENTRIES.length - 1)
}

export function PacketV2DemoRouteShell({ fixture }: PacketV2DemoRouteShellProps) {
  const [currentStep, setCurrentStep] = useState(() => clampStep(fixture.initialStep))
  const [connectionState, setConnectionState] =
    useState<PacketV2DemoConnectionState>("idle")
  const [manualReviewAccepted, setManualReviewAccepted] = useState(false)
  const [depositAccountId, setDepositAccountId] = useState(
    PACKET_V2_FAKE_ACCOUNTS[0]?.id ?? "",
  )
  const [useSameAccountForFees, setUseSameAccountForFees] = useState(true)
  const [feeWithdrawalAccountId, setFeeWithdrawalAccountId] = useState(
    PACKET_V2_FAKE_ACCOUNTS[1]?.id ?? PACKET_V2_FAKE_ACCOUNTS[0]?.id ?? "",
  )
  const [completion, setCompletion] = useState<PacketV2CompletionState>(() =>
    createInitialCompletionState(),
  )
  const timersRef = useRef<number[]>([])
  const entry = PACKET_V2_SELECTED_FLOW_ENTRIES[currentStep]
  const { Desktop, Mobile } = entry

  const clearConnectionTimers = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer))
    timersRef.current = []
  }, [])

  const startFakeConnection = useCallback(() => {
    clearConnectionTimers()
    setManualReviewAccepted(false)
    setCurrentStep(0)
    setConnectionState("opening")

    const sequence: PacketV2DemoConnectionState[] = [
      "returning",
      "setup",
      fixture.connectionOutcome,
    ]

    sequence.forEach((state, index) => {
      const timer = window.setTimeout(() => {
        setConnectionState(state)

        if (state === "success") {
          setCurrentStep(1)
          window.scrollTo({ top: 0, behavior: "smooth" })
        }
      }, 650 * (index + 1))

      timersRef.current.push(timer)
    })
  }, [clearConnectionTimers, fixture.connectionOutcome])

  const retryFakeConnection = useCallback(() => {
    startFakeConnection()
  }, [startFakeConnection])

  const continueManualReview = useCallback(() => {
    setManualReviewAccepted(true)
    setCurrentStep(4)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, [])

  const goToStep = useCallback((nextStep: number) => {
    setCurrentStep(clampStep(nextStep))
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, [])

  const goNextStep = useCallback(() => {
    if (currentStep === 10) {
      setCompletion((prev) => ({
        ...prev,
        signature: {
          ...prev.signature,
          adopted: prev.signature.consent && prev.signature.typedName.trim() !== "",
        },
      }))
    }

    if (currentStep === 11) {
      setCompletion((prev) => ({ ...prev, submitted: true }))
    }

    goToStep(currentStep + 1)
  }, [currentStep, goToStep])

  const goPreviousStep = useCallback(() => {
    goToStep(currentStep - 1)
  }, [currentStep, goToStep])

  useEffect(() => clearConnectionTimers, [clearConnectionTimers])

  useEffect(() => {
    clearConnectionTimers()
    setCurrentStep(clampStep(fixture.initialStep))
    setConnectionState("idle")
    setManualReviewAccepted(false)
    setCompletion(createInitialCompletionState())
    setDepositAccountId(PACKET_V2_FAKE_ACCOUNTS[0]?.id ?? "")
    setUseSameAccountForFees(true)
    setFeeWithdrawalAccountId(
      PACKET_V2_FAKE_ACCOUNTS[1]?.id ?? PACKET_V2_FAKE_ACCOUNTS[0]?.id ?? "",
    )
  }, [clearConnectionTimers, fixture.initialStep, fixture.slug])

  const setRelationshipDecision = useCallback(
    (relationshipId: string, decision: RelationshipDecision) => {
      setCompletion((prev) => ({
        ...prev,
        relationships: {
          ...prev.relationships,
          [relationshipId]: decision,
        },
      }))
    },
    [],
  )

  const updateBusinessField = useCallback((fieldLabel: string, value: string) => {
    setCompletion((prev) => ({
      ...prev,
      businessFields: { ...prev.businessFields, [fieldLabel]: value },
    }))
  }, [])

  const updateOwnerField = useCallback((fieldKey: string, value: string) => {
    setCompletion((prev) => ({
      ...prev,
      ownerFields: { ...prev.ownerFields, [fieldKey]: value },
    }))
  }, [])

  const updateProcessingField = useCallback((fieldLabel: string, value: string) => {
    setCompletion((prev) => ({
      ...prev,
      processingFields: { ...prev.processingFields, [fieldLabel]: value },
    }))
  }, [])

  const updateSalesMethod = useCallback((methodId: string, value: number) => {
    setCompletion((prev) => ({
      ...prev,
      salesMethods: { ...prev.salesMethods, [methodId]: value },
    }))
  }, [])

  const setDba = useCallback((dba: DbaState) => {
    setCompletion((prev) => ({ ...prev, dba }))
  }, [])

  const setTaxId = useCallback((taxId: TaxIdState) => {
    setCompletion((prev) => ({ ...prev, taxId }))
  }, [])

  const setDocumentState = useCallback((documentId: string, state: DocState) => {
    setCompletion((prev) => ({
      ...prev,
      documents: { ...prev.documents, [documentId]: state },
    }))
  }, [])

  const toggleAgreement = useCallback((agreementId: string) => {
    setCompletion((prev) => ({
      ...prev,
      agreements: {
        ...prev.agreements,
        [agreementId]: !prev.agreements[agreementId],
      },
    }))
  }, [])

  const updateSignature = useCallback(
    (signature: Partial<PacketV2CompletionState["signature"]>) => {
      setCompletion((prev) => ({
        ...prev,
        signature: { ...prev.signature, ...signature },
      }))
    },
    [],
  )

  const adoptSignature = useCallback(() => {
    setCompletion((prev) => ({
      ...prev,
      signature: {
        ...prev.signature,
        adopted: prev.signature.consent && prev.signature.typedName.trim() !== "",
      },
    }))
  }, [])

  const markSubmitted = useCallback(() => {
    setCompletion((prev) => ({ ...prev, submitted: true }))
  }, [])

  const demoContext = useMemo(
    () => ({
      fixture,
      currentStep,
      connectionState,
      completion,
      goNextStep,
      goPreviousStep,
      startFakeConnection,
      retryFakeConnection,
      continueManualReview,
      manualReviewAccepted,
      depositAccountId,
      setDepositAccountId,
      useSameAccountForFees,
      setUseSameAccountForFees,
      feeWithdrawalAccountId,
      setFeeWithdrawalAccountId,
      setRelationshipDecision,
      updateBusinessField,
      updateOwnerField,
      updateProcessingField,
      updateSalesMethod,
      setDba,
      setTaxId,
      setDocumentState,
      toggleAgreement,
      updateSignature,
      adoptSignature,
      markSubmitted,
    }),
    [
      fixture,
      currentStep,
      connectionState,
      completion,
      goNextStep,
      goPreviousStep,
      manualReviewAccepted,
      startFakeConnection,
      retryFakeConnection,
      continueManualReview,
      depositAccountId,
      useSameAccountForFees,
      feeWithdrawalAccountId,
      setRelationshipDecision,
      updateBusinessField,
      updateOwnerField,
      updateProcessingField,
      updateSalesMethod,
      setDba,
      setTaxId,
      setDocumentState,
      toggleAgreement,
      updateSignature,
      adoptSignature,
      markSubmitted,
    ],
  )

  return (
    <PacketV2DemoProvider value={demoContext}>
      <main className="min-h-screen bg-slate-50 text-slate-900">
        <div className="hidden min-h-screen items-start justify-center px-5 py-8 lg:flex">
          <div className="w-full max-w-5xl">
            <Desktop />
          </div>
        </div>

        <div className="lg:hidden">
          <Mobile />
        </div>
      </main>
    </PacketV2DemoProvider>
  )
}
