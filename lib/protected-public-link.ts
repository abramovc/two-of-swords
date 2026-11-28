const protectedPublicLinkPattern =
  /^\/forms\/(packet|continue|documents)\/[^/?#]+(?:[/?#]|$)/;

export function canonicalizeProtectedPublicLink(value: string) {
  let pathname = value;

  if (/^https?:\/\//i.test(value)) {
    try {
      pathname = new URL(value).pathname;
    } catch {
      return value;
    }
  }

  const match = protectedPublicLinkPattern.exec(pathname);

  return match ? `/forms/${match[1]}/:token` : value;
}
