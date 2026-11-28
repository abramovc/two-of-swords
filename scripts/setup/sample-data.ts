import type { PoolClient } from "@neondatabase/serverless";
import { INTERNAL_ORGANIZATION_SLUG } from "./bootstrap";

export async function seedSampleData(client: Pick<PoolClient,"query">, email: string) {
  try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock(hashtext('two-of-swords:sample'))");
      const { rows } = await client.query<{ organization_id: string; user_id: string }>(
        `select m.organization_id,m.user_id from organization_memberships m
         join users u on u.id=m.user_id join organizations o on o.id=m.organization_id
         where o.slug=$1 and u.email=$2 and m.role='admin' and m.status='active' for share of m`,
        [INTERNAL_ORGANIZATION_SLUG,email.trim().toLowerCase()]);
      if (rows.length !== 1) throw new Error("Complete the first administrator's verified login before seeding.");
      const actor=rows[0];
      for (const [index,name] of ["Synthetic Orchard Studio","Synthetic Harbor Workshop"].entries()) {
        const id=`20000000-0000-4000-8000-00000000000${index+1}`;
        const existing = await client.query("select organization_id,legal_name from merchants where id=$1",[id]);
        if (existing.rows.length) {
          if (existing.rows[0].organization_id !== actor.organization_id || existing.rows[0].legal_name !== name) throw new Error("Sample identity conflict.");
          continue;
        }
        await client.query(
          `insert into merchants(id,organization_id,legal_name,display_name,business_email,owner_user_id,assignee_user_id)
           values($1,$2,$3,$3,$4,$5,$5)`,[id,actor.organization_id,name,`sample-${index+1}@example.test`,actor.user_id]);
      }
      await client.query("commit");

    } catch (error) { await client.query("rollback").catch(()=>undefined); throw error; }
}
