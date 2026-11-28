type SearchParamValue = string | string[] | undefined;

type AuthSearchParams = Record<string, SearchParamValue>;

type ReturnTargetLocation = Pick<URL, "pathname" | "search">;

const PROTECTED_RETURN_PATH_PREFIXES = [
  "/notifications",
  "/partner-access",
  "/",
  "/dashboard",
  "/activity",
  "/software-intelligence",
  "/applications",
  "/opportunities",
  "/documents",
  "/online-forms",
  "/merchants",
  "/residuals",
  "/products"
];

function getSingleSearchParam(value: SearchParamValue) {
  return Array.isArray(value) ? undefined : value;
}

function isProtectedReturnPath(pathname: string) {
  return PROTECTED_RETURN_PATH_PREFIXES.some((prefix) => {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
}

export function getClerkSignInPathWithReturnTarget(
  location: ReturnTargetLocation
) {
  const searchParams = new URLSearchParams({
    redirect_url: `${location.pathname}${location.search}`
  });

  return `/sign-in?${searchParams.toString()}`;
}

export function getSafeClerkRedirectUrl(searchParams: AuthSearchParams) {
  const redirectUrl = getSingleSearchParam(searchParams.redirect_url);

  if (
    !redirectUrl ||
    !redirectUrl.startsWith("/") ||
    redirectUrl.startsWith("//") ||
    redirectUrl.includes("\\") ||
    /[\u0000-\u0020\u007f]/.test(redirectUrl)
  ) {
    return null;
  }

  const parsedUrl = new URL(redirectUrl, "https://payline.local");

  // URL normalization can turn a local-looking dot path into a network path.
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    return null;
  }
  if (
    decodedPath.startsWith("//") ||
    decodedPath.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(decodedPath) ||
    !isProtectedReturnPath(parsedUrl.pathname)
  ) {
    return null;
  }

  return `${parsedUrl.pathname}${parsedUrl.search}`;
}
