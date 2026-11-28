"use client";

import { useEffect, useMemo } from "react";

import {
  captureWorkflowEvent,
  getPublicFormRouteTemplate,
} from "@/modules/workflow/client-analytics";

type PublicFormWorkflowAnalyticsMarkerProps = {
  event: "submit_succeeded";
  slug: string;
  packetPackage: string;
  pricingMode?: string | null;
};

export function PublicFormWorkflowAnalyticsMarker({
  event,
  slug,
  packetPackage,
  pricingMode,
}: PublicFormWorkflowAnalyticsMarkerProps) {
  const formType: "individual" | "reusable" = slug.startsWith("packet/")
    ? "individual"
    : "reusable";
  const properties = useMemo(
    () => ({
      workflow_area: "public_form" as const,
      route: getPublicFormRouteTemplate(slug),
      package_key: packetPackage,
      form_type: formType,
      packet_type: formType,
      pricing_mode: pricingMode ?? undefined,
      response_status: "success",
    }),
    [formType, packetPackage, pricingMode, slug],
  );

  useEffect(() => {
    if (event === "submit_succeeded") {
      captureWorkflowEvent("workflow_public_submit_succeeded", properties);
    }
  }, [event, properties]);

  return null;
}
