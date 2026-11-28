import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { del, get, list, put } from "@vercel/blob";
import sharp from "sharp";
import { getDb } from "@/db/client";
import * as documents from "@/modules/merchants/documents";
import * as access from "@/modules/merchants/access";
import * as intake from "@/modules/opportunities/intake";
import * as attempts from "@/modules/online-forms/document-upload-attempts";
import * as storage from "@/modules/online-forms/document-storage";
import { getApplicationDocumentDownloadFile } from "@/modules/online-forms/document-downloads";
import { listMerchantRowsForAppContext } from "@/modules/merchants/queries";
import type { AppContext } from "@/lib/visibility";
import { verifyDocumentUploadIntegrationTarget } from "./document-upload-integration-target";

config({ path: ".env.local", quiet: true });
const org = randomUUID(),
  otherOrg = randomUUID(),
  merchant = randomUUID(),
  second = randomUUID(),
  application = randomUUID();
const people = Object.fromEntries(
  ["admin", "owner", "assignee", "legacy", "outsider", "disabled", "cross"].map(
    (key) => [key, randomUUID()],
  ),
);
const actor = (name = "owner", organizationId = org) => ({
  organizationId,
  userId: people[name],
});
const context = (name: string, organizationId = org) =>
  ({
    user: {
      id: people[name],
      email: "synthetic@example.test",
      name: `821 ${name}`,
    },
    organization: { id: organizationId },
    membership: {
      role: name === "admin" ? "admin" : "standard",
      status: "active",
    },
  }) as AppContext;
const bytes = Buffer.from("%PDF-1.4\n% 821 synthetic document\n%%EOF\n");
const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
const input = () => ({
  requestId: randomUUID(),
  filename: "821-synthetic.pdf",
  sizeBytes: bytes.length,
  checksumSha256,
});
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const dialect = new PgDialect();

// Execute actual production modules; replace only transport failure boundaries.
function faultStorage(deleteBlob: typeof del) {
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
        if (name === "@vercel/blob") return { get, put, del: deleteBlob };
        if (name === "./document-upload-attempts") return attempts;
        throw new Error(`Unexpected storage dependency: ${name}`);
      },
    },
  );
  return output as typeof storage;
}
function faultDocuments(
  execute: (query: SQL) => Promise<unknown>,
  storageModule = storage,
) {
  const output = {};
  runInNewContext(
    ts.transpileModule(readFileSync("modules/merchants/documents.ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports: output,
      require: (name: string) => {
        if (name === "server-only") return {};
        if (name === "drizzle-orm") return { sql };
        if (name === "@/db/client")
          return {
            getDb: () =>
              new Proxy(getDb(), {
                get(target, property) {
                  return property === "execute"
                    ? execute
                    : Reflect.get(target, property);
                },
              }),
          };
        if (name === "./access") return access;
        if (name === "@/modules/opportunities/intake") return intake;
        if (name === "@/modules/online-forms/document-upload-attempts")
          return attempts;
        if (name === "@/modules/online-forms/document-storage")
          return storageModule;
        throw new Error(`Unexpected module: ${name}`);
      },
    },
  );
  return output as typeof documents;
}

async function main() {
  const identity = await verifyDocumentUploadIntegrationTarget();
  const client = await pool.connect();
  let fixtures = false;
  try {
    assert.deepEqual(
      (
        await client.query(
          "select current_database() database,current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch",
        )
      ).rows[0],
      identity.database,
    );
    const hash = createHash("sha256")
      .update(readFileSync("db/migrations/0070_merchant_documents.sql"))
      .digest("hex");
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from drizzle.__drizzle_migrations where hash=$1",
          [hash],
        )
      ).rows[0].n,
      1,
    );
    await client.query(
      "insert into organizations(id,name,slug) values($1,'821 synthetic',$2),($3,'821 synthetic other',$4)",
      [org, `821-${org}`, otherOrg, `821-${otherOrg}`],
    );
    fixtures = true;
    for (const [name, id] of Object.entries(people)) {
      await client.query("insert into users(id,email,name) values($1,$2,$3)", [
        id,
        `821-${id}@example.test`,
        `821 ${name}`,
      ]);
      await client.query(
        "insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,$4)",
        [
          name === "cross" ? otherOrg : org,
          id,
          ["admin", "cross"].includes(name) ? "admin" : "standard",
          name === "disabled" ? "disabled" : "active",
        ],
      );
    }
    await client.query(
      "insert into merchants(id,organization_id,legal_name,owner_user_id,assignee_user_id) values($1,$2,'821 synthetic Merchant',$3,$4),($5,$2,'821 second',$3,$4)",
      [merchant, org, people.owner, people.assignee, second],
    );
    await client.query(
      "insert into applications(id,organization_id,merchant_id,created_by_user_id,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$4,$4)",
      [application, org, merchant, people.legacy],
    );
    const appBefore = (
      await client.query("select * from applications where id=$1", [
        application,
      ])
    ).rows;
    const opsBefore = (
      await client.query(
        "select operational_revision,status,waiting_on,mid from merchants where id=$1",
        [merchant],
      )
    ).rows;
    const upload = async (name = "owner") => {
      const request = input();
      const prepared = await documents.prepareMerchantUpload(
        actor(name),
        merchant,
        request,
      );
      assert.equal(prepared.state, "upload");
      if (prepared.state !== "upload") throw new Error("No upload");
      assert.deepEqual(
        await documents.prepareMerchantUpload(actor(name), merchant, request),
        prepared,
      );
      await put(prepared.pathname, bytes, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/pdf",
        token: storage.getBlobReadWriteToken(),
      });
      return { request, ...prepared };
    };
    for (const name of ["legacy", "outsider", "disabled", "cross"])
      assert.equal(
        (await documents.prepareMerchantUpload(actor(name), merchant, input()))
          .state,
        "denied",
        name,
      );
    assert.equal(
      (
        await documents.prepareMerchantUpload(
          actor("cross", otherOrg),
          merchant,
          input(),
        )
      ).state,
      "denied",
    );
    const uploaded = await upload();
    assert.equal(
      await documents.merchantUploadAttempt(
        actor(),
        second,
        uploaded.attemptId,
      ),
      null,
    );
    assert.equal(
      await documents.merchantUploadAttempt(
        actor("assignee"),
        merchant,
        uploaded.attemptId,
      ),
      null,
    );
    assert.equal(
      (await documents.prepareMerchantUpload(actor(), second, uploaded.request))
        .state,
      "invalid",
    );
    assert.equal(
      (
        await documents.prepareMerchantUpload(actor(), merchant, {
          ...uploaded.request,
          checksumSha256: "a".repeat(64),
        })
      ).state,
      "invalid",
    );
    assert.equal(
      (
        await documents.finishMerchantUpload(
          actor("assignee"),
          merchant,
          uploaded.attemptId,
        )
      ).state,
      "denied",
    );
    const saved = await documents.finishMerchantUpload(
      actor(),
      merchant,
      uploaded.attemptId,
    );
    assert.equal(saved.state, "saved");
    const savedRow = (
      await client.query(
        "select * from public_submission_documents where id=$1",
        [uploaded.attemptId],
      )
    ).rows[0];
    assert.equal(savedRow.merchant_id, merchant);
    assert.equal(savedRow.application_id, null);
    assert.equal(savedRow.public_submission_session_id, null);
    assert.equal(savedRow.uploaded_by_user_id, people.owner);
    const freshness = (
      await client.query("select updated_at from merchants where id=$1", [
        merchant,
      ])
    ).rows;
    assert.deepEqual(
      await documents.finishMerchantUpload(
        actor(),
        merchant,
        uploaded.attemptId,
      ),
      saved,
    );
    assert.deepEqual(
      await documents.cancelMerchantUpload(actor(), merchant, uploaded.request),
      saved,
    );
    assert.deepEqual(
      (
        await client.query("select updated_at from merchants where id=$1", [
          merchant,
        ])
      ).rows,
      freshness,
    );
    for (const name of ["admin", "owner", "assignee", "legacy"])
      assert.equal(
        (await documents.readMerchantDocuments(actor(name), merchant)).length,
        1,
        name,
      );
    for (const name of ["outsider", "disabled", "cross"]) {
      assert.deepEqual(
        await documents.readMerchantDocuments(actor(name), merchant),
        [],
      );
      assert.equal(
        await documents.readMerchantDocumentFile(
          actor(name),
          merchant,
          uploaded.attemptId,
        ),
        null,
      );
    }
    assert.equal(
      await documents.readMerchantDocumentFile(
        actor(),
        second,
        uploaded.attemptId,
      ),
      null,
    );
    assert.equal(
      await getApplicationDocumentDownloadFile({
        appContext: context("admin"),
        applicationId: application,
        fileId: uploaded.attemptId,
      }),
      null,
    );
    const safe = JSON.stringify(
      await documents.readMerchantDocuments(actor(), merchant),
    );
    assert.ok(
      !safe.includes(uploaded.pathname) &&
        !safe.includes(checksumSha256) &&
        !safe.includes("blob.vercel-storage"),
    );
    for (const name of ["admin", "assignee"]) {
      const u = await upload(name);
      assert.equal(
        (
          await documents.finishMerchantUpload(
            actor(name),
            merchant,
            u.attemptId,
          )
        ).state,
        "saved",
      );
    }
    // External PUT succeeded; actual writer runs, then transaction rollback discards it.
    const rollback = await upload();
    let rollbackHit = false;
    const failed = faultDocuments(async (q) => {
      const query = dialect.sqlToQuery(q);
      if (query.sql.includes("insert into public_submission_documents")) {
        rollbackHit = true;
        await client.query("begin");
        try {
          await client.query(query.sql, query.params);
        } finally {
          await client.query("rollback");
        }
        throw new Error("Synthetic precommit rollback");
      }
      return getDb().execute(q);
    });
    assert.equal(
      (await failed.finishMerchantUpload(actor(), merchant, rollback.attemptId))
        .state,
      "unconfirmed",
    );
    assert.ok(rollbackHit);
    assert.equal(
      (
        await client.query(
          "select status from document_upload_attempts where id=$1",
          [rollback.attemptId],
        )
      ).rows[0].status,
      "pending",
    );
    const retained = await storage.getPrivateDocumentAttachment(
      rollback.pathname,
    );
    assert.ok(retained);
    await retained.stream?.cancel();
    assert.equal(
      (
        await documents.finishMerchantUpload(
          actor(),
          merchant,
          rollback.attemptId,
        )
      ).state,
      "saved",
    );
    // Real commit completed; only acknowledgement is lost. Receipt reconciles to saved.
    const lost = await upload();
    let lostHit = false;
    const lossy = faultDocuments(async (q) => {
      const result = await getDb().execute(q);
      if (
        dialect
          .sqlToQuery(q)
          .sql.includes("insert into public_submission_documents")
      ) {
        lostHit = true;
        throw new Error("Synthetic lost acknowledgement");
      }
      return result;
    });
    assert.equal(
      (await lossy.finishMerchantUpload(actor(), merchant, lost.attemptId))
        .state,
      "saved",
    );
    assert.ok(lostHit);
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from public_submission_documents where id=$1",
          [lost.attemptId],
        )
      ).rows[0].n,
      1,
    );
    const cancel = await upload();
    assert.equal(
      (await documents.cancelMerchantUpload(actor(), merchant, cancel.request))
        .state,
      "canceled",
    );
    assert.equal(
      await storage.getPrivateDocumentAttachment(cancel.pathname),
      null,
    );
    assert.equal(
      (
        await documents.finishMerchantUpload(
          actor(),
          merchant,
          cancel.attemptId,
        )
      ).state,
      "canceled",
    );
    assert.equal(
      (await documents.prepareMerchantUpload(actor(), merchant, cancel.request))
        .state,
      "canceled",
    );
    // Failed external cleanup must not let Check/reload forget the request.
    // The actual storage module durably abandons; only its provider del transport fails.
    for (const mode of ["before-delete", "lost-delete-ack"] as const) {
      const orphan = await upload();
      let deletionCalls = 0;
      const failingStorage = faultStorage(async (...args) => {
        deletionCalls++;
        if (mode === "lost-delete-ack") await del(...args);
        throw new Error("Synthetic provider deletion failure");
      });
      const cleanupFailure = faultDocuments(
        (q) => getDb().execute(q),
        failingStorage,
      );
      assert.equal(
        (
          await cleanupFailure.cancelMerchantUpload(
            actor(),
            merchant,
            orphan.request,
          )
        ).state,
        "unconfirmed",
      );
      assert.equal(
        (
          await client.query(
            "select status from document_upload_attempts where id=$1",
            [orphan.attemptId],
          )
        ).rows[0].status,
        "abandoned",
      );
      assert.equal(
        (
          await cleanupFailure.prepareMerchantUpload(
            actor(),
            merchant,
            orphan.request,
          )
        ).state,
        "unconfirmed",
        "Check must preserve request while cleanup is uncertain",
      );
      assert.equal(deletionCalls, 2);
      const remainingBlob = await storage.getPrivateDocumentAttachment(
        orphan.pathname,
      );
      assert.equal(!!remainingBlob, mode === "before-delete");
      await remainingBlob?.stream?.cancel();
      assert.equal(
        (
          await documents.prepareMerchantUpload(
            actor(),
            merchant,
            orphan.request,
          )
        ).state,
        "canceled",
      );
      assert.equal(
        await storage.getPrivateDocumentAttachment(orphan.pathname),
        null,
      );
      // A still-valid pre-cancel token can finish later. Actual finish cleans it.
      await put(orphan.pathname, bytes, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/pdf",
        token: storage.getBlobReadWriteToken(),
      });
      assert.equal(
        (
          await cleanupFailure.finishMerchantUpload(
            actor(),
            merchant,
            orphan.attemptId,
          )
        ).state,
        "unconfirmed",
      );
      assert.equal(
        (
          await documents.finishMerchantUpload(
            actor(),
            merchant,
            orphan.attemptId,
          )
        ).state,
        "canceled",
      );
      assert.equal(
        await storage.getPrivateDocumentAttachment(orphan.pathname),
        null,
      );
      assert.equal(
        (
          await client.query(
            "select count(*)::int n from public_submission_documents where id=$1",
            [orphan.attemptId],
          )
        ).rows[0].n,
        0,
      );
      // Existing committed receipts remain protected even through the faulted primitive.
      const callsBeforeCommitted = deletionCalls;
      await failingStorage.deletePrivatePublicSubmissionDocument({
        attemptId: uploaded.attemptId,
        owner: {
          ...actor(),
          applicationId: null,
          merchantId: merchant,
          actorKey: `internal_user:${people.owner}`,
        },
      });
      assert.equal(deletionCalls, callsBeforeCommitted);
      assert.equal(
        (
          await cleanupFailure.cancelMerchantUpload(
            actor(),
            merchant,
            uploaded.request,
          )
        ).state,
        "saved",
      );
      const committedBlob = await storage.getPrivateDocumentAttachment(
        uploaded.pathname,
      );
      assert.ok(committedBlob);
      await committedBlob.stream?.cancel();
    }
    console.log(
      "821 cleanup regression: failed delete / lost delete acknowledgement → Check retains request → retry clears Blob; late PUT → finish cleanup; committed receipt protected.",
    );
    const revoke = await upload("assignee");
    await client.query(
      "update merchants set assignee_user_id=null where id=$1",
      [merchant],
    );
    assert.equal(
      await documents.merchantUploadAttempt(
        actor("assignee"),
        merchant,
        revoke.attemptId,
      ),
      null,
    );
    assert.equal(
      (
        await documents.finishMerchantUpload(
          actor("assignee"),
          merchant,
          revoke.attemptId,
        )
      ).state,
      "denied",
    );
    assert.equal(
      (
        await client.query(
          "select status from document_upload_attempts where id=$1",
          [revoke.attemptId],
        )
      ).rows[0].status,
      "pending",
    );
    assert.deepEqual(
      (
        await client.query("select * from applications where id=$1", [
          application,
        ])
      ).rows,
      appBefore,
    );
    assert.deepEqual(
      (
        await client.query(
          "select operational_revision,status,waiting_on,mid from merchants where id=$1",
          [merchant],
        )
      ).rows,
      opsBefore,
    );
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from merchant_operational_history where merchant_id=$1",
          [merchant],
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (await listMerchantRowsForAppContext(context("legacy"))).find(
        (r) => r.id === merchant,
      )?.originalApplicationId,
      application,
    );
    assert.equal(
      (await listMerchantRowsForAppContext(context("owner"))).find(
        (r) => r.id === merchant,
      )?.originalApplicationId,
      null,
    );
    const beforeDelete = await documents.readMerchantDocuments(
      actor(),
      merchant,
    );
    await client.query("delete from applications where id=$1", [application]);
    assert.deepEqual(
      await documents.readMerchantDocuments(actor(), merchant),
      beforeDelete,
    );
    assert.deepEqual(
      await documents.readMerchantDocuments(actor("legacy"), merchant),
      [],
    );
    console.log(
      "821 actual prepare/finalize/list/download services: owner/assignee/admin; denied/cross-source/org; private Blob + DB rollback/retry and committed acknowledgement loss; cancel; revocation; Application isolation/durability passed.",
    );
  } finally {
    if (fixtures) {
      const keys = (
        await client.query(
          "select storage_key from document_upload_attempts where organization_id=$1",
          [org],
        )
      ).rows.map((r) => r.storage_key as string);
      await client.query(
        "delete from public_submission_documents where organization_id=$1",
        [org],
      );
      for (const key of keys) {
        await del(key, { token: storage.getBlobReadWriteToken() });
        assert.equal(
          (
            await list({
              prefix: key,
              limit: 2,
              token: storage.getBlobReadWriteToken(),
            })
          ).blobs.length,
          0,
        );
      }
      await client.query(
        "delete from document_upload_attempts where organization_id=$1",
        [org],
      );
      await client.query("delete from applications where organization_id=$1", [
        org,
      ]);
      await client.query("delete from merchants where organization_id=$1", [
        org,
      ]);
      await client.query(
        "delete from organization_memberships where organization_id=any($1::uuid[])",
        [[org, otherOrg]],
      );
      await client.query("delete from organizations where id=any($1::uuid[])", [
        [org, otherOrg],
      ]);
      await client.query("delete from users where id=any($1::uuid[])", [
        Object.values(people),
      ]);
      for (const table of [
        "public_submission_documents",
        "document_upload_attempts",
        "applications",
        "merchants",
      ])
        assert.equal(
          (
            await client.query(
              `select count(*)::int n from ${table} where organization_id=$1`,
              [org],
            )
          ).rows[0].n,
          0,
        );
      console.log("821 synthetic Database/Blob residue: zero");
    }
    client.release();
    await pool.end();
  }
}
main().catch((error) => {
  console.error(
    "Merchant documents integration failed:",
    error instanceof assert.AssertionError
      ? error.message
      : error instanceof Error
        ? error.name
        : "unknown",
  );
  if (error instanceof Error)
    console.error(
      error.stack
        ?.split("\n")
        .filter((line) => line.trim().startsWith("at "))
        .slice(0, 5)
        .join("\n"),
    );
  process.exitCode = 1;
});
