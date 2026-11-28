import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { normalizeMentions, editMentions, trimMentionBody, selectMention } from "@/modules/notes/mentions";
import { readNoteDraft, acknowledgeNote } from "@/modules/notes/recovery";
const userId = randomUUID(), other = randomUUID();
const body = "Hello @Same Name and @Same Name";
const mentions = [{ userId, start: 6, end: 16 }, { userId: other, start: 21, end: 31 }];
// Correct exact ranges and identical labels retain distinct identities.

assert.deepEqual(normalizeMentions(body, mentions), mentions);
assert.deepEqual(normalizeMentions(body, undefined), []);
assert.equal(normalizeMentions(body, [{ ...mentions[0], userId: "display-name" }]), null);
assert.equal(normalizeMentions(body, [{ ...mentions[0], start: 7 }]), null);
assert.equal(normalizeMentions(body, [{ ...mentions[0], end: 100 }]), null);
assert.equal(normalizeMentions(body, [mentions[0], { ...mentions[0], userId: other }]), null);
assert.deepEqual(normalizeMentions(body, [mentions[0], mentions[0]]), [mentions[0]]);
assert.deepEqual(editMentions(body, "X" + body, mentions), mentions.map(m => ({ ...m, start: m.start + 1, end: m.end + 1 })));
assert.deepEqual(editMentions(body, body.replace("@Same Name", "@Other"), mentions), [{ ...mentions[1], start: 17, end: 27 }]);
assert.deepEqual(editMentions(body, "Hello @typed", mentions), []);
assert.deepEqual(trimMentionBody("  " + body + "  ", mentions.map(m => ({ ...m, start: m.start + 2, end: m.end + 2 }))), { body, mentions });
const request = { id: randomUUID(), body, mentions };
const draft = { body, mentions, request };
assert.deepEqual(readNoteDraft(JSON.stringify(draft)), draft);
assert.equal(acknowledgeNote(draft, { ...request, mentions: [] }), draft);
assert.equal(acknowledgeNote(draft, { ...request, mentions: [{ ...mentions[0], userId: other }, mentions[1]] }), draft);
assert.deepEqual(acknowledgeNote(draft, request), { body: "" });
assert.throws(() => readNoteDraft(JSON.stringify({ ...draft, request: { ...request, mentions: [{ ...mentions[0], start: -1 }] } })));
console.log("PASS explicit selection ranges, duplicate identities, edits, trim, legacy and exact-recipient recovery");

// Regression: same visible name, different explicit identity; backspace and
// reselect must replace the old range rather than corrupt session recovery.
const firstPerson = { id: userId, name: "Same Name", email: "first@example.test" };
const secondPerson = { ...firstPerson, id: other, email: "second@example.test" };
const firstPick = selectMention("@Same", 5, firstPerson)!;
const withoutSpace = firstPick.body.trimEnd();
const beforeReplace = editMentions(firstPick.body, withoutSpace, firstPick.mentions);
for (const person of [firstPerson, secondPerson]) {
  const replaced = selectMention(withoutSpace, withoutSpace.length, person, beforeReplace)!;
  assert.equal(replaced.mentions.length, 1);
  assert.equal(replaced.mentions[0].userId, person.id);
  const exactRequest = { id: randomUUID(), ...trimMentionBody(replaced.body, replaced.mentions) };
  const savedDraft = { body: replaced.body, mentions: replaced.mentions, request: exactRequest };
  const restored = readNoteDraft(JSON.stringify(savedDraft));
  assert.deepEqual(restored, savedDraft);
  assert.deepEqual(acknowledgeNote(restored, exactRequest), { body: "" });
  assert.equal(acknowledgeNote(restored, { ...exactRequest, mentions: [] }), restored);
}
assert.equal(selectMention("x".repeat(1998) + " @", 2000, firstPerson), null);
console.log("PASS same-label identity replacement, same-user reselection, valid recovery and exact acknowledgement");
