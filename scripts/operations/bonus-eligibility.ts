/** Trusted operator adapter. No names/domains/roles are used to infer eligibility. */
import "server-only";
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { uuid } from "@/modules/merchants/accounts";
import { validBonusEligibilityCommand, type BonusEligibilityCommand } from "@/modules/bonuses/contracts";
import { verifiedBonusUserSql } from "@/modules/bonuses/identity";
import { runResidualMutation, reconcileResidualMutation } from "@/modules/residuals/foundation";
config({path:".env.local",quiet:true});

type Packet = {
  target: {projectId:string;branchId:string;databaseName:string};
  actor: {organizationId:string;userId:string;clerkUserId:string};
  subject: {clerkUserId:string;email:string};
  command: BonusEligibilityCommand;
};
async function main() {
  const [file, mode = "--check", ...extra] = process.argv.slice(2);
  if (!file || extra.length || !["--check","--apply","--reconcile"].includes(mode)) {
    throw Error("Usage: NODE_OPTIONS=--conditions=react-server tsx scripts/operations/bonus-eligibility.ts <private-packet.json> [--check|--apply|--reconcile]. Default is read-only check; apply requires separate target-specific authorization.");
  }
  const packet = JSON.parse(readFileSync(file,"utf8")) as Packet;
  if (!packet || !validBonusEligibilityCommand(packet.command)
    || !packet.actor || !uuid(packet.actor.organizationId) || !uuid(packet.actor.userId)
    || typeof packet.actor.clerkUserId !== "string" || !packet.actor.clerkUserId
    || !packet.subject || typeof packet.subject.clerkUserId !== "string" || !packet.subject.clerkUserId
    || packet.command.expectedClerkUserId !== packet.subject.clerkUserId
    || typeof packet.subject.email !== "string" || !packet.subject.email
    || !packet.target || !Object.values(packet.target).every(v=>typeof v === "string" && v.length > 0)
    || !packet.target.projectId || !packet.target.branchId || !packet.target.databaseName) throw Error("Invalid frozen identity/command packet.");
  const pool = new Pool({connectionString:process.env.DATABASE_URL,max:1});
  pool.on("error",()=>undefined);
  try {
    const db = await pool.connect();
    try {
      await db.query("begin read only");
      const target = (await db.query(`select current_setting('neon.project_id',true) as "projectId",current_setting('neon.branch_id',true) as "branchId",current_database() as "databaseName"`)).rows[0];
      if (!target || Object.entries(packet.target).some(([key,value])=>target[key]!==value)) throw Error("Target identity mismatch.");
      for (const [id,clerk,email,isActor] of [
        [packet.actor.userId,packet.actor.clerkUserId,null,true],
        [packet.command.userId,packet.subject.clerkUserId,packet.subject.email,false],
      ] as const) {
        const verified = await db.query(`select m.bonus_eligible from users u join organization_memberships m on m.user_id=u.id
          where m.organization_id=$1 and u.id=$2 and u.clerk_user_id=$3 and ($4::text is null or u.email=$4)
          and (not $5::boolean or m.role='admin') and ${verifiedBonusUserSql}`,
        [packet.actor.organizationId,id,clerk,email,isActor]);
        if (verified.rows.length !== 1) throw Error("Frozen actor or recipient identity no longer verifies.");
      }
      await db.query("commit");
      // Reconciliation is read-only and always precedes dispatch. The writer
      // repeats current authorization/identity and CAS under transaction locks.
      const receipt = await reconcileResidualMutation(db,packet.actor,packet.command.requestId,packet.command);
      if (receipt.ok) { console.log(JSON.stringify({mode,result:receipt,recovered:true})); return; }
      if (receipt.error !== "unconfirmed") throw Error(`Receipt reconciliation: ${receipt.error}`);
      if (mode === "--reconcile") { console.log(JSON.stringify({mode,result:receipt})); process.exitCode=1; return; }
      const before = (await db.query<{eligible:boolean}>(`select bonus_eligible as eligible from organization_memberships where organization_id=$1 and user_id=$2`,[packet.actor.organizationId,packet.command.userId])).rows[0];
      if (!before || before.eligible !== packet.command.expectedEligible) throw Error("Expected eligibility conflicts; reconcile the original packet before replacing it.");
      if (mode === "--check") { console.log(JSON.stringify({mode,target,before,after:{eligible:packet.command.eligible},requestId:packet.command.requestId,writeAttempted:false})); return; }
      const result = await runResidualMutation(db,packet.actor,packet.command);
      console.log(JSON.stringify({mode,result,nextStep:!result.ok && result.error === "unconfirmed" ? "Retain exact packet; --reconcile, then same-request --apply only after receipt check. Never generate a replacement request to resolve uncertainty." : undefined}));
      if (!result.ok) process.exitCode=1;
    } finally { await db.query("rollback").catch(()=>undefined); db.release(); }
  } finally { await pool.end().catch(()=>undefined); }
}
main().catch(error=>{ console.error(error instanceof Error && !('code' in error) ? error.message : "Operation unavailable; reconcile the unchanged packet before retry."); process.exitCode=1; });
