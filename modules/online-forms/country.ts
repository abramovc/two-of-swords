// ISO 3166-1 alpha-2. Unknown/provider sentinel values are never treated as US.
const COUNTRIES = new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));

export function normalizeCountry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return COUNTRIES.has(code) ? code : null;
}

export function countryName(value: unknown): string | null {
  const code = normalizeCountry(value);
  return code ? code === "TR" ? "Türkiye" : new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code : null;
}

export type CountryObservation = {
  id: string;
  action: string;
  country: string | null;
  occurredAt: Date | string;
  intervalEnd: Date | string | null;
  provenance: string;
  publicSubmissionSessionId: string;
};

export function publicFormCountryHistory(observations: CountryObservation[], submission: { id: string; submittedAt: Date | string } | null) {
  const live = observations.filter(o => o.provenance === "live" && !o.intervalEnd)
    .sort((a, b) => +new Date(a.occurredAt) - +new Date(b.occurredAt) || a.id.localeCompare(b.id));
  const accepted = submission ? observations.find(o => o.action === "submission" && o.publicSubmissionSessionId === submission.id && +new Date(o.occurredAt) === +new Date(submission.submittedAt)) : undefined;
  // A later save cannot establish when an older Application first started.
  const start = live.find(o => o.action === "start");
  const summary = submission
    ? { label: countryName(accepted?.country) ? `Submitted from ${countryName(accepted?.country)}` : "Submitted · Country unavailable", occurredAt: new Date(submission.submittedAt).toISOString() }
    : start ? { label: countryName(start.country) ? `Started from ${countryName(start.country)}` : "Started · Country unavailable", occurredAt: new Date(start.occurredAt).toISOString() } : null;
  const changes: { id: string; label: string; occurredAt: string }[] = [];
  let previous: string | null = null;
  for (const observation of live) {
    const country = normalizeCountry(observation.country);
    if (!country) continue;
    if (previous && previous !== country) changes.push({ id: `country:${observation.id}`, label: `Public form country changed: ${countryName(previous)} → ${countryName(country)}`, occurredAt: new Date(observation.occurredAt).toISOString() });
    previous = country;
  }
  return { summary, changes };
}
