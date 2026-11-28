export function isCanonicalOnlineEntry(form: {
  packetPackage: string;
  processorTarget?: string | null;
  pricingData: Record<string, unknown>;
}) {
  return (
    form.packetPackage === "fiserv" &&
    form.processorTarget === "fiserv" &&
    form.pricingData.pricingContract === "fiserv_v3"
  );
}
