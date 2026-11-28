/** Optional operator-owned legal documents; never invent local policy routes. */
export function getLegalDocumentUrls(env: Readonly<Record<string, string | undefined>> = process.env) {
  function httpsUrl(value: string | undefined) {
    if (!value?.trim()) return null;
    try {
      const url = new URL(value.trim());
      return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
    } catch { return null; }
  }
  return { privacy: httpsUrl(env.LEGAL_PRIVACY_POLICY_URL), terms: httpsUrl(env.LEGAL_TERMS_OF_SERVICE_URL) };
}
