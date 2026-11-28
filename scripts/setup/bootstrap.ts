import type { PoolClient } from "@neondatabase/serverless";

export const INTERNAL_ORGANIZATION_SLUG = "two-of-swords-internal";
type Client = Pick<PoolClient, "query">;
export type BootstrapInput = { email: string; name: string; organizationName: string };

export function validateBootstrapInput(input: BootstrapInput): BootstrapInput {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const organizationName = input.organizationName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !name || name.length > 200 || !organizationName || organizationName.length > 200) {
    throw new Error("Provide a valid admin email, name, and organization name.");
  }
  return { email, name, organizationName };
}

/** Explicit operator bootstrap, never a sign-up admission path. */
export async function bootstrap(client: Client, raw: BootstrapInput) {
  const input = validateBootstrapInput(raw);
  await client.query("begin");
  try {
    // Serializes competing first administrators without changing app authorization.
    await client.query("select pg_advisory_xact_lock(hashtext($1))", ["two-of-swords:first-admin"]);
    const existing = await client.query<{ email: string; role: string; status: string }>(
      `select u.email, m.role, m.status from organization_memberships m
       join organizations o on o.id=m.organization_id join users u on u.id=m.user_id
       where o.slug=$1 for update of m`, [INTERNAL_ORGANIZATION_SLUG]);
    if (existing.rows.length) {
      const matching = existing.rows.find(row => row.email === input.email && row.role === "admin" &&
        (row.status === "invited" || row.status === "active"));
      if (!matching) throw new Error("Workspace already has memberships; bootstrap cannot grant or restore access.");
      await client.query("commit");
      return { status: "existing" as const };
    }
    const user = await client.query("select id from users where lower(email)=$1 for update", [input.email]);
    if (user.rows.length) throw new Error("Email already exists; bootstrap cannot rebind an existing identity.");
    const org = await client.query<{ id: string }>(
      `insert into organizations(name,slug) values($1,$2)
       on conflict(slug) do update set slug=excluded.slug returning id`,
      [input.organizationName, INTERNAL_ORGANIZATION_SLUG]);
    const inserted = await client.query<{ id: string }>(
      "insert into users(email,name,clerk_user_id) values($1,$2,null) returning id", [input.email,input.name]);
    await client.query(
      `insert into organization_memberships(organization_id,user_id,role,status,can_reveal_sensitive_data,can_approve_residuals)
       values($1,$2,'admin','invited',false,false)`, [org.rows[0].id,inserted.rows[0].id]);
    await client.query("commit");
    return { status: "created" as const };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    // A lost COMMIT response is ambiguous. The next explicit invocation reconciles rows.
    throw error;
  }
}
