import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createEventEnvelope, serializeEnvelope } from "@sentry/core";
import { ACTION_BODY_LIMIT, inspectActionBody } from "@/modules/security/action-body";
import { requestRejectionEvent } from "@/modules/observability/request-rejection";
import { sanitizeSentryEvent } from "@/modules/observability/sentry-privacy";

const require = createRequire(import.meta.url);
const { parseAndValidateFlightRouterState: parseState } = require("next/dist/server/app-render/parse-and-validate-flight-router-state");

async function main() {
  const request = (body: BodyInit, headers: Record<string, string> = {}) => new Request("http://localhost/sign-in", {
    method: "POST", body, headers: { "next-action": "synthetic", ...headers },
  });
  for (const body of ["", "%%%not-json%%%", "[", "[\"private-marker-990\"", "\u0000"]) {
    assert.equal(await inspectActionBody(request(body)), "action-json");
  }
  // Syntax only: React transport semantics and business authorization are not
  // reimplemented here. The original bytes must still reach Next unchanged.
  for (const body of ["[]", "null", "{}", '["$undefined",{"unicode":"☃"}]']) {
    const req = request(body);
    assert.equal(await inspectActionBody(req), null);
    assert.equal(await req.text(), body);
  }
  const atLimit = JSON.stringify("x".repeat(ACTION_BODY_LIMIT - 2));
  assert.equal(await inspectActionBody(request(atLimit)), null);
  assert.equal(await inspectActionBody(request(atLimit + " ")), "action-size");
  assert.equal(await inspectActionBody(request(JSON.stringify("☃".repeat(ACTION_BODY_LIMIT / 2)))), "action-size", "count bytes, not characters");
  const multi = new FormData(); multi.set("0", "[]"); multi.set("1", new Blob(["private-marker-990"]), "synthetic.txt");
  const multipartRequest = request(multi);
  assert.equal(await inspectActionBody(multipartRequest), null);
  assert.equal((await multipartRequest.formData()).get("0"), "[]");
  assert.equal(await inspectActionBody(new Request("http://localhost/api/opportunities/intake", { method: "POST", body: "not-json" })), null);
  assert.equal(await inspectActionBody(new Request("http://localhost/__clerk/callback")), null);

  const marker = "private-marker-990";
  for (const path of ["/sign-in", `/forms/packet/${marker}`, `/forms/${marker}`, `/partner-access/${marker}`, `/${marker}`]) {
    const event = requestRejectionEvent("action-json", path);
    Object.assign(event, {
      request: { url: `https://example.test${path}?token=${marker}`, method: "POST", headers: { Authorization: marker }, data: marker },
      user: { email: marker }, breadcrumbs: [{ message: marker }], extra: { body: marker },
      exception: { values: [{ value: marker }] }, contexts: { arbitrary: { token: marker } },
      release: "990-test", environment: "development",
    });
    const clean = sanitizeSentryEvent(event);
    const envelope = serializeEnvelope(createEventEnvelope(clean, undefined,
      { sdk: { name: "sentry.javascript.nextjs", version: "10.76.2" } }));
    assert.equal(String(envelope).includes(marker), false);
    assert.equal(clean.tags?.security_rejection, "action-json");
    assert.equal(clean.release, "990-test");
    assert.equal(clean.level, "warning");
    assert.equal(clean.sdk?.settings?.infer_ip, "never");
    const again = sanitizeSentryEvent(clean);
    assert.deepEqual(sanitizeSentryEvent(again), again);
  }
  for (const method of ["GET", "POST", "HEAD", "OPTIONS", "untrusted"]) {
    const clean = sanitizeSentryEvent({ type: undefined, request: { url: "/api/opportunities/intake", method } });
    assert.equal(clean.request?.method, method === "untrusted" ? undefined : method);
  }
  const signedOut = sanitizeSentryEvent({
    ...requestRejectionEvent("action-unauthenticated", "/applications"),
    user: { email: marker }, request: { method: "POST", headers: { cookie: marker } },
  });
  assert.equal(signedOut.tags?.security_rejection, "action-unauthenticated");
  assert.equal(signedOut.message, "Public request rejected");
  assert.equal(JSON.stringify(signedOut).includes(marker), false);
  const ordinary = { type: undefined, message: "Genuine application failure", level: "error" as const };
  assert.deepEqual(sanitizeSentryEvent(ordinary), ordinary);

  // Compare the proposed rule with the actual installed Next parser. This is
  // local semantic proof only, not a claim of native Vercel enforcement.
  const rule = JSON.parse(readFileSync("scripts/qa/fixtures/routing-rule.json", "utf8"));
  const patterns = rule.conditionGroup.map((group: { conditions: { type: string; op: string; value: string; neg?: boolean }[] }) => group.conditions.find(c => c.op === "re"));
  const matches = (header: string) => patterns.some((c: { value: string; neg?: boolean }) => new RegExp(c.value, "i").test(header) !== !!c.neg);
  const trees = [['', { children: ['sign-in', { children: ['__PAGE__', {}] }] }], ['forms', { children: [['slug', 'qa990', 'd'], {}] }]];
  for (const tree of trees) {
    for (const prefix of ["", " ", "\t", "\r\n"]) {
      for (const encoded of [false, true]) {
        const raw = prefix + JSON.stringify(tree);
        const header = encoded ? encodeURIComponent(raw) : raw;
        assert.doesNotThrow(() => parseState(header));
        assert.equal(matches(header), false);
      }
    }
  }
  for (const header of ["not-json", "%%%not-json%%%", "%7B%7D", "", "%5B%", "%5B%0x", "%5B%xx", "null"]) {
    assert.throws(() => parseState(header));
    assert.equal(matches(header), true);
  }
  // Explicit residual: an array envelope is not proof of complete JSON/schema.
  assert.throws(() => parseState("%5B"));
  assert.equal(matches("%5B"), false);
  console.log("990 syntax, stream preservation, byte bounds, telemetry envelope and routing-rule semantic checks passed; full router-schema validation remains outside the proposed rule.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
