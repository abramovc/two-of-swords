import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountMenuItems } from "@/components/dashboard/account-menu-items";

const labels = (role: "admin" | "standard") => {
  const html = renderToStaticMarkup(createElement(AccountMenuItems, {role, inviteClassName: "invite-inter", onAction: () => undefined, onNavigate: () => undefined}));
  assert.equal((html.match(/bg-\[#EDF0F4\]/g) ?? []).length, 1, "Only the logout separator remains in the production group.");
  assert.equal((html.match(/invite-inter/g) ?? []).length, role === "admin" ? 1 : 0, "Only the Invite row receives the source font.");
  return [...html.matchAll(/<span class="flex-1">(.*?)<\/span>/g)].map(match => match[1]);
};
assert.deepEqual(labels("admin"), ["Invite User", "Monthly Bonuses", "Software Intelligence", "Activity", "Account Settings", "Developer Docs", "Log out"]);
assert.deepEqual(labels("standard"), ["Activity", "My Economics", "Account Settings", "Developer Docs", "Log out"]);
console.log("PASS actual account-menu rendering: Admin Invite first; Standard no Invite/Software Intelligence; unchanged exits and logout divider");

for (const variant of [{ sandboxWorkspace: true }, { partnerCallerId: "synthetic-caller" }]) {
  const html = renderToStaticMarkup(createElement(AccountMenuItems, { role: "admin", inviteClassName: "", onAction: () => undefined, onNavigate: () => undefined, ...variant }));
  for (const absent of ["Invite User", "Monthly Bonuses", "My Economics", "Software Intelligence"]) assert.ok(!html.includes(absent));
  assert.ok(html.includes("Developer Docs") && html.includes("Log out"));
  if ("partnerCallerId" in variant) assert.ok(html.includes("Developer Settings") && html.includes("Account Settings"));
}
const standard = renderToStaticMarkup(createElement(AccountMenuItems, { role: "standard", inviteClassName: "", onAction: () => undefined, onNavigate: () => undefined }));
assert.ok(standard.includes('href="/partners/me"'));
assert.ok(!standard.includes('/settings/developer'));
console.log("PASS 948 actual role menus and specialized partner/Sandbox inventories; canonical self resolver");
