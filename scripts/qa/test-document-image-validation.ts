import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import ts from "typescript";
import * as storage from "@/modules/online-forms/document-storage";
import { documentImageFixtures } from "./document-image-fixtures";

async function main() {
  assert.equal(sharp.format.png.input.buffer, true);
  assert.equal(sharp.format.jpeg.input.buffer, true);
  let bytes = Buffer.alloc(0);
  let mime = "image/png";
  const output = {};
  // Real complete storage validator and Sharp; only private Blob transport is synthetic.
  runInNewContext(ts.transpileModule(readFileSync("modules/online-forms/document-storage.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: output, Buffer, process: { env: { BLOB_READ_WRITE_TOKEN: "synthetic" } },
    require: (name: string) => {
      if (name === "server-only" || name === "./document-upload-attempts") return {};
      if (name === "node:crypto") return { createHash };
      if (name === "sharp") return { default: sharp };
      if (name === "@vercel/blob") return { get: async () => ({ statusCode: 200,
        blob: { size: bytes.length, contentType: mime, etag: "synthetic-version" },
        stream: new Blob([bytes]).stream() }) };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const direct = output as typeof storage;
  const fixtures = await documentImageFixtures();
  // Reproduce the decoder blind spot: APNG's malformed second frame is ignored.
  // The production validator must reject animation before relying on Sharp.
  await sharp(fixtures.find(fixture => fixture.name === "corrupt-second-frame.png")!.bytes)
    .raw().toBuffer();
  await assert.rejects(sharp(fixtures.find(fixture => fixture.name === "oversized.png")!.bytes, {
    limitInputPixels: 64_000_000,
  }).raw().toBuffer(), /pixel limit/, "oversized fixture must specifically hit the pixel gate");
  // These are signature-contract regressions, not claims of PDF/HEIC decode support.
  for (const [extension, brand] of [["heic", "heic"], ["heif", "mif1"]]) {
    const body = Buffer.alloc(24);
    body.writeUInt32BE(24); body.write("ftyp", 4); body.write(brand, 8); body.write(brand, 16);
    fixtures.push({ name: `existing.${extension}`, mime: `image/${extension}`, bytes: body, valid: true });
  }
  fixtures.push({ name: "existing.pdf", mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF"), valid: true });
  for (const fixture of fixtures) {
    bytes = fixture.bytes; mime = fixture.mime;
    const before = Buffer.from(bytes);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    const multipart = await storage.validatePublicSubmissionDocumentFile(new File([bytes], fixture.name, { type: mime }));
    const uploaded = await direct.validateDirectUploadedPrivateDocument({ storageKey: "owned/synthetic", expectedStoragePrefix: "owned/",
      originalFilename: fixture.name, expectedSizeBytes: bytes.length, expectedContentType: mime, storageVersion: "synthetic-version" });
    for (const result of [multipart, uploaded]) {
      assert.equal(result.ok, fixture.valid, fixture.name);
      if (result.ok) {
        assert.equal(result.file.checksumSha256, checksum);
        assert.equal(result.file.sizeBytes, bytes.length);
      } else assert.equal(result.error, "Upload a valid PNG or JPEG image within supported image limits.");
    }
    if (multipart.ok) assert.ok(multipart.file.body.equals(before));
    assert.ok(bytes.equals(before), "Decoder must never mutate input bytes");
  }
  console.log(`${fixtures.length} fixtures passed both real PNG/JPEG validators; direct transport synthetic, no DB/Blob writes.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
