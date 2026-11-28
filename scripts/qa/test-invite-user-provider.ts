import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClerkClient } from "@clerk/backend";
import { Pool } from "@neondatabase/serverless";
import { config } from "dotenv";
import { connectInviteDispatch, executeInviteUser } from "@/lib/invite-user";
import { createInviteProvider } from "@/lib/invite-user-provider";
import { verifyFullStandardSetupIntegrationTarget } from "@/scripts/qa/full-standard-setup-integration-target";

config({path:".env.local",quiet:true});
async function main() {
  assert.equal(process.env.INVITE_USER_PROVIDER_ALLOW,"1");
  assert.ok(process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"));
  assert.ok(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_"));
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW:"1",FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:process.env.DATABASE_URL,
  });
  console.log("Verified Development Neon and Clerk test instance",target.target);
  const client = createClerkClient({secretKey:process.env.CLERK_SECRET_KEY});
  const provider = createInviteProvider(async () => client);
  const pool = new Pool({connectionString:target.databaseUrl,max:3});
  const marker = `qa-10n-676-${randomUUID()}`;
  const email = `${marker}+clerk_test@example.com`;
  const actorEmail = `${marker}-actor@example.test`;
  const actor = {id:`${marker}-actor`,fullName:"Synthetic Invite Admin",emailAddresses:[{emailAddress:actorEmail,verification:{status:"verified"}}]};
  console.log("Synthetic provider fixture", email);
  let stage="fixture setup";
  try {
    const org = (await pool.query("select id from organizations where slug='two-of-swords-internal'")).rows[0];
    const actorRow = (await pool.query("insert into users (email,name,clerk_user_id) values ($1,$2,$3) returning id",[actorEmail,actor.fullName,actor.id])).rows[0];
    await pool.query("insert into organization_memberships (organization_id,user_id,role,status) values ($1,$2,'admin','active')",[org.id,actorRow.id]);
    stage="provider absence";
    const before = await provider.inspect(email);
    assert.deepEqual(before,{users:[],invitations:[]});
    stage="native application invitation through actual operation";
    const dependencies={database:pool,connect:()=>pool.connect(),connectDispatch:()=>connectInviteDispatch(target.databaseUrl),provider};
    assert.equal((await executeInviteUser(actor,{name:"Synthetic Invite Recipient",email},dependencies)).status,"success");
    const after = await provider.inspect(email);
    assert.equal(after.invitations.length,1); assert.equal(after.invitations[0].status,"pending");
    stage="native duplicate rejection and reconciliation";
    await assert.rejects(()=>provider.create(email));
    assert.equal((await executeInviteUser(actor,{name:"No overwrite",email},dependencies)).status,"invited");
    assert.equal((await provider.inspect(email)).invitations.length,1);
    const rows = (await pool.query(`select u.name,u.clerk_user_id,m.role,m.status,m.can_reveal_sensitive_data from users u
      join organization_memberships m on m.user_id=u.id where email=$1`,[email])).rows;
    assert.equal(rows.length,1); assert.equal(rows[0].name,"Synthetic Invite Recipient");
    assert.equal(rows[0].clerk_user_id,null); assert.equal(rows[0].role,"standard");
    assert.equal(rows[0].status,"invited"); assert.equal(rows[0].can_reveal_sensitive_data,false);
    console.log("PASS native Clerk create, all-status lookup, ignoreExisting:false duplicate rejection, neutral pending, Standard durable state");
  } catch (error) {
    console.error("Failed stage",stage, error instanceof Error ? error.name : "provider error");
    if (error && typeof error === 'object' && 'errors' in error) console.error('Provider error codes',(error.errors as {code:string}[]).map(e=>e.code));
    throw error;
  } finally {
    // Discover by scoped email even if create's response was lost. Clerk retains
    // revoked history; its application API has no invitation-delete operation.
    try {
      const final = await provider.inspect(email);
      for (const invitation of final.invitations.filter(i=>i.status==='pending')) await client.invitations.revokeInvitation(invitation.id);
      const cleaned = await provider.inspect(email);
      assert.equal(cleaned.invitations.filter(i=>i.status==='pending').length,0);
      assert.equal(cleaned.users.length,0);
      console.log("Cleanup: no provider users/pending invitations; Clerk retained revoked invitation history:",cleaned.invitations.length);
    } finally {
      try {
        await pool.query("delete from organization_memberships where user_id in (select id from users where email like $1)",[`${marker}%`]);
        await pool.query("delete from users where email like $1",[`${marker}%`]);
        assert.equal((await pool.query("select count(*)::int n from users where email like $1",[`${marker}%`])).rows[0].n,0);
        console.log("Cleanup: no local fixture rows.");
      } finally { await pool.end(); }
    }
  }
}
main().catch(()=>{process.exitCode=1;});
