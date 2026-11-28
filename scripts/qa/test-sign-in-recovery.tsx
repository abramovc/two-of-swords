import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transpileModule, ModuleKind, ScriptTarget, JsxEmit } from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { getLegalDocumentUrls } from "../../lib/legal-links";
import { getSafeClerkRedirectUrl } from "../../lib/auth-redirects";

const destination = "/partner-access/11111111-1111-4111-8111-111111111111/applications?inspection=1";
for (const value of [destination, "/", "/applications/id?tab=documents", "/notifications/id"]) {
  assert.equal(getSafeClerkRedirectUrl({ redirect_url: value }), value);
}
for (const value of [undefined, "", "https://sandbox.example.invalid/", "https://evil.test/", "//evil.test/",
  "/\\evil.test", "/sign-in", "/sign-up", "/applications-other", "/applications/../sign-in",
  "/applications/..//evil.test", "/%2f%2fevil.test", "/applications/%5cevil", "/applications/%0aevil",
  "/applications/%", "/\tevil.test", "/applications/a\nb", ["/", "//evil.test"]]) {
  assert.equal(getSafeClerkRedirectUrl({ redirect_url: value }), null, String(value));
}

// Execute actual page and component with only provider/framework seams substituted.
// Native Clerk authentication and navigation are independently exercised in Chrome.
function load<T>(path: string, seams: Record<string, unknown>): T {
  const exports = {};
  const code = transpileModule(readFileSync(path, "utf8"), { compilerOptions: {
    module: ModuleKind.CommonJS, target: ScriptTarget.ES2022, jsx: JsxEmit.ReactJSX,
  } }).outputText;
  runInNewContext(code, { exports, URLSearchParams, require: (key: string) => {
    assert.ok(key in seams, key); return seams[key];
  } });
  return exports as T;
}

async function main() {
  let userId: string | null = null;
  const redirected = new Error("redirect");
  let target: string | null = null;
  let captured: Record<string, unknown> = {};
  let legalEnvironment: Record<string, string | undefined> = {};
  const provider = {
    SignIn: (props: Record<string, unknown>) => {
      captured = props;
      return React.createElement("output", null, "Native Clerk sign-in");
    },
    SignUp: (props: Record<string, unknown>) => {
      captured = props;
      return React.createElement("output", null, "Native Clerk sign-up");
    },
  };
  const page = load<typeof import("../../app/sign-in/[[...sign-in]]/page")>("app/sign-in/[[...sign-in]]/page.tsx", {
    "react/jsx-runtime": jsx,
    "@clerk/nextjs": provider,
    "@clerk/nextjs/server": { auth: async (options: { treatPendingAsSignedOut: boolean }) => {
      assert.equal(options.treatPendingAsSignedOut, true); return { userId };
    } },
    "next/navigation": { redirect: (value: string) => { target = value; throw redirected; } },
    "next/font/google": { Inter: () => ({ className: "font", style: { fontFamily: "Inter" } }) },
    "next/link": { default: "a" }, "lucide-react": { ArrowLeft: () => null },
    "@/lib/auth-redirects": { getSafeClerkRedirectUrl },
    "@/lib/legal-links": { getLegalDocumentUrls: () => getLegalDocumentUrls(legalEnvironment) },
  });
  for (const [value, expected] of [[undefined, "/"], ["https://evil.test/", "/"], [destination, destination]]) {
    userId = null;
    const body = renderToStaticMarkup(await page.default({ searchParams: Promise.resolve({ redirect_url: value }) }));
    assert.match(body, /Native Clerk sign-in/);
    assert.match(body, /href="\/"[^>]*>Home<\/a>/);
    assert.match(body, /<span>Privacy Policy<\/span>/);
    assert.match(body, /<span>Terms of Service<\/span>/);
    assert.doesNotMatch(body, /href="\/(privacy|terms)"/);
    assert.doesNotMatch(body, /Two of Swords access is by invitation|Try again|Continue to workspace|Finishing sign-in/);
    assert.equal(captured.routing, "path");
    assert.equal(captured.path, "/sign-in");
    assert.equal(captured.signUpUrl, "/sign-up");
    for (const key of ["forceRedirectUrl", "fallbackRedirectUrl", "signUpForceRedirectUrl", "signUpFallbackRedirectUrl"]) {
      assert.equal(captured[key], expected);
    }
    userId = "existing_active_session";
    await assert.rejects(page.default({ searchParams: Promise.resolve({ redirect_url: value }) }), error => error === redirected);
    assert.equal(target, expected);
  }

  userId = null;
  legalEnvironment = { LEGAL_PRIVACY_POLICY_URL: "https://legal.example.test/privacy", LEGAL_TERMS_OF_SERVICE_URL: "https://legal.example.test/terms" };
  const configured = renderToStaticMarkup(await page.default({}));
  assert.match(configured, /href="https:\/\/legal\.example\.test\/privacy"[^>]*>Privacy Policy<\/a>/);
  assert.match(configured, /href="https:\/\/legal\.example\.test\/terms"[^>]*>Terms of Service<\/a>/);
  for (const value of ["/privacy", "javascript:alert(1)", "https://user:secret@legal.example.test", "not a url"]) {
    assert.deepEqual(getLegalDocumentUrls({ LEGAL_PRIVACY_POLICY_URL: value, LEGAL_TERMS_OF_SERVICE_URL: value }), { privacy: null, terms: null });
  }

  const signUp = load<typeof import("../../app/sign-up/[[...sign-up]]/page")>("app/sign-up/[[...sign-up]]/page.tsx", {
    "react/jsx-runtime": jsx, "@clerk/nextjs": provider,
    "@/lib/auth-redirects": { getSafeClerkRedirectUrl },
  });
  for (const value of [undefined, "https://evil.test/", destination]) {
    const body = renderToStaticMarkup(await signUp.default({ searchParams: Promise.resolve({
      redirect_url: value, __clerk_ticket: "native-invitation-ticket",
    }) }));
    assert.match(body, /Native Clerk sign-up/);
    assert.doesNotMatch(body, /Two of Swords access is by invitation|Try again/);
    assert.equal(captured.routing, "path");
    assert.equal(captured.path, "/sign-up");
    assert.equal(captured.signInUrl, "/sign-in");
    assert.equal(captured.forceRedirectUrl, value === destination ? destination : null);
    assert.equal(captured.signInForceRedirectUrl, value === destination ? destination : null);
    assert.equal(captured.fallbackRedirectUrl, "/");
    assert.equal(captured.signInFallbackRedirectUrl, "/");
  }
  console.log("Safe redirects, active-session entry, pending-session auth option, native Clerk destinations, Home and clean pages passed (framework/provider seams; not browser or invitation-acceptance proof).");
}
void main();
