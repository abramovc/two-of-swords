import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { getMerchantDetailForAppContext } from "@/modules/merchants/queries";
import { merchantDetailTimeline } from "@/modules/merchants/detail-presentation";
import type { AppContext } from "@/lib/visibility";

config({ path: ".env.local", quiet: true });
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const org = randomUUID(), otherOrg = randomUUID(), merchant = randomUUID(), otherMerchant = randomUUID();
const people = Object.fromEntries(["admin", "applicationOwner", "secondOwner", "merchantOnly", "outsider", "disabled", "cross"].map(key => [key, randomUUID()]));
const cases = ["historical", "live", "missing", "started", "unknown", "archived", "unlinked", "cross"] as const;
const apps = Object.fromEntries(cases.map(key => [key, randomUUID()]));
const sessions = Object.fromEntries(cases.map(key => [key, randomUUID()]));
const at = (minute: number) => new Date(`2026-11-01T10:${String(minute).padStart(2, "0")}:00.123Z`);
const context = (person: string, organizationId = org) => ({
  user: { id: people[person], email: "synthetic@example.test", name: "935 QA" },
  organization: { id: organizationId, name: "935 QA" },
  membership: { id: randomUUID(), role: ["admin", "cross"].includes(person) ? "admin" : "standard", status: person === "disabled" ? "disabled" : "active", canRevealSensitiveData: false },
}) as AppContext;
const read = (person: string, organizationId = org) => getMerchantDetailForAppContext({ merchantId: merchant, appContext: context(person, organizationId) });

async function main() {
  const client = await pool.connect();
  let fixtureCreated = false;
  const fingerprint = async () => (await client.query(`select
    (select md5(coalesce(string_agg(row_to_json(a)::text,'|' order by id),'')) from applications a where organization_id=any($1::uuid[])) apps,
    (select md5(coalesce(string_agg(row_to_json(m)::text,'|' order by id),'')) from merchants m where organization_id=any($1::uuid[])) merchants,
    (select md5(coalesce(string_agg(row_to_json(s)::text,'|' order by id),'')) from public_submission_sessions s where organization_id=any($1::uuid[])) sessions,
    (select md5(coalesce(string_agg(row_to_json(c)::text,'|' order by id),'')) from application_country_observations c where organization_id=any($1::uuid[])) observations,
    (select count(*)::int from merchant_operational_history where organization_id=any($1::uuid[])) merchant_history`, [[org, otherOrg]])).rows[0];
  try {
    assert.deepEqual((await client.query("select current_database() database,current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch")).rows[0],
      { database: "neondb", project: process.env.QA_NEON_PROJECT_ID, branch: process.env.QA_NEON_BRANCH_ID });
    const beforeCount = (await client.query("select count(*)::int n from application_country_observations")).rows[0].n;
    await client.query("insert into organizations(id,name,slug) values($1,'935 Synthetic',$2),($3,'935 Other',$4)", [org, `935-${org}`, otherOrg, `935-${otherOrg}`]);
    fixtureCreated = true;
    for (const [name, id] of Object.entries(people)) {
      await client.query("insert into users(id,email,name) values($1,$2,$3)", [id, `935-${id}@example.test`, `935 ${name}`]);
      await client.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,$4)", [name === "cross" ? otherOrg : org, id, ["admin", "cross"].includes(name) ? "admin" : "standard", name === "disabled" ? "disabled" : "active"]);
    }
    await client.query("insert into merchants(id,organization_id,legal_name,owner_user_id) values($1,$2,'935 Merchant',$3),($4,$5,'935 Other',$6)", [merchant, org, people.merchantOnly, otherMerchant, otherOrg, people.cross]);
    for (const key of cases) {
      const organizationId = key === "cross" ? otherOrg : org;
      const owner = key === "cross" ? people.cross : ["missing", "started"].includes(key) ? people.secondOwner : people.applicationOwner;
      await client.query("insert into applications(id,organization_id,merchant_id,created_by_user_id,owner_user_id,external_reference,created_at,archived_at) values($1,$2,$3,$4,$4,$5,$6,$7)",
        [apps[key], organizationId, key === "unlinked" ? null : key === "cross" ? otherMerchant : merchant, owner, `935-${key}`, at(0), key === "archived" ? at(8) : null]);
      await client.query("insert into public_submission_sessions(id,organization_id,session_token_hash,converted_application_id,submitted_at) values($1,$2,$3,$4,$5)",
        [sessions[key], organizationId, randomUUID(), key === "started" ? null : apps[key], key === "started" ? null : at(3)]);
    }
    const observe = async (key: typeof cases[number], action: string, country: string | null, minute: number, provenance = "live") => client.query(
      "insert into application_country_observations(organization_id,application_id,public_submission_session_id,source_key,action,country,occurred_at,provenance) values($1,$2,$3,$4,$5,$6,$7,$8)",
      [key === "cross" ? otherOrg : org, apps[key], sessions[key], action === "submission" ? `submission:${sessions[key]}` : `${action}:${sessions[key]}:${minute}`, action, country, at(minute), provenance]);
    await observe("historical", "submission", "IN", 3, "vercel_history");
    await observe("live", "start", "US", 0);
    await observe("live", "save", "TR", 1);
    await observe("live", "save", "TR", 2);
    await observe("live", "submission", "BR", 3);
    await observe("live", "save", "US", 4);
    await observe("started", "start", "US", 1);
    await observe("unknown", "start", "IN", 0);
    await observe("unknown", "submission", null, 3);
    for (const key of ["archived", "unlinked", "cross"] as const) await observe(key, "submission", "PK", 3);
    const before = await fingerprint();

    const admin = await read("admin"); assert.ok(admin);
    const countries = admin.activity.filter(event => event.applicationId);
    const forApp = (key: typeof cases[number]) => countries.filter(event => event.applicationId === apps[key]);
    assert.deepEqual(forApp("historical").map(event => event.label), ["Submitted from India"], "Historical submission must not invent start or transitions");
    assert.equal(forApp("historical")[0].at.toISOString(), at(3).toISOString());
    assert.equal(forApp("historical")[0].applicationLabel, "935-historical");
    assert.deepEqual(forApp("live").map(event => event.label).sort(), ["Submitted from Brazil", "Public form country changed: United States → Türkiye", "Public form country changed: Türkiye → Brazil", "Public form country changed: Brazil → United States"].sort());
    assert.equal(forApp("live").find(event => event.label === "Submitted from Brazil")!.at.toISOString(), at(3).toISOString());
    assert.deepEqual(forApp("missing").map(event => event.label), ["Submitted · Country unavailable"]);
    assert.deepEqual(forApp("unknown").map(event => event.label), ["Submitted · Country unavailable"], "Unknown accepted country must not fall back to the earlier India start");
    assert.deepEqual(forApp("started").map(event => event.label), ["Started from United States"]);
    for (const key of ["archived", "unlinked", "cross"] as const) assert.deepEqual(forApp(key), []);
    assert.equal(new Set(admin.activity.map(event => event.id)).size, admin.activity.length);
    const inherited = merchantDetailTimeline(admin).find(event => event.applicationId === apps.historical)!;
    assert.equal(inherited.applicationLabel, "935-historical"); assert.equal(inherited.attribution, "Merchant");

    const merchantOnly = await read("merchantOnly"); assert.ok(merchantOnly);
    assert.deepEqual(merchantOnly.applications, []);
    assert.deepEqual(merchantOnly.activity.filter(event => event.applicationId), [], "Merchant-only access must not reveal Application country history");
    const owner = await read("applicationOwner"); assert.ok(owner);
    assert.deepEqual(new Set(owner.activity.flatMap(event => event.applicationId ? [event.applicationId] : [])), new Set([apps.historical, apps.live, apps.unknown]));
    const secondOwner = await read("secondOwner"); assert.ok(secondOwner);
    assert.deepEqual(new Set(secondOwner.activity.flatMap(event => event.applicationId ? [event.applicationId] : [])), new Set([apps.missing, apps.started]));
    for (const person of ["outsider", "disabled"]) assert.equal(await read(person), null);
    assert.equal(await read("cross", otherOrg), null);
    assert.deepEqual((await read("admin"))!.activity, admin.activity, "Repeated reads must not add events");
    assert.deepEqual(await fingerprint(), before, "Projection must not mutate observations, source records or Merchant business fields/history");
    console.log("PASS actual Merchant reader: visibility, multiple attributed Applications, historical/live/unknown summaries, stable submission country, original timestamps, transitions and repeat-safe read-only projection");

    await client.query("delete from organizations where id=any($1::uuid[])", [[org, otherOrg]]);
    await client.query("delete from users where id=any($1::uuid[])", [Object.values(people)]);
    fixtureCreated = false;
    assert.equal((await client.query("select count(*)::int n from application_country_observations")).rows[0].n, beforeCount);
    assert.equal((await client.query("select count(*)::int n from applications where id=any($1::uuid[])", [Object.values(apps)])).rows[0].n, 0);
    console.log("PASS scoped synthetic cleanup; observation count returned to baseline");
  } finally {
    if (fixtureCreated) {
      await client.query("delete from organizations where id=any($1::uuid[])", [[org, otherOrg]]);
      await client.query("delete from users where id=any($1::uuid[])", [Object.values(people)]);
    }
    client.release(); await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
