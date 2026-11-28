export type SearchParamValue = string | string[] | undefined;
export type SearchParamRecord = Record<string, SearchParamValue>;

function getFirstValue(value: SearchParamValue) {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }

  return value ?? null;
}

function cleanValue(value: string) {
  const trimmedValue = value.trim();

  return trimmedValue || null;
}

export function extractUtmParams(searchParams: SearchParamRecord) {
  return Object.entries(searchParams).reduce<Record<string, string>>(
    (params, [key, value]) => {
      if (!key.toLowerCase().startsWith("utm_")) {
        return params;
      }

      const firstValue = getFirstValue(value);

      if (!firstValue) {
        return params;
      }

      const cleanParamValue = cleanValue(firstValue);

      if (!cleanParamValue) {
        return params;
      }

      params[key] = cleanParamValue;

      return params;
    },
    {}
  );
}

export function getExplicitEmbedOrigin(searchParams: SearchParamRecord) {
  const embedOrigin = getFirstValue(searchParams.embed_origin);

  if (!embedOrigin) {
    return null;
  }

  return cleanValue(embedOrigin);
}

export function mergeUtmParams(
  defaultUtmParams: Record<string, unknown> | null,
  urlUtmParams: Record<string, string>
) {
  const cleanDefaultParams = Object.entries(defaultUtmParams ?? {}).reduce<
    Record<string, string>
  >((params, [key, value]) => {
    if (typeof value !== "string") {
      return params;
    }

    const cleanParamValue = cleanValue(value);

    if (!cleanParamValue) {
      return params;
    }

    params[key] = cleanParamValue;

    return params;
  }, {});

  return {
    ...cleanDefaultParams,
    ...urlUtmParams
  };
}

export function serializeSearchParams(searchParams: SearchParamRecord) {
  const serializedParams = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams)) {
    if (key === "session") {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        serializedParams.append(key, item);
      }

      continue;
    }

    if (value !== undefined) {
      serializedParams.set(key, value);
    }
  }

  return serializedParams.toString();
}
