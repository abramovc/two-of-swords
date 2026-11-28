import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { documentImageFixtures, type DocumentImageFixture } from "./document-image-fixtures";
import { config } from "dotenv";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import { del, get, list, put } from "@vercel/blob";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import * as attempts from "@/modules/online-forms/document-upload-attempts";
import * as storage from "@/modules/online-forms/document-storage";
import * as rows from "@/modules/online-forms/document-request-rows";
import { listDocumentRequestRoundMembershipsForRows } from "@/modules/online-forms/document-request-rounds";
import { verifyDocumentUploadIntegrationTarget } from "./document-upload-integration-target";
import { documentUploadActionHarness } from "./document-upload-action-harness";

config({ path: ".env.local", quiet: true });
const runId = `10n884-${randomUUID()}`;
const organizationId = randomUUID();
const userId = randomUUID();
const applicationId = randomUUID();
const rowId = randomUUID();
const owner = {
  organizationId,
  applicationId,
  actorKey: `internal_user:${userId}`,
};
const bytes = Buffer.from("%PDF-1.4\n% synthetic 10N-694\n%%EOF\n");
const legacyKey = `applications/${applicationId}/documents/synthetic/${randomUUID()}`;
const token = () => storage.getBlobReadWriteToken();
type Database = ReturnType<typeof getDb>;
type BlobInput = Parameters<
  ReturnType<
    typeof documentUploadActionHarness
  >["finalizeAgentDocumentUploadToRequestRowAction"]
>[0]["blob"];

// Execute the complete production storage module, forwarding real SQL/Blob
// operations. Faults discard acknowledgments only after the real effect.
function faultStorage(overrides: {
  deleteBlob?: typeof del;
  abandon?: typeof attempts.abandonDocumentUploadAttempt;
}) {
  const output = {};
  runInNewContext(
    ts.transpileModule(
      readFileSync("modules/online-forms/document-storage.ts", "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
    {
      exports: output,
      Buffer,
      Response,
      File,
      process,
      require: (name: string) => {
        if (name === "server-only") return {};
        if (name === "node:crypto") return { createHash };
        if (name === "sharp") return { default: sharp };
        if (name === "@vercel/blob")
          return { get, put, del: overrides.deleteBlob ?? del };
        if (name === "./document-upload-attempts")
          return {
            ...attempts,
            abandonDocumentUploadAttempt:
              overrides.abandon ?? attempts.abandonDocumentUploadAttempt,
          };
        throw new Error("Unexpected storage module dependency");
      },
    },
  );
  return output as typeof storage;
}

let canonicalDocumentOwnership = false;

function actions(database = getDb(), failInsert = 0, loseAck = false) {
  let inserts = 0;
  const actionDb =
    failInsert || loseAck
      ? new Proxy(database, {
          get(target, property, receiver) {
            if (property === "batch" && canonicalDocumentOwnership && loseAck) return async (queries: Parameters<typeof database.batch>[0]) => {
              await target.batch(queries);
              throw new Error("Synthetic committed response loss");
            };
            if (property !== "insert")
              return Reflect.get(target, property, receiver);
            return (table: typeof schema.publicSubmissionDocuments) => ({
              values: async (value: typeof table.$inferInsert) => {
                inserts++;
                if (failInsert === inserts)
                  throw new Error("Synthetic later-file persistence failure");
                await target.insert(table).values(value); // Actual writer/trigger, committed before injected acknowledgment loss.
                if (loseAck)
                  throw new Error("Synthetic committed response loss");
              },
            });
          },
        })
      : database;
  return documentUploadActionHarness({
    ...schema,
    ...attempts,
    ...storage,
    ...rows,
    and,
    eq,
    listDocumentRequestRoundMembershipsForRows,
    getDb: () => actionDb,
    getMutableApplicationDocumentScope: async (id: string) =>
      id === applicationId
        ? {
            scope: {
              organizationId,
              scopeId: applicationId,
              scopeType: "application",
            },
            application: { id: applicationId, draftData: canonicalDocumentOwnership ? { documentRequestOwnershipVersion: 1 } : {} },
            appContext: { user: { id: userId } },
            publicSubmission: null,
          }
        : { error: "Synthetic scope denied" },
  });
}

async function upload(
  supporting = false,
  supportingRowId?: string | null,
  fixture = { name: "synthetic.pdf", mime: "application/pdf", bytes },
): Promise<BlobInput> {
  const prepared = await actions().prepareApplicationDocumentDirectUploadAction(
    {
      applicationId,
      rowId,
      kind: supporting ? "supporting" : "requested",
      label: "Synthetic internal files",
      requestId: randomUUID(),
      supportingRowId,
      filename: fixture.name,
      sizeBytes: fixture.bytes.length,
    },
  );
  const blob = await put(prepared.pathname, fixture.bytes, {
    token: token(),
    access: "private",
    contentType: fixture.mime,
    addRandomSuffix: false,
    allowOverwrite: false,
  });
  return {
    ...prepared,
    storageVersion: blob.etag,
    originalFilename: fixture.name,
    sizeBytes: fixture.bytes.length,
    contentType: fixture.mime,
  };
}

async function readback(
  blob: BlobInput,
  expected: "pending" | "committed" | "abandoned",
  expectedBytes = bytes,
) {
  const attempt = await attempts.getOwnedDocumentUploadAttempt(
    blob.attemptId,
    owner,
  );
  assert.equal(attempt?.status, expected);
  const documents = await getDb()
    .select()
    .from(schema.publicSubmissionDocuments)
    .where(eq(schema.publicSubmissionDocuments.storageKey, blob.pathname));
  assert.equal(documents.length, expected === "committed" ? 1 : 0);
  const object = await storage.getPrivateDocumentAttachment(blob.pathname);
  if (expected === "abandoned") {
    assert.equal(object, null);
  } else {
    assert.equal(object?.statusCode, 200);
    assert.ok(object && object.statusCode === 200);
    const actual = Buffer.from(await new Response(object.stream).arrayBuffer());
    assert.ok(
      actual.equals(expectedBytes),
      "Actual private Blob bytes must remain readable",
    );
    if (documents[0]) {
      assert.equal(documents[0].sizeBytes, actual.length);
      assert.equal(documents[0].checksumSha256, createHash("sha256").update(expectedBytes).digest("hex"));
      assert.equal(documents[0].deletedAt, null);
      assert.equal(documents[0].id, attempt?.committedDocumentId);
    }
  }
  console.log(
    JSON.stringify({
      case: expected,
      attemptId: blob.attemptId,
      receiptCount: documents.length,
      actualBlobRead: expected !== "abandoned",
    }),
  );
}

async function pinned() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const client = await pool.connect();
  await client.query("begin");
  await client.query("set local statement_timeout = '15s'");
  const result = await client.query<{ pid: number }>(
    "select pg_backend_pid() as pid",
  );
  return {
    pool,
    client,
    pid: result.rows[0].pid,
    database: drizzle(client, { schema }) as unknown as Database,
  };
}
async function blockedBy(client: PoolClient, pid: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const result = await client.query<{ waiting: boolean }>(
      "select exists(select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))) as waiting",
      [pid],
    );
    if (result.rows[0].waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Independent actor did not reach the database lock barrier");
}
async function close(session: Awaited<ReturnType<typeof pinned>>) {
  await session.client.query("rollback");
  session.client.release();
  await session.pool.end();
}

async function main() {
  const target = await verifyDocumentUploadIntegrationTarget();
  console.log(JSON.stringify({ runId, organizationId, applicationId, ...target })); // Gates precede writes.
  const db = getDb();
  try {
    await db.insert(schema.organizations).values({
      id: organizationId,
      name: "Synthetic upload safety QA",
      slug: runId,
    });
    await db.insert(schema.users).values({
      id: userId,
      name: "Synthetic QA",
      email: `${runId}@example.test`,
    });
    await db
      .insert(schema.organizationMemberships)
      .values({ organizationId, userId, role: "admin", status: "active" });
    await db.insert(schema.applications).values({
      id: applicationId,
      organizationId,
      createdByUserId: userId,
      ownerUserId: userId,
      assigneeUserId: userId,
      status: "in_progress",
    });
    await db.insert(schema.documentRequestRows).values({
      id: rowId,
      organizationId,
      applicationId,
      scopeType: "application",
      scopeId: applicationId,
      requestKey: "synthetic_request",
      label: "Synthetic request",
      source: "agent_added",
      status: "active",
      requirementLevel: "requested",
      displayOrder: 0,
    });

    // Both internal entry points use the real validators, attempts, writers and Blob.
    const imageFixtures: DocumentImageFixture[] = await documentImageFixtures();
    for (const fixture of imageFixtures) {
      for (const supporting of [false, true]) {
        const before = await db.select().from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.organizationId, organizationId));
        const form = new FormData();
        form.set("applicationId", applicationId); form.set("rowId", rowId);
        form.set("label", "Synthetic image documents"); form.set("uploadId", randomUUID());
        form.set(supporting ? "files" : "file", new File([fixture.bytes], fixture.name, { type: fixture.mime }));
        const result = supporting
          ? await actions().uploadSupportingApplicationDocumentsAction(form)
          : await actions().uploadAgentDocumentToRequestRowAction(form);
        assert.equal(result.error === null, fixture.valid, `multipart ${fixture.name}`);
        const after = await db.select().from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.organizationId, organizationId));
        assert.equal(after.length, before.length + (fixture.valid ? 1 : 0));
        if (fixture.valid) {
          const receipt = after.find(row => !before.some(previous => previous.id === row.id))!;
          assert.equal(receipt.checksumSha256, createHash("sha256").update(fixture.bytes).digest("hex"));
          const object = await storage.getPrivateDocumentAttachment(receipt.storageKey);
          assert.ok(object?.statusCode === 200);
          assert.ok(Buffer.from(await new Response(object.stream).arrayBuffer()).equals(fixture.bytes));
        }
        const blob = await upload(supporting, undefined, fixture);
        const directResult = supporting
          ? await actions().finalizeSupportingApplicationDocumentsUploadAction({ applicationId, label: "Synthetic internal files", blobs: [blob] })
          : await actions().finalizeAgentDocumentUploadToRequestRowAction({ applicationId, rowId, blob });
        assert.equal(directResult.error === null, fixture.valid, `direct ${fixture.name}`);
        await readback(blob, fixture.valid ? "committed" : "abandoned", fixture.bytes);
      }
    }

    const abandoned = await upload();
    for (const denied of [
      { ...owner, applicationId: randomUUID() },
      { ...owner, organizationId: randomUUID() },
      { ...owner, actorKey: `internal_user:${randomUUID()}` },
    ]) {
      await storage.deletePrivatePublicSubmissionDocument({
        attemptId: abandoned.attemptId,
        owner: denied,
      });
      await readback(abandoned, "pending");
    }
    await storage.deletePrivatePublicSubmissionDocument({
      attemptId: abandoned.attemptId,
      owner,
    });
    await readback(abandoned, "abandoned");
    assert.ok(
      (
        await actions().finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: abandoned,
        })
      ).error,
    );

    const committed = await upload();
    assert.ok(
      (
        await actions(
          db,
          0,
          true,
        ).finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: committed,
        })
      ).error,
    );
    await readback(committed, "committed");
    assert.equal(
      (
        await actions().finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: committed,
        })
      ).error,
      null,
    );
    await actions().cleanupApplicationDocumentDirectUploadsAction({
      applicationId,
      blobs: [committed],
    });
    await readback(committed, "committed");

    const first = await upload(true);
    const second = await upload(true, first.supportingRowId);
    assert.ok(
      (
        await actions(db, 2).finalizeSupportingApplicationDocumentsUploadAction(
          {
            applicationId,
            label: "Synthetic internal files",
            blobs: [first, second],
          },
        )
      ).error,
    );
    await readback(first, "committed");
    await readback(second, "abandoned");
    assert.equal(
      (
        await actions().finalizeSupportingApplicationDocumentsUploadAction({
          applicationId,
          label: "Synthetic internal files",
          blobs: [first],
        })
      ).error,
      null,
    );
    const group = await rows.getDocumentRequestRowById({
      organizationId,
      rowId: first.supportingRowId!,
    });
    assert.equal(group?.status, "active");
    assert.equal(group?.source, "supporting_other");
    assert.equal(group?.publicSubmissionSessionId, null);
    await readback(first, "committed");

    // Pin the winner's real transaction open; observe the other independent
    // actor blocked on it before committing. No timing-based winner assumption.
    for (const winner of ["commit", "abandon", "finalize-retry"] as const) {
      const blob = await upload();
      const session = await pinned();
      let loser: Promise<unknown> | undefined;
      try {
        if (winner === "abandon") {
          assert.equal(
            await attempts.abandonDocumentUploadAttempt(
              blob.attemptId,
              owner,
              session.database,
            ),
            blob.pathname,
          );
          loser = actions().finalizeAgentDocumentUploadToRequestRowAction({
            applicationId,
            rowId,
            blob,
          });
        } else {
          assert.equal(
            (
              await actions(
                session.database,
              ).finalizeAgentDocumentUploadToRequestRowAction({
                applicationId,
                rowId,
                blob,
              })
            ).error,
            null,
          );
          loser =
            winner === "commit"
              ? actions().cleanupApplicationDocumentDirectUploadsAction({
                  applicationId,
                  blobs: [blob],
                })
              : actions().finalizeAgentDocumentUploadToRequestRowAction({
                  applicationId,
                  rowId,
                  blob,
                });
        }
        await blockedBy(session.client, session.pid);
        await session.client.query("commit");
        await loser;
        if (winner === "abandon")
          await storage.deletePrivatePublicSubmissionDocument({
            attemptId: blob.attemptId,
            owner,
          });
        await readback(blob, winner === "abandon" ? "abandoned" : "committed");
        console.log(
          JSON.stringify({ concurrencyWinner: winner, barrierObserved: true }),
        );
      } finally {
        await close(session);
        await loser?.catch(() => {});
      }
    }

    // Exercise the actual cleanup primitive with lost SQL/provider responses.
    const uncertain = await upload();
    await assert.rejects(
      faultStorage({
        deleteBlob: async (key, options) => {
          await del(key, options);
          throw new Error("Synthetic delete acknowledgment loss");
        },
      }).deletePrivatePublicSubmissionDocument({
        attemptId: uncertain.attemptId,
        owner,
      }),
    );
    assert.ok(
      (
        await actions().finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: uncertain,
        })
      ).error,
    );
    await readback(uncertain, "abandoned");

    const uncertainSql = await upload();
    let providerCalls = 0;
    await assert.rejects(
      faultStorage({
        abandon: async (...args) => {
          await attempts.abandonDocumentUploadAttempt(...args);
          throw new Error("Synthetic SQL acknowledgment loss");
        },
        deleteBlob: async (...args) => {
          providerCalls++;
          await del(...args);
        },
      }).deletePrivatePublicSubmissionDocument({
        attemptId: uncertainSql.attemptId,
        owner,
      }),
    );
    assert.equal(providerCalls, 0);
    assert.equal(
      (await storage.getPrivateDocumentAttachment(uncertainSql.pathname))
        ?.statusCode,
      200,
    );
    assert.equal(
      (
        await attempts.getOwnedDocumentUploadAttempt(
          uncertainSql.attemptId,
          owner,
        )
      )?.status,
      "abandoned",
    );
    await storage.deletePrivatePublicSubmissionDocument({
      attemptId: uncertainSql.attemptId,
      owner,
    });
    await readback(uncertainSql, "abandoned");

    // An issued client token can PUT late, but cannot resurrect finalization.
    await put(uncertain.pathname, bytes, {
      token: token(),
      access: "private",
      contentType: "application/pdf",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    assert.ok(
      (
        await actions().finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: uncertain,
        })
      ).error,
    );
    await readback(uncertain, "abandoned");

    // Real prior-version persisted shape: no attempt, historical key namespace,
    // nullable checksum/version, ordinary existing receipt.
    await put(legacyKey, bytes, {
      token: token(),
      access: "private",
      contentType: "application/pdf",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    const [legacy] = await db
      .insert(schema.publicSubmissionDocuments)
      .values({
        organizationId,
        applicationId,
        documentRequestRowId: rowId,
        requirementKey: "synthetic_request",
        documentType: "Synthetic request",
        safeDisplayFilename: "synthetic.pdf",
        mimeType: "application/pdf",
        sizeBytes: bytes.length,
        storageProvider: "vercel_blob",
        storageKey: legacyKey,
        status: "uploaded",
        uploadedByType: "internal_user",
        uploadedByUserId: userId,
        uploadedAt: new Date(),
      })
      .returning();
    assert.equal(legacy.checksumSha256, null);
    assert.equal(legacy.storageVersion, null);
    await actions().cleanupApplicationDocumentDirectUploadsAction({
      applicationId,
      blobs: [{ ...committed, attemptId: randomUUID(), pathname: legacyKey }],
    });
    const legacyObject = await storage.getPrivateDocumentAttachment(legacyKey);
    assert.ok(legacyObject?.statusCode === 200);
    assert.ok(
      Buffer.from(await new Response(legacyObject.stream).arrayBuffer()).equals(
        bytes,
      ),
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.id, legacy.id))
      ).length,
      1,
    );

    // The exported FormData path retains per-file commitment and stable group retry.
    const form = new FormData();
    form.set("applicationId", applicationId);
    form.set("label", "Synthetic internal files");
    for (let index = 0; index < 2; index++) {
      form.append(
        "files",
        new File([bytes], "synthetic.pdf", { type: "application/pdf" }),
      );
      form.set(`uploadId_${index}`, randomUUID());
    }
    assert.equal(
      (await actions().uploadSupportingApplicationDocumentsAction(form)).error,
      null,
    );
    const beforeRetry = await db
      .select()
      .from(schema.publicSubmissionDocuments)
      .where(
        eq(schema.publicSubmissionDocuments.organizationId, organizationId),
      );
    assert.equal(
      (await actions().uploadSupportingApplicationDocumentsAction(form)).error,
      null,
    );
    const afterRetry = await db
      .select()
      .from(schema.publicSubmissionDocuments)
      .where(
        eq(schema.publicSubmissionDocuments.organizationId, organizationId),
      );
    assert.equal(afterRetry.length, beforeRetry.length);

    // 740 canonical finalization uses the same terminal attempt/Blob protection.
    await db.update(schema.applications).set({ draftData: { documentRequestOwnershipVersion: 1 } })
      .where(eq(schema.applications.id, applicationId));
    canonicalDocumentOwnership = true;
    const canonical = await upload();
    assert.ok((await actions(db, 0, true).finalizeAgentDocumentUploadToRequestRowAction({ applicationId, rowId, blob: canonical })).error);
    await readback(canonical, "committed");
    assert.equal((await actions().finalizeAgentDocumentUploadToRequestRowAction({ applicationId, rowId, blob: canonical })).error, null);
    await actions().cleanupApplicationDocumentDirectUploadsAction({ applicationId, blobs: [canonical] });
    await readback(canonical, "committed");
    const canonicalReceipt = await attempts.getCommittedUploadDocument(canonical.attemptId);
    assert.equal(canonicalReceipt?.documentRequestRowId, rowId);
    assert.equal(canonicalReceipt?.publicSubmissionSessionId, null);
    console.log("740 canonical receipt and private Blob survive committed response loss, retry and cleanup.");
    console.log(
      "Core upload safety action/SQL/Blob proof passed; real auth/browser/public cohort proof remains separate.",
    );
  } finally {
    // Independently discover every attempt by this synthetic organization's run
    // marker, including objects with no receipt and writes whose response was lost.
    const owned = await db
      .select()
      .from(schema.documentUploadAttempts)
      .where(eq(schema.documentUploadAttempts.organizationId, organizationId));
    const keys = owned.map((attempt) => {
      assert.equal(
        attempt.storageKey,
        `${attempts.DOCUMENT_UPLOAD_ATTEMPT_PREFIX}${attempt.id}`,
      );
      return attempt.storageKey;
    });
    keys.push(legacyKey); // Predeclared from the synthetic Application, even if PUT acknowledgment was lost.
    await db
      .delete(schema.publicSubmissionDocuments)
      .where(
        eq(schema.publicSubmissionDocuments.organizationId, organizationId),
      );
    for (const key of keys) {
      await del(key, { token: token() });
      assert.equal(await storage.getPrivateDocumentAttachment(key), null);
      const residue = await list({ token: token(), prefix: key, limit: 2 });
      assert.equal(residue.blobs.length, 0);
    }
    await db
      .delete(schema.documentUploadAttempts)
      .where(eq(schema.documentUploadAttempts.organizationId, organizationId));
    await db
      .delete(schema.applications)
      .where(eq(schema.applications.organizationId, organizationId));
    await db
      .delete(schema.organizations)
      .where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const residue = await db.execute(sql`select
      (select count(*) from document_upload_attempts where organization_id = ${organizationId}) +
      (select count(*) from public_submission_documents where organization_id = ${organizationId}) +
      (select count(*) from organizations where id = ${organizationId}) as count`);
    assert.equal(Number(residue.rows[0]?.count), 0);
    console.log(
      JSON.stringify({
        runId,
        syntheticDatabaseResidue: 0,
        syntheticBlobResidue: 0,
      }),
    );
  }
}

main().catch((error) => {
  // Driver errors can embed SQL parameter values. Never dump provider/DB errors.
  console.error(
    "Upload safety integration failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "See scoped assertions; raw provider/database error withheld.",
  );
  process.exitCode = 1;
});
