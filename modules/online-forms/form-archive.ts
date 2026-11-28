import "server-only";

import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { isAdmin, type AppContext } from "@/lib/visibility";

/** Shares canonical Start/first-publish's source lock; never touches dependents. */
export async function archiveOnlineFormForContext(context: AppContext, id: string) {
  if (!isAdmin(context)) return { error: "Only Admins can archive Online Forms." };
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction(async (db) => {
      const forms = schema.onlineApplicationForms;
      const scope = and(eq(forms.id, id), eq(forms.organizationId, context.organization.id));
      const [form] = await db.select({ slug: forms.slug, status: forms.status, archivedAt: forms.archivedAt })
        .from(forms).where(scope).for("update");
      if (!form) return { error: "Online Form is unavailable." };
      if (form.archivedAt || form.status === "archived") return { slug: form.slug };
      const now = new Date();
      await db.update(forms).set({ status: "archived", archivedAt: now, updatedAt: now }).where(scope);
      return { slug: form.slug };
    });
  } finally {
    await pool.end();
  }
}
