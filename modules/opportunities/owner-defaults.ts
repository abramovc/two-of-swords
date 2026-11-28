import type { EnrichmentEvidence, EnrichmentObservation as Observation } from "./enrichment-view";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const key = (value: unknown) => text(value).toUpperCase().replace(/[.,]/g, "").replace(/\s+/g, " ");
const titles = (o: Observation) => [...(Array.isArray(o.attributes.titles) ? o.attributes.titles : []), text(o.attributes.title)].filter(Boolean);
const entityName = (name: string) => /\b(LLC|INC|CORP|COMPANY|TRUST|LTD|LP|LLP)\b/i.test(key(name));
const nameText = (name: string) => /^[\p{L}\p{M} .'’\-]+$/u.test(name);
const withoutSuffix = (name: string) => name.replace(/ (JR\.?|SR\.?|II|III|IV|V)$/i, "");
const registrationMatch = (o: Observation, r: Observation) => !!r.providerId &&
  (o.attributes.registration_id === r.providerId || o.sources.some(s => s.type === "registration" && s.id === r.providerId));
/** Editable name defaults, never identity verification. Preserve middle names
 * with given names and ordinary suffixes with the surname; explicit parts win.
 * A mononym or unsupported full-name syntax supplies no invented component. */
const surnameParticles = new Set(["DA", "DAS", "DE", "DEL", "DELLA", "DER", "DI", "DOS", "DU", "LA", "LE", "VAN", "VON"]);
const isSuffix = (word: string) => /^(JR\.?|SR\.?|II|III|IV|V)$/i.test(word);
function nameParts(o: Observation, surnameFirst = false) {
  const a = o.attributes, name = text(a.name);
  let first = "", last = "";
  const comma = name.match(/^([^,]+),\s*([^,]+)$/);
  if (comma && nameText(comma[1]) && nameText(comma[2])) [first, last] = [comma[2].trim(), comma[1].trim()];
  else if (nameText(name)) {
    const words = name.split(/\s+/);
    const suffix = isSuffix(words.at(-1) ?? "") ? words.pop() : undefined;
    if (words.length > 1) {
      if (surnameFirst) {
        let end = 1;
        while (end < words.length - 1 && surnameParticles.has(key(words[end - 1]))) end++;
        // In an established surname-first ordering, an ordinary surname suffix
        // may accompany that surname. Do not move it into First Name.
        if (end < words.length - 1 && isSuffix(words[end])) end++;
        [last, first] = [words.slice(0, end).join(" "), words.slice(end).join(" ")];
      } else if (!/^\p{L}\.?$/u.test(words.at(-1)!)) {
        // A trailing initial is not a surname. Without a supported filing
        // convention or explicit components, leave names unresolved, not Title.
        let start = words.length - 1;
        while (start > 1 && surnameParticles.has(key(words[start - 1]))) start--;
        [first, last] = [words.slice(0, start).join(" "), words.slice(start).join(" ")];
      }
      if (last && suffix) last += ` ${suffix}`;
    }
  }
  const explicitFirst = text(a.first_name), explicitLast = text(a.last_name);
  if (explicitLast && first && last) {
    const full = `${first} ${last}`;
    const reported = key(full).endsWith(` ${key(explicitLast)}`) ? full : withoutSuffix(full);
    if (key(reported).endsWith(` ${key(explicitLast)}`)) first = reported.split(/\s+/).slice(0, -explicitLast.split(/\s+/).length).join(" ");
  }
  // Explicit components win; retain middle names/initials from a coherent full
  // name when first_name supplies only the given name.
  return { first: explicitFirst && !(first && key(first).startsWith(`${key(explicitFirst)} `)) ? explicitFirst : first || explicitFirst,
    last: explicitLast || last };
}
function nameIdentity(o: Observation, surnameFirst = false) {
  const name = text(o.attributes.name);
  if (name) {
    const parts = nameParts({ ...o, attributes: { name } }, surnameFirst);
    return parts.first && parts.last ? key(`${parts.first} ${parts.last}`) : key(name);
  }
  const first = text(o.attributes.first_name), last = text(o.attributes.last_name);
  return first && last ? key(`${first} ${last}`) : "";
}
/** Florida's published officer/agent convention is last, first, middle. Require
 * an exact matching filing name and the actual FL registry source; case alone
 * never establishes order. Comma-delimited names are supported independently.
 * https://efile.sunbiz.org/ubrintro.html */
function filingSurnameFirst(o: Observation, observations: Observation[]) {
  // Coherent explicit components outrank a filing's usual display convention.
  if (observations.some(p => {
    if (p.kind !== "person" || key(p.attributes.name) !== key(o.attributes.name)) return false;
    const first = key(p.attributes.first_name), last = key(p.attributes.last_name), full = key(p.attributes.name);
    return (first || last) && (!first || full.startsWith(`${first} `)) &&
      (!last || full.endsWith(` ${last}`) || withoutSuffix(full).endsWith(` ${last}`));
  })) return false;
  return observations.some(role => role.kind === "registered_role" && key(role.attributes.name) === key(o.attributes.name) &&
    key(role.attributes.state) === "FL" && observations.some(r => r.kind === "registration" && registrationMatch(role, r)) && (() => {
      try { return new URL(text(role.attributes.source)).hostname === "search.sunbiz.org"; } catch { return false; }
    })());
}
type Person = { observations: Observation[]; roles: Observation[] };

/** The first eligible reported Person is an editable default, not an ownership
 * ranking. Preserve provider order and keep every mapped field on that Person. */
export function selectedOwnerDefaults(evidence: EnrichmentEvidence) {
  const observations = evidence.observations.filter(o => o.attributes.submitted !== true);
  const parts = (o: Observation) => nameParts(o, filingSurnameFirst(o, observations));
  const identityOf = (o: Observation) => nameIdentity(o, filingSurnameFirst(o, observations));
  const people = observations.filter(o => o.kind === "person");
  const registrations = observations.filter(o => o.kind === "registration");
  const idNames = new Map<string, Set<string>>();
  for (const o of people) {
    if (!o.providerId) continue;
    const names = idNames.get(o.providerId) ?? new Set<string>();
    const identity = identityOf(o);
    if (identity) names.add(identity);
    idNames.set(o.providerId, names);
  }
  const groups = new Map<string, Observation[]>();
  for (const [index, o] of people.entries()) {
    if (o.providerId && (idNames.get(o.providerId)?.size ?? 0) > 1) continue;
    const identity = o.providerId ? `id:${o.providerId}` : identityOf(o) ||
      ([text(o.attributes.first_name), text(o.attributes.last_name)].some(Boolean)
        ? `partial:${key(o.attributes.first_name)}|${key(o.attributes.last_name)}` : titles(o).length ? `anonymous:${index}` : "");
    // Skip unusable entries; another reported person must not veto a usable one.
    if (!identity) continue;
    groups.set(identity, [...(groups.get(identity) ?? []), o]);
  }
  let selected: Person | undefined;
  candidate: for (const group of groups.values()) {
    // Contradictory supplied components cannot be combined into one person.
    for (const part of ["first_name", "last_name"] as const)
      if (new Set(group.map(o => key(o.attributes[part])).filter(Boolean)).size > 1) continue candidate;
    for (const o of group) {
      const full = parts({ ...o, attributes: { name: o.attributes.name } });
      if (!full.first || !full.last) continue;
      // Validate the reported identity, not a guessed given/surname boundary:
      // "Alex van Sample" coherently supplies first Alex, last van Sample.
      const reported = key(`${full.first} ${full.last}`);
      const first = key(o.attributes.first_name), last = key(o.attributes.last_name);
      if (first && !reported.startsWith(`${first} `)) continue candidate;
      if (last && !reported.endsWith(` ${last}`) && !withoutSuffix(reported).endsWith(` ${last}`)) continue candidate;
      if (first && last && first.length + last.length + 1 > reported.length) continue candidate;
    }
    if (group.some(o => entityName(text(o.attributes.name) || `${text(o.attributes.first_name)} ${text(o.attributes.last_name)}`))) continue;
    if (!group.some(o => parts(o).first || parts(o).last || titles(o).length)) continue;
    const identities = new Set(group.map(identityOf));
    const roles = observations.filter(o => o.kind === "registered_role" && key(o.attributes.role) !== "REGISTERED AGENT" && identities.has(identityOf(o)) &&
      registrations.some(r => registrationMatch(o, r) && group.some(p => registrationMatch(p, r))));
    selected = { observations: group, roles };
    break;
  }
  if (!selected) return null;
  const component = (part: "first" | "last", explicit: "first_name" | "last_name") => {
    const supplied = selected.observations.filter(o => text(o.attributes[explicit]));
    const support = supplied.length ? supplied : selected.observations.filter(o => parts(o)[part]);
    const values = support.map(o => parts(o)[part]);
    if (new Set(values.map(key)).size !== 1) return null;
    const filingSupport = support.filter(o => filingSurnameFirst(o, observations)).flatMap(o => observations.filter(role =>
      role.kind === "registered_role" && key(role.attributes.name) === key(o.attributes.name) && filingSurnameFirst(role, observations)));
    return { value: [...values].sort()[0], support: [...support, ...filingSupport] };
  };
  // Multiple positions are useful supplied text, not a selection conflict.
  const titleSupport = selected.observations.filter(o => titles(o).length);
  const support = titleSupport.length ? titleSupport : selected.roles.filter(o => titles(o).length);
  const literals = [...new Set(support.flatMap(titles))].sort();
  const distinct = [...new Map(literals.map(t => [key(t), t])).values()].sort((a, b) => key(a).localeCompare(key(b)));
  const title = distinct.join("; ");
  return { observations: selected.observations,
    first: component("first", "first_name"), last: component("last", "last_name"),
    // Working values have a 2000 UTF-16-unit limit. Never persist an unreadable
    // value or truncate a supplied position; full evidence remains available.
    title: title && title.length <= 2000 ? { value: title, support } : null };
}
