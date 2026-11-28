/** Optional operator-owned documentation destination; never use an installation fallback. */
export function getDeveloperDocsUrl(value: string | undefined = process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}
