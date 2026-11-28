import { notFound } from "next/navigation";

import { SoftwareIntelligence } from "@/components/software-intelligence/software-intelligence";
import {
  getSoftwareIntelligenceReadModel,
  SoftwareIntelligenceAuthorizationError,
} from "@/modules/software-intelligence/read-model.server";

export const dynamic = "force-dynamic";

export default async function SoftwareIntelligencePage() {
  try {
    const readModel = await getSoftwareIntelligenceReadModel();
    return <SoftwareIntelligence readModel={readModel} />;
  } catch (error) {
    if (error instanceof SoftwareIntelligenceAuthorizationError) {
      notFound();
    }
    throw error;
  }
}
