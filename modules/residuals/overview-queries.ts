import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import { intakeAdmin, readIntake } from "./intake-queries";
import { readMonthResults } from "./results-queries";
import { adminOverviewMonth } from "./overview-projection";
import { readFrozenPublishedRevision } from "./published-authority";
import { overviewWindow } from "./overview-format";

export async function readAdminOverview(db: Database, actor: ResidualActor) {
  // Keep the complete existing Start/resume inventory, including drafts outside the window.
  const intake = await readIntake(db, actor);
  if (!intake) return null;
  try {
    await db.query("begin isolation level repeatable read");
    if (!(await intakeAdmin(db, actor))) {
      await db.query("rollback");
      return null;
    }
    const window = overviewWindow(intake.currentMonth);
    const pointers = (
      await db.query<{
        month: string;
        published: string | null;
        draft: boolean;
      }>(
        `select m.reporting_month::text as month,m.published_revision_id as published,
       exists(select 1 from residual_revisions r where r.month_id=m.id and r.organization_id=m.organization_id and r.status='draft') as draft
       from residual_months m where m.organization_id=$1 and m.reporting_month >= $2::date and m.reporting_month <= $3::date`,
        [actor.organizationId, window[0], window[5]],
      )
    ).rows;
    const months = [];
    for (const id of window) {
      const pointer = pointers.find((p) => p.month === id);
      // Fail closed instead of using the month workspace's legacy reconstruction fallback.
      const published = pointer?.published
        ? await readFrozenPublishedRevision(
            db,
            actor.organizationId,
            pointer.published,
          )
        : null;
      if (pointer?.published && !published)
        throw new Error("Published authority unavailable");
      const result = pointer?.draft
        ? await readMonthResults(db, actor, id, true)
        : null;
      if (pointer?.draft && !result?.draft)
        throw new Error("Residual overview unavailable");
      months.push(adminOverviewMonth(id, published, result?.draft ?? null));
    }
    await db.query("commit");
    return { rows: intake.months, currentMonth: intake.currentMonth, months };
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    throw error;
  }
}
