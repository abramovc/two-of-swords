/** Match the pinned domain normalization, but never turn an unsafe URL into a
 * usable authority. No fetching/crawling occurs here or in the browser. */
export function normalizeWebsite(raw: string): { value: string; url: string } | null {
  const entered = raw.trim();
  if (!entered || entered.length > 2000 || /[\s\\\u0000-\u001f]/.test(entered)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(entered) ? entered : `https://${entered}`);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}$/.test(host) || /\.(?:localhost|local|internal)$/.test(host)) return null;
    return { value: host, url: `https://${host}` };
  } catch { return null; }
}
