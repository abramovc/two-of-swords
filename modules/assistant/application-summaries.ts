import "server-only";

import { getRuntimePackageDisplayName } from "@/modules/package-policy";

export function getAssistantPackageLabel(packetPackage: string | null | undefined) {
  return getRuntimePackageDisplayName(packetPackage, "Unknown package");
}
