import assert from "node:assert/strict";
import React from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecordActivityItem } from "@/components/workspace/record-activity";
Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
// Server rendering cannot execute Next's client hooks or server actions.
for (const [path, exports] of Object.entries({
  "next/navigation": { useRouter: () => ({}), useSearchParams: () => new URLSearchParams() },
  "next/font/google": { Inter: () => ({ className: "" }) },
  "@/modules/notes/actions": { getNoteContextAction: () => { throw new Error("Rendering must not fetch"); } },
})) require.cache[require.resolve(path)] = { exports } as NodeJS.Module;
require.extensions[".css"] = (module) => {
  module.exports = {};
};
const { RecordActivity } =
  require("@/components/workspace/record-activity") as typeof import("@/components/workspace/record-activity");
const notes: RecordActivityItem[] = [
  {
    id: "new",
    kind: "note",
    text: "Newer original body",
    who: "Original author",
    when: "Oct 3, 2026, 10:15 AM MST",
  },
  {
    id: "old",
    kind: "note",
    text: "Older inherited body",
    who: "Original source author",
    when: "Sep 30, 2026, 2:36 PM MST",
    origin: "Opportunity",
  },
];
const event: RecordActivityItem = {
  id: "created",
  kind: "event",
  text: "Application created from Opportunity",
  who: "Actual creator",
  when: "Oct 2, 2026, 9:00 AM MST",
  href: "/opportunities/authorized",
};
const render = (writable: boolean, fullNotes = notes) =>
  renderToStaticMarkup(
    <RecordActivity
      items={[notes[0], event]}
      notes={fullNotes}
      view={{ expanded: false, composing: false, notesOpen: false }}
      onViewChange={() => {
        throw new Error("Rendering must be passive");
      }}
      composer={
        writable
          ? {
              body: "",
              onChange() {},
              onSave() {
                throw new Error("Rendering must not save");
              },
              pending: false,
            }
          : undefined
      }
    />,
  );
const writable = render(true);
assert.match(
  writable,
  /View all notes \(2\)/,
  "Count uses full authorized notes, not the partial timeline",
);
assert.match(writable, /2 entries/);
assert.match(writable, /aria-expanded="false"/);
assert.match(writable, /href="\/opportunities\/authorized"/);
const drawer = writable.slice(
  writable.indexOf("<dialog"),
  writable.indexOf("</dialog>"),
);
assert(
  drawer.indexOf("Older inherited body") <
    drawer.indexOf("Newer original body"),
);
assert.match(drawer, /Original source author/);
assert.match(drawer, /From opportunity/);
assert.match(drawer, /Sep 30/);
assert.doesNotMatch(drawer, /Application created from Opportunity/);
assert.match(drawer, /maxLength="2000"/);
assert.match(drawer, /Close notes/);
assert.match(drawer, /Add an internal note for your team…/);
const readOnly = render(false);
const countryEvent = renderToStaticMarkup(<RecordActivity
  items={[{ id: "country-summary:application", kind: "event", text: "Submitted from India", who: "Merchant",
    when: "Nov 3, 2026, 9:49 AM MST", origin: "Application", sourceLink: { href: "/applications/source", label: "APP-SOURCE" } }]}
  view={{ expanded: true, composing: false, notesOpen: false }} onViewChange={() => { throw new Error("Rendering must be passive"); }}
/>);
assert.match(countryEvent, /Submitted from India/);
assert.match(countryEvent, /From application/);
assert.match(countryEvent, /href="\/applications\/source"/);
assert.match(countryEvent, /APP-SOURCE/);
assert.match(countryEvent, /9:49 AM/);
assert.doesNotMatch(readOnly, /<textarea|>Add note<|>Save note</);
assert.match(readOnly, /View all notes \(2\)/);
const empty = render(true, []);
assert.doesNotMatch(empty, /View all notes/);
assert.match(empty, /No notes yet. Add the first one below./);
for (const kind of ["application", "merchant", "opportunity"] as const) {
  const pending = renderToStaticMarkup(
    <RecordActivity
      record={{ kind, id: "pending-record" }} items={notes} notes={notes}
      view={{ expanded: true, composing: false, notesOpen: true }}
      onViewChange={() => { throw new Error("Rendering must be passive"); }}
    />,
  );
  const sheet = pending.slice(pending.indexOf("<dialog"), pending.indexOf("</dialog>"));
  assert.match(sheet, /Loading notes…/);
  assert.doesNotMatch(sheet, /0 notes|No notes yet|No internal notes yet/);
  assert.doesNotMatch(pending, /Newer original body|Older inherited body|Original source author/);
}
console.log(
  "PASS: pending authorization hides content and false-empty feedback; resolved legacy counts/order/attribution and composer retained. Server render only; browser transitions/authorization proof is separate.",
);

// 949: the same authorized note collection backs Notes and full Activity.
// Explicitly include an inherited note absent from the limited event projection.
const scoped = (variant: "notes" | "feed", items = [notes[0], event, notes[1]]) => renderToStaticMarkup(
  <RecordActivity variant={variant} items={items} notes={notes}
    view={{ expanded: true, composing: false, notesOpen: false }} onViewChange={() => { throw new Error("Passive render"); }} />,
);
const overviewNotes = scoped("notes");
assert.match(overviewNotes, /2 notes/);
assert.doesNotMatch(overviewNotes, /Application created from Opportunity/);
assert.doesNotMatch(overviewNotes, /Note added/);
assert.match(overviewNotes, /Older inherited body/);
assert.match(overviewNotes, /From opportunity/);
const fullFeed = scoped("feed");
assert.match(fullFeed, /3 entries/);
assert.match(fullFeed, /Application created from Opportunity/);
assert.match(fullFeed, /Newer original body/);
assert.match(fullFeed, /Older inherited body/);
assert.match(fullFeed, /href="\/opportunities\/authorized"/);
const feedRows = fullFeed.slice(fullFeed.indexOf("</dialog>") + 9);
assert.ok(feedRows.indexOf("Newer original body") < feedRows.indexOf("Older inherited body"));
const emptyFeed = renderToStaticMarkup(<RecordActivity variant="feed" items={[]}
  view={{ expanded: false, composing: false, notesOpen: false }} onViewChange={() => {}} />);
assert.match(emptyFeed, /No activity yet/);
assert.doesNotMatch(emptyFeed, /hidden=""/);
console.log("PASS: 949 Notes excludes events; Activity retains original ordering, inherited notes and destinations; empty Activity is visible without a disclosure.");
