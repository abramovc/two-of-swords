import { notFound } from "next/navigation";
import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { SandboxEntry } from "@/components/partner-access/sandbox-entry";

export default function PartnerWorkspaceEntry() {
  if (!isSandboxWorkspace()) notFound();
  return <SandboxEntry />;
}
