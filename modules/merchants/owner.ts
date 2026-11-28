/** Display identity only. Never use this result to authorize a record operation. */
export type MerchantOwner = {
  ownerName: string;
  ownerInitials: string;
  ownerFilterId: string | null;
  ownerSearchText: string;
};

export function resolveMerchantOwner(input: {
  displayOwnerKind?: string | null;
  displayOwnerUserId?: string | null;
  displayUser?: { name: string | null; email: string } | null;
  primaryPartnerId: string | null;
  partner: { id: string; name: string; businessName: string | null } | null;
  ownerUserId: string | null;
  user: { name: string | null; email: string } | null;
}): MerchantOwner {
  if (input.displayOwnerKind && input.displayOwnerKind !== "partner") {
    const person = input.displayOwnerKind === "user" ? input.displayUser : null;
    const ownerName = input.displayOwnerKind === "company" ? "Two of Swords"
      : input.displayOwnerKind === "unassigned" ? "Unassigned"
      : person?.name?.trim() || person?.email.trim() || "Owner unavailable";
    const words = ownerName.split(/\s+/).filter(Boolean);
    return { ownerName, ownerInitials: (words.length > 1 ? words[0][0]+words[words.length-1][0] : ownerName.slice(0,2)).toUpperCase(),
      ownerFilterId: input.displayOwnerKind === "user" ? input.displayOwnerUserId ?? null : `owner:${input.displayOwnerKind}`,
      ownerSearchText: ownerName };
  }
  const partner = input.partner?.id === input.primaryPartnerId ? input.partner : null;
  const ownerName = input.displayOwnerKind === "partner" && !input.primaryPartnerId ? "Owner unavailable" : input.primaryPartnerId
    ? partner?.businessName?.trim() || partner?.name.trim() || "Owner unavailable"
    : input.user
      ? input.user.name?.trim() || input.user.email.trim() || "Unassigned"
      : "Owner unavailable";
  const words = ownerName.split(/\s+/).filter(Boolean);
  return {
    ownerName,
    ownerInitials: (words.length > 1 ? words[0][0] + words[words.length - 1][0] : ownerName.slice(0, 2)).toUpperCase(),
    // Prefix Partner identities; preserve existing user filter values/URLs.
    ownerFilterId: input.primaryPartnerId ? `partner:${input.primaryPartnerId}` : input.ownerUserId,
    ownerSearchText: input.primaryPartnerId && partner
      ? [ownerName, partner.name].join(" ") : ownerName,
  };
}
