export function getApplicationOwnerDisplay({
  name,
  email
}: {
  name: string | null | undefined;
  email: string | null | undefined;
}) {
  return name?.trim() || email?.trim() || "Owner unavailable";
}
