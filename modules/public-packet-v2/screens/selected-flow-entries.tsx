import type { ComponentType } from "react"

import {
  BankSummaryScreen,
  BusinessScreen,
  ChecklistScreen,
  ConfirmFoundScreen,
  ConfirmSharedScreen,
  DocumentsScreen,
  FinalReviewScreen,
  OwnerScreen,
  PricingScreen,
  ProcessingScreen,
  SignScreen,
  StartScreen,
  SubmittedScreen,
} from "./mobile-screens"
import {
  DesktopBankSummary,
  DesktopBusiness,
  DesktopConfirmFound,
  DesktopConfirmShared,
  DesktopDocuments,
  DesktopFinalReview,
  DesktopOverview,
  DesktopOwner,
  DesktopPricing,
  DesktopProcessing,
  DesktopSign,
  DesktopStart,
  DesktopSubmitted,
} from "./desktop-screens"

export type PacketV2SelectedFlowEntry = {
  n: number
  title: string
  phase: string
  Desktop: ComponentType
  Mobile: ComponentType
}

export const PACKET_V2_SELECTED_FLOW_ENTRIES: PacketV2SelectedFlowEntry[] = [
  { n: 1, title: "Start / connect bank", phase: "Connect", Desktop: DesktopStart, Mobile: StartScreen },
  { n: 2, title: "Bank connected summary", phase: "Connect", Desktop: DesktopBankSummary, Mobile: BankSummaryScreen },
  { n: 3, title: "Confirm what Plaid found", phase: "Confirm · 1 of 2", Desktop: DesktopConfirmFound, Mobile: ConfirmFoundScreen },
  { n: 4, title: "Confirm shared / separate values", phase: "Confirm · 2 of 2", Desktop: DesktopConfirmShared, Mobile: ConfirmSharedScreen },
  { n: 5, title: "Your application overview", phase: "Complete · hub", Desktop: DesktopOverview, Mobile: ChecklistScreen },
  { n: 6, title: "Business information", phase: "Complete · 1 of 3", Desktop: DesktopBusiness, Mobile: BusinessScreen },
  { n: 7, title: "Owner information", phase: "Complete · 2 of 3", Desktop: DesktopOwner, Mobile: OwnerScreen },
  { n: 8, title: "Processing information", phase: "Complete · 3 of 3", Desktop: DesktopProcessing, Mobile: ProcessingScreen },
  { n: 9, title: "Supporting documents", phase: "Complete · docs", Desktop: DesktopDocuments, Mobile: DocumentsScreen },
  { n: 10, title: "Review pricing and agreements", phase: "Submit", Desktop: DesktopPricing, Mobile: PricingScreen },
  { n: 11, title: "Adopt and sign", phase: "Submit", Desktop: DesktopSign, Mobile: SignScreen },
  { n: 12, title: "Final submit review", phase: "Submit", Desktop: DesktopFinalReview, Mobile: FinalReviewScreen },
  { n: 13, title: "Application submitted", phase: "Submit · done", Desktop: DesktopSubmitted, Mobile: SubmittedScreen },
]
