import { redirect } from "next/navigation";
export default function NewResidualsPage() {
  redirect("/residuals?start=1");
}
