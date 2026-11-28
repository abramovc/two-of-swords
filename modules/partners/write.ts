import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { PartnerInput, AgreementEvidence } from "./contracts";
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Reject = (code: "invalid" | "denied" | "conflict") => never;
export async function validateAgreementTerms(
  db: Database,
  org: string,
  payee: string,
  evidence: AgreementEvidence,
  reject: Reject,
) {
  const terms = await db.query(
    `select t.id from residual_term_versions t join residual_term_schedules s on s.id=t.schedule_id and s.organization_id=t.organization_id where t.organization_id=$1 and s.payee_id=$2 and t.id=any($3::uuid[])`,
    [org, payee, evidence.termIds],
  );
  if (terms.rows.length !== evidence.termIds.length) reject("invalid");
}
/** Called only within foundation's authorized, org/request-locked receipt transaction. */
export async function mutatePartner(
  db: Database,
  actor: { organizationId: string; userId: string },
  input: PartnerInput,
  reject: Reject,
): Promise<Record<string, Json>> {
  const org = actor.organizationId;
  if (
    input.operation === "commitAgreement" ||
    input.operation === "abandonAgreement" ||
    input.operation === "confirmAgreementCleanup"
  ) {
    const row = (
      await db.query<{
        status: string;
        payee_id: string;
        manifest: AgreementEvidence;
      }>(
        `select status,payee_id,manifest from residual_artifacts where id=$1 and organization_id=$2 and ($4::boolean or actor_user_id=$3) and kind='agreement' for update`,
        [
          input.artifactId,
          org,
          actor.userId,
          input.operation !== "commitAgreement",
        ],
      )
    ).rows[0];
    if (!row) return reject("denied");
    if (input.operation === "confirmAgreementCleanup") {
      if (row.status !== "abandoned") return reject("conflict");
      await db.query(
        `update residual_artifacts set cleanup_confirmed_at=clock_timestamp() where id=$1`,
        [input.artifactId],
      );
      return {
        artifactId: input.artifactId,
        payeeId: row.payee_id,
        status: "abandoned",
      };
    }
    if (row.status !== "pending") return reject("conflict");
    if (input.operation === "abandonAgreement") {
      await db.query(
        `update residual_artifacts set status='abandoned',updated_at=clock_timestamp() where id=$1`,
        [input.artifactId],
      );
      return {
        artifactId: input.artifactId,
        payeeId: row.payee_id,
        status: "abandoned",
      };
    }
    await validateAgreementTerms(db, org, row.payee_id, row.manifest, reject);
    await db.query(
      `update residual_artifacts set status='committed',committed_at=clock_timestamp(),updated_at=clock_timestamp() where id=$1`,
      [input.artifactId],
    );
    return {
      artifactId: input.artifactId,
      payeeId: row.payee_id,
      status: "committed",
    };
  }
  if (
    input.operation === "createPartner" ||
    input.operation === "editPartner"
  ) {
    const email = input.email?.trim().toLowerCase() ?? null;
    if (
      email &&
      (
        await db.query(
          `select id from earnings_payees where organization_id=$1 and lower(btrim(email))=$2 and ($3::uuid is null or id<>$3)`,
          [
            org,
            email,
            input.operation === "editPartner" ? input.payeeId : null,
          ],
        )
      ).rows.length
    )
      return reject("conflict");
    if (input.operation === "createPartner") {
      const after = (
        await db.query<Record<string, Json>>(
          `insert into earnings_payees(organization_id,kind,name,email,phone,business_name) values($1,$2,$3,$4,$5,$6) returning *`,
          [
            org,
            input.kind,
            input.name.trim(),
            email,
            input.phone?.trim() || null,
            input.businessName?.trim() ?? null,
          ],
        )
      ).rows[0];
      if (input.kind === "agent") {
        const schedule = (
          await db.query<{ id: string }>(
            `insert into residual_term_schedules(organization_id,payee_id,component) values($1,$2,'primary') returning id`,
            [org, after.id],
          )
        ).rows[0];
        await db.query(
          `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,low_rate,moderate_rate,high_rate,actor_user_id,reason) values($1,$2,coalesce($7::date,date_trunc('month',current_date)::date),1,'risk_rates','payline_top_line',$3::numeric/100,$4::numeric/100,$5::numeric/100,$6,'Explicit starting agreement')`,
          [
            org,
            schedule.id,
            input.rates!.low,
            input.rates!.moderate,
            input.rates!.high,
            actor.userId,
            input.initialEffectiveMonth ?? null,
          ],
        );
      }
      if (input.kind === "referral" && input.referralRate != null) {
        const schedule = (
          await db.query<{ id: string }>(
            `insert into residual_term_schedules(organization_id,payee_id,component) values($1,$2,'merchant_referral') returning id`,
            [org, after.id],
          )
        ).rows[0];
        await db.query(
          `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,coalesce($5::date,date_trunc('month',current_date)::date),1,'percent','payline_top_line',$3::numeric/100,$4,'Explicit starting agreement')`,
          [
            org,
            schedule.id,
            input.referralRate,
            actor.userId,
            input.initialEffectiveMonth ?? null,
          ],
        );
      }
      return { payeeId: after.id, before: null, after };
    }
  }
  const payee = (
    await db.query<Record<string, Json>>(
      `select *,updated_at::text as stamp from earnings_payees where id=$1 and organization_id=$2 for update`,
      [input.payeeId, org],
    )
  ).rows[0];
  if (!payee) return reject("denied");
  if (
    input.operation === "editPartner" ||
    input.operation === "linkPartnerUser"
  ) {
    if (payee.stamp !== input.expectedStamp) return reject("conflict");
    if (input.operation === "editPartner") {
      await db.query(
        `update earnings_payees set name=$2,email=$3,phone=$4,business_name=$5,updated_at=clock_timestamp() where id=$1`,
        [
          input.payeeId,
          input.name.trim(),
          input.email?.trim().toLowerCase() ?? null,
          input.phone?.trim() || null,
          input.businessName?.trim() ?? null,
        ],
      );
    } else {
      if (input.userId) {
        const eligible = (
          await db.query(
            `select u.id from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and u.id=$2 and m.status='active' and u.clerk_user_id is not null and not exists(select 1 from users other where other.id<>u.id and (other.clerk_user_id=u.clerk_user_id or lower(btrim(other.email))=lower(btrim(u.email)))) for share of u,m`,
            [org, input.userId],
          )
        ).rows;
        if (!eligible.length) return reject("invalid");
        if (
          (
            await db.query(
              `select id from earnings_payees where organization_id=$1 and user_id=$2 and id<>$3`,
              [org, input.userId, input.payeeId],
            )
          ).rows.length
        )
          return reject("conflict");
      }
      await db.query(
        `update earnings_payees set user_id=$2,user_link_evidence=$3::jsonb,updated_at=clock_timestamp() where id=$1`,
        [
          input.payeeId,
          input.userId,
          input.userId
            ? JSON.stringify({
                actorUserId: actor.userId,
                requestId: input.requestId,
                reason: input.reason,
                verification: "active-local-clerk-binding",
              })
            : null,
        ],
      );
    }
    const after = (
      await db.query<Record<string, Json>>(
        `select *,updated_at::text as stamp from earnings_payees where id=$1`,
        [input.payeeId],
      )
    ).rows[0];
    return { payeeId: input.payeeId, before: payee, after };
  }
  if (input.operation === "prepareAgreement") {
    await validateAgreementTerms(
      db,
      org,
      input.payeeId,
      input.evidence,
      reject,
    );
    const storageKey = `residuals/${org}/${input.requestId}/agreement.pdf`;
    const row = (
      await db.query<{ id: string }>(
        `insert into residual_artifacts(organization_id,payee_id,kind,actor_user_id,request_id,storage_key,checksum,filename,mime_type,size_bytes,manifest) values($1,$2,'agreement',$3,$4,$5,$6,$7,'application/pdf',$8,$9::jsonb) returning id`,
        [
          org,
          input.payeeId,
          actor.userId,
          input.requestId,
          storageKey,
          input.checksum,
          input.filename,
          input.sizeBytes,
          JSON.stringify(input.evidence),
        ],
      )
    ).rows[0];
    return { artifactId: row.id, storageKey, payeeId: input.payeeId };
  }
  if (input.operation === "extendPartnerAgreement") {
    // Correct only the start of an existing agreement. Copy its first live
    // version verbatim; never overwrite a dated version or unlock general edits.
    const schedule = (
      await db.query<{ id: string; generation: number }>(
        `select id,generation from residual_term_schedules where organization_id=$1 and payee_id=$2 and merchant_id is null and component=$3 for update`,
        [
          org,
          input.payeeId,
          payee.kind === "agent" ? "primary" : "merchant_referral",
        ],
      )
    ).rows[0];
    if (!schedule || schedule.generation !== input.expectedGeneration)
      return reject("conflict");
    const first = (
      await db.query<{ id: string; effective_month: string }>(
        `select t.id,t.effective_month::text from residual_term_versions t where t.schedule_id=$1 and not exists(select 1 from residual_term_versions n where n.schedule_id=t.schedule_id and n.effective_month=t.effective_month and n.generation>t.generation) and not exists(select 1 from residual_term_cancellations c where c.term_version_id=t.id) order by t.effective_month limit 1`,
        [schedule.id],
      )
    ).rows[0];
    if (!first || first.id !== input.firstTermVersionId)
      return reject("conflict");
    if (
      input.effectiveMonth >= first.effective_month ||
      (
        await db.query(
          `select 1 from residual_term_versions where schedule_id=$1 and effective_month<=$2::date limit 1`,
          [schedule.id, input.effectiveMonth],
        )
      ).rows.length
    )
      return reject("invalid");
    const after = (
      await db.query<Record<string, Json>>(
        `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,low_rate,moderate_rate,high_rate,rate,monthly_cents,actor_user_id,reason) select organization_id,schedule_id,$2,$3,mode,basis,low_rate,moderate_rate,high_rate,rate,monthly_cents,$4,$5 from residual_term_versions where id=$1 returning *`,
        [
          first.id,
          input.effectiveMonth,
          schedule.generation + 1,
          actor.userId,
          input.reason,
        ],
      )
    ).rows[0];
    return { payeeId: input.payeeId, copiedFrom: first.id, after };
  }
  if (input.operation !== "savePartnerTerms") return reject("invalid");
  const component = payee.kind === "agent" ? "primary" : "merchant_referral";
  if (
    payee.kind === "agent"
      ? !input.rates || input.rate !== null
      : !input.rate || input.rates !== null
  )
    return reject("invalid");
  if (
    !(
      await db.query(
        `select 1 where $1::date>=date_trunc('month',current_date)::date`,
        [input.effectiveMonth],
      )
    ).rows.length
  )
    return reject("invalid");
  await db.query(
    `insert into residual_term_schedules(organization_id,payee_id,component) values($1,$2,$3) on conflict do nothing`,
    [org, input.payeeId, component],
  );
  const schedule = (
    await db.query<{ id: string; generation: number }>(
      `select id,generation from residual_term_schedules where organization_id=$1 and payee_id=$2 and component=$3 and merchant_id is null for update`,
      [org, input.payeeId, component],
    )
  ).rows[0];
  if (schedule.generation !== input.expectedGeneration)
    return reject("conflict");
  const previous = (
    await db.query<{ id: string }>(
      `select id from residual_term_versions where schedule_id=$1 and effective_month=$2 order by generation desc limit 1`,
      [schedule.id, input.effectiveMonth],
    )
  ).rows[0];
  if ((previous?.id ?? null) !== input.replacesTermVersionId)
    return reject("conflict");
  const after = (
    await db.query<Record<string, Json>>(
      `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,replaces_term_version_id,mode,basis,low_rate,moderate_rate,high_rate,rate,actor_user_id,reason) values($1,$2,$3,$4,$5,$6,'payline_top_line',$7::numeric/100,$8::numeric/100,$9::numeric/100,$10::numeric/100,$11,$12) returning *`,
      [
        org,
        schedule.id,
        input.effectiveMonth,
        schedule.generation + 1,
        input.replacesTermVersionId,
        payee.kind === "agent" ? "risk_rates" : "percent",
        input.rates?.low ?? null,
        input.rates?.moderate ?? null,
        input.rates?.high ?? null,
        input.rate,
        actor.userId,
        input.reason,
      ],
    )
  ).rows[0];
  return { payeeId: input.payeeId, after };
}
