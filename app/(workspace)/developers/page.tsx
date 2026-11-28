import { redirect } from "next/navigation";
import { environmentQuery, parseEnvironment } from "@/components/dashboard/developer-settings/environment";

export default async function Page({searchParams}: {searchParams: Promise<{env?: string | string[]}>}) {
  const {env} = await searchParams;
  redirect(`/developers/credentials${environmentQuery(parseEnvironment(env))}`);
}
