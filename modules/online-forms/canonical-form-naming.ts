import "server-only";

import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, like, or, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import {
  getOnlineFormVisibilityWhere,
  type AppContext,
} from "@/lib/visibility";
import { isCanonicalOnlineEntry } from "./canonical-online-entry";
import {
  onlineFormSlugBase,
  onlineFormSlugCandidate,
  validateFormNames,
  type FormNamingInput,
  type FormNamingResult,
  type FormNamingState,
} from "./form-naming";

const forms = schema.onlineApplicationForms;
const revision = sql<string>`extract(epoch from ${forms.updatedAt})::text`;
const selection = { form: forms, revision };
type Selected = { form: typeof forms.$inferSelect; revision: string };
function namingState({ form, revision: token }: Selected): FormNamingState {
  return {
    id: form.id,
    internalName: form.name,
    publicTitle: form.publicTitle ?? "",
    slug: form.slug,
    status: form.status,
    revision: token,
  };
}

function isSlugCollision(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as {
    code?: string;
    constraint?: string;
    cause?: unknown;
  };
  return (
    (value.code === "23505" &&
      value.constraint === "online_application_forms_slug_idx") ||
    (!!value.cause && isSlugCollision(value.cause))
  );
}

/** Also used after a lost response. Locking waits for an in-flight writer. */
export async function readCanonicalFormNaming(context: AppContext, id: string) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction(async (db) => {
      const [row] = await db
        .select(selection)
        .from(forms)
        .where(and(eq(forms.id, id), getOnlineFormVisibilityWhere(context)))
        .for("update");
      return row && isCanonicalOnlineEntry(row.form) ? namingState(row) : null;
    });
  } finally {
    await pool.end();
  }
}

/** One bounded boundary for naming. First-publish retries never become re-publish. */
export async function writeCanonicalFormNaming(
  context: AppContext,
  input: FormNamingInput,
): Promise<FormNamingResult> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    // A unique violation aborts the transaction. Retry only this known rollback,
    // with a fresh row lock and fresh allocation; never retry an ambiguous commit.
    for (let collision = 0; collision < 8; collision++) {
      try {
        return await drizzle(pool, { schema }).transaction(async (db) => {
          const [row] = await db
            .select(selection)
            .from(forms)
            .where(
              and(
                eq(forms.id, input.id),
                getOnlineFormVisibilityWhere(context),
              ),
            )
            .for("update");
          if (!row || !isCanonicalOnlineEntry(row.form) || row.form.archivedAt || row.form.status === "archived")
            return { error: "Online form is unavailable." };
          const { form } = row;
          if (input.intent === "first_publish" && form.slug)
            return { state: namingState(row), reconciled: true };
          if (
            input.intent === "edit" &&
            (!form.slug || row.revision !== input.expectedRevision)
          )
            return {
              error:
                "This form changed. Reload its current details before saving again.",
            };
          if (input.intent !== "edit" && input.intent !== "first_publish")
            return { error: "Online form is unavailable." };
          const errors = validateFormNames(input);
          const base = onlineFormSlugBase(input.internalName);
          if (input.intent === "first_publish" && !base)
            errors.internalName =
              errors.internalName ??
              "Use letters or numbers in the internal form name.";
          if (Object.keys(errors).length) return { errors };

          let slug = form.slug;
          if (!slug) {
            const reservedRows = await db
              .select({ slug: forms.slug })
              .from(forms)
              .where(or(eq(forms.slug, base), like(forms.slug, `${base}-%`)));
            const reserved = new Set(reservedRows.map((row) => row.slug));
            // At most N reserved candidates means one of the first N+1 is free.
            for (let suffix = 1; suffix <= reserved.size + 1; suffix++) {
              const candidate = onlineFormSlugCandidate(base, suffix);
              if (!reserved.has(candidate)) {
                slug = candidate;
                break;
              }
            }
          }
          const firstPublish = input.intent === "first_publish";
          const [saved] = await db
            .update(forms)
            .set({
              name: input.internalName.trim(),
              publicTitle: input.publicTitle.trim(),
              ...(firstPublish
                ? {
                    slug,
                    status: "published" as const,
                    publishedAt: new Date(),
                  }
                : {}),
              updatedAt: sql`greatest(clock_timestamp(), ${forms.updatedAt} + interval '1 microsecond')`,
            })
            .where(eq(forms.id, form.id))
            .returning();
          const [token] = await db
            .select({ revision })
            .from(forms)
            .where(eq(forms.id, form.id));
          return {
            state: namingState({ form: saved, revision: token.revision }),
          };
        });
      } catch (error) {
        if (!isSlugCollision(error)) throw error;
      }
    }
    return { error: "A public link could not be allocated. Please try again." };
  } finally {
    await pool.end();
  }
}
