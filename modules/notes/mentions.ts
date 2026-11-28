/** Explicit picker selections. Text alone never establishes recipient identity. */
export type NoteMention = { userId: string; start: number; end: number };
export type Mentionable = { id: string; name: string; email: string };
export type NoteRecord = { kind: "opportunity" | "application" | "merchant"; id: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function normalizeMentions(body: string, value: unknown): NoteMention[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 1000) return null;
  const result: NoteMention[] = [];
  for (const m of value) {
    if (!m || typeof m.userId !== "string" || !uuid.test(m.userId) ||
      !Number.isInteger(m.start) || !Number.isInteger(m.end) || m.start < 0 || m.end > body.length ||
      m.end <= m.start + 1 || body[m.start] !== "@" || /[\r\n]/.test(body.slice(m.start, m.end))) return null;
    result.push({ userId: m.userId.toLowerCase(), start: m.start, end: m.end });
  }
  result.sort((a, b) => a.start - b.start || a.end - b.end || a.userId.localeCompare(b.userId));
  const unique = result.filter((m, i) => !i || JSON.stringify(m) !== JSON.stringify(result[i - 1]));
  if (unique.some((m, i) => i && m.start < unique[i - 1].end)) return null;
  return unique;
}
export function trimMentionBody(body: string, mentions: NoteMention[] = []) {
  const offset = body.length - body.trimStart().length;
  return { body: body.trim(), mentions: mentions.map(m => ({ ...m, start: m.start - offset, end: m.end - offset })) };
}
/** Preserve selections across edits outside their range; editing a token removes it. */
export function editMentions(before: string, after: string, mentions: NoteMention[] = []) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = before.length, nextEnd = after.length;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
  const delta = nextEnd - end;
  return mentions.flatMap(m => m.end <= start ? [m] : m.start >= end ? [{ ...m, start: m.start + delta, end: m.end + delta }] : []);
}
/** Picker intent replaces the queried range even when both people have the
 * same label. A text diff alone cannot distinguish that identity change. */
export function selectMention(body: string, caret: number, person: Mentionable, mentions: NoteMention[] = []) {
  const start = body.slice(0, caret).lastIndexOf("@");
  if (start < 0) return null;
  const token = `@${person.name}`;
  const next = body.slice(0, start) + token + " " + body.slice(caret);
  if (next.length > 2000) return null;
  const retained = mentions.filter(m => m.end <= start || m.start >= caret);
  const selected = normalizeMentions(next, [...editMentions(body, next, retained),
    { userId: person.id, start, end: start + token.length }]);
  return selected ? { body: next, mentions: selected, caret: start + token.length + 1 } : null;
}
export function sameMentionRequest(a: { id: string; body: string; mentions?: NoteMention[] }, b: typeof a) {
  return a.id === b.id && a.body === b.body && JSON.stringify(a.mentions ?? []) === JSON.stringify(b.mentions ?? []);
}
