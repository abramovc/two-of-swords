/** Display-only vocabulary for the active Business evidence sources. */
export function evidenceLabel(value: string): string {
  return value.replaceAll("Middesk Business Enrichment", "Business Enrichment")
    .replaceAll("Middesk Autocomplete", "Business search")
    .replaceAll("Middesk", "Business Enrichment");
}
