import { redirect } from "next/navigation";
import { applicationEntryQuery } from "@/modules/applications/new-application-entry";

export default async function NewApplicationCompatibilityPage({ searchParams }: {
  searchParams: Promise<{ name?: string | string[]; signature?: string | string[] }>;
}) {
  const initial = applicationEntryQuery(await searchParams);
  const query = new URLSearchParams();
  if (initial.name) query.set("name", initial.name);
  if (initial.signature) query.set("signature", "required");
  redirect(`/applications/new${query.size ? `?${query}` : ""}`);
}
