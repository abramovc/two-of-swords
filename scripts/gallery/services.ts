// Local display substitutes only; never a network or database adapter.
export async function service(name: string, _args: unknown[]) {
  if (name === "getNoteContextAction") {
    const record = _args[0] as { kind?: string; id?: string } | undefined;
    return record?.id === "demo-juniper" &&
      ["application", "merchant"].includes(record.kind ?? "")
      ? { people: [], noteIds: ["demo-note"] }
      : null;
  }
  if (name === "unreadNotificationAction") return false;
  if (name === "listNotificationsAction") return [];
  if (/eligible.*mention|mention.*eligible/i.test(name)) return [];
  throw new Error(
    `Action ${name} is unavailable in the read-only screenshot demo`,
  );
}
