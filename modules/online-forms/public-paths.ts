const PACKET_COMPLETION_CONTEXT_PREFIX = "packet/";
const DOCUMENT_PUBLIC_UPLOAD_PATH_PREFIX = "/forms/documents";

export function getPacketCompletionContextKey(token: string) {
  return `${PACKET_COMPLETION_CONTEXT_PREFIX}${token}`;
}

export function getPacketCompletionTokenFromContextKey(contextKey: string) {
  if (!contextKey.startsWith(PACKET_COMPLETION_CONTEXT_PREFIX)) {
    return null;
  }

  const token = contextKey.slice(PACKET_COMPLETION_CONTEXT_PREFIX.length);

  return token && !token.includes("/") ? token : null;
}

export function isPacketCompletionContextKey(contextKey: string) {
  return getPacketCompletionTokenFromContextKey(contextKey) !== null;
}

export function getPublicCompletionPath(contextKey: string) {
  const packetToken = getPacketCompletionTokenFromContextKey(contextKey);

  if (packetToken) {
    return `/forms/packet/${encodeURIComponent(packetToken)}`;
  }

  return `/forms/${encodeURIComponent(contextKey)}`;
}

export function getFiservCompletedCopyDownloadPath(routeToken: string) {
  return `/forms/packet/${encodeURIComponent(routeToken)}/review/completed-copy/download`;
}

export function getDocumentPublicUploadPath(token: string) {
  return `${DOCUMENT_PUBLIC_UPLOAD_PATH_PREFIX}/${encodeURIComponent(token)}`;
}
