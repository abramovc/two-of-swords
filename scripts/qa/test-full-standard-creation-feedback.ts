import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

const draftMenu = read("components/applications/new-application-button.tsx");
const appToast = read("components/ui/app-toast.tsx");

const entry = read("components/applications/application-entry.tsx");
assert.match(draftMenu, /router\.push\("\/applications\/new"\)/);
assert.doesNotMatch(draftMenu, /createFullStandardDraftAction|sessionStorage/);
assert.match(entry, /aria-busy=\{pending\}/);
assert.match(entry, /role="alert"/);
assert.match(entry, /Retry to recover the same Application/);
assert.match(entry, /router\.push\(`\/applications\/\$\{result\.applicationId\}`\)/);
assert.doesNotMatch(entry, /sessionStorage\.removeItem/);

assert.match(appToast, /const DEFAULT_TOAST_DURATION_MS = 5_000/);
assert.match(appToast, /setToast\(\{[\s\S]*sequence: sequenceRef\.current/);
assert.match(appToast, /aria-label="Dismiss notification"/);
assert.match(appToast, /onMouseEnter=.*pauseDismiss/);
assert.match(appToast, /onMouseLeave=.*resumeDismiss/);
assert.match(appToast, /onFocusCapture=.*pauseDismiss/);
assert.match(appToast, /onBlurCapture=\{handleBlur\}/);
assert.match(appToast, /pointer-events-none fixed/);
assert.match(
  appToast,
  /toast\.placement === "bottom" \? "bottom-6" : "top-\[72px\]"/,
);

console.log("Full Standard creation feedback checks passed.");
