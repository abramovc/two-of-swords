import { getPublicCompletionPath } from "@/modules/online-forms/public-paths";

type UtmParamInput =
  | Record<string, unknown>
  | Array<{ key: string; value: string }>;

function getUtmEntries(utmParams: UtmParamInput | null | undefined) {
  const entries = Array.isArray(utmParams)
    ? utmParams.map((row) => [row.key, row.value] as const)
    : Object.entries(utmParams ?? {});

  return entries.filter((entry): entry is readonly [string, string] => {
    const [key, value] = entry;

    return (
      key.trim().length > 0 &&
      typeof value === "string" &&
      value.trim().length > 0
    );
  });
}

export function getOnlineFormPublicPath(slug: string) {
  return getPublicCompletionPath(slug);
}

export function getOnlineFormPublicPathWithUtm({
  slug,
  utmParams
}: {
  slug: string;
  utmParams?: UtmParamInput | null;
}) {
  const publicPath = getOnlineFormPublicPath(slug);
  const queryString = getUtmEntries(utmParams)
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key.trim())}=${encodeURIComponent(value.trim())}`
    )
    .join("&");

  return `${publicPath}${queryString ? `?${queryString}` : ""}`;
}

export function getAbsoluteOnlineFormPublicUrl({
  origin,
  slug,
  utmParams
}: {
  origin: string | null | undefined;
  slug: string;
  utmParams?: UtmParamInput | null;
}) {
  const publicPath = getOnlineFormPublicPathWithUtm({ slug, utmParams });

  return origin ? `${origin}${publicPath}` : publicPath;
}
