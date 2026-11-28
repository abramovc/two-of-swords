/** Two of Swords's bounded crosswalk, v2 (2022 NAICS). These exact leaf industries
 * describe the same activity as the catalog MCC; no prefix or fuzzy fallback.
 * Definitions reviewed 2026-10-03:
 * https://www.census.gov/naics/reference_files_tools/2022_NAICS_Manual.pdf
 * https://usa.visa.com/dam/VCOM/download/merchants/visa-merchant-data-standards-manual.pdf
 * Target codes: data/reference/mcc-codes.csv. Additions require definition review
 * and ambiguity tests; this is not a universal or network-issued crosswalk. */
export const NAICS_MCC_VERSION = 2;
export const NAICS_MCC: Readonly<Record<string, string>> = {
  "541940": "0742", // Veterinary services
  "621210": "8021", // Dentists
  "621310": "8041", // Chiropractors
  "624410": "8351", // Child day care
  "812111": "7230", // Barber shops (barber and beauty shops MCC)
  "812112": "7230", // Beauty salons
  "811111": "7538", // General automotive repair
  "541110": "8111", // Offices of lawyers: legal services and attorneys
  "541310": "8911", // Architectural services
  "541330": "8911", // Engineering services (same MCC as architecture)
  "561720": "7349", // Janitorial services: building/interior/window cleaning
};
// Exact structured activity descriptions only, not keyword matching on names,
// websites or prose. Broad category titles, negations and mixed activities stay
// unresolved. Census 561439 includes both copying and other office support;
// Visa 7338 is specifically document reproduction. Census 561790 includes
// miscellaneous building services; these named cleaning activities fit 7349.
const qualifiedActivities: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "561439": { "document copying services": "7338", "photocopying services": "7338", "copy shops": "7338" },
  "561790": { "swimming pool cleaning and maintenance services": "7349", "chimney cleaning services": "7349", "ventilation duct cleaning services": "7349" },
};
export function mccFromNaics(codes: string[], descriptions: string[] = []): string | null {
  if (!codes.length) return null;
  const activities = descriptions.map(d => d.trim().toLowerCase().replace(/\s+/g, " "));
  const mapped = new Set(codes.map(code => {
    if (Object.hasOwn(NAICS_MCC, code)) return NAICS_MCC[code];
    const rules = qualifiedActivities[code];
    if (!rules || !activities.length || activities.some(a => !Object.hasOwn(rules, a))) return null;
    const choices = new Set(activities.map(a => rules[a]));
    return choices.size === 1 ? [...choices][0] : null;
  }));
  // 522320 alone (including its broad industry description) remains ambiguous:
  // processing, reserve, clearinghouse and funds-transfer activities do not
  // establish one MCC. No unconditional 7399/6012/6051 fallback.
  if (mapped.has(null)) return null;
  return mapped.size === 1 ? [...mapped][0] : null;
}
