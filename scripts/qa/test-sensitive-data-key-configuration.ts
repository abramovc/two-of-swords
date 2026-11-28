import assert from "node:assert/strict";
import {
  decryptSensitiveJsonPayload,
  encryptSensitiveJsonPayload,
  SENSITIVE_DATA_KEY_ID,
  SENSITIVE_DATA_ENCRYPTION_VERSION,
} from "@/modules/online-forms/sensitive-data";

const canonical = process.env.FORM_SENSITIVE_DATA_KEY;
const legacy = process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY;
try {
  delete process.env.FORM_SENSITIVE_DATA_KEY;
  process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY = Buffer.alloc(32, 7).toString("base64");
  const payload = { synthetic: "configuration compatibility" };
  const old = encryptSensitiveJsonPayload(payload);
  assert.equal(old.encryptionKeyId, SENSITIVE_DATA_KEY_ID);
  assert.equal(old.encryptionVersion, SENSITIVE_DATA_ENCRYPTION_VERSION);

  process.env.FORM_SENSITIVE_DATA_KEY = Buffer.alloc(32, 7).toString("hex");
  process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY = Buffer.alloc(32, 8).toString("base64");
  assert.deepEqual(decryptSensitiveJsonPayload(old.encryptedPayload), payload);
  const current = encryptSensitiveJsonPayload(payload);
  delete process.env.FORM_SENSITIVE_DATA_KEY;
  assert.throws(() => decryptSensitiveJsonPayload(current.encryptedPayload));
  process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY = Buffer.alloc(32, 7).toString("base64");
  assert.deepEqual(decryptSensitiveJsonPayload(current.encryptedPayload), payload);

  process.env.FORM_SENSITIVE_DATA_KEY = "";
  assert.throws(() => encryptSensitiveJsonPayload(payload), /FORM_SENSITIVE_DATA_KEY is required/);
  process.env.FORM_SENSITIVE_DATA_KEY = "invalid";
  assert.throws(() => encryptSensitiveJsonPayload(payload), /32-byte key/);
  delete process.env.FORM_SENSITIVE_DATA_KEY;
  delete process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY;
  assert.throws(() => encryptSensitiveJsonPayload(payload), /FORM_SENSITIVE_DATA_KEY is required/);
  console.log("Sensitive key configuration: canonical precedence, legacy ciphertext compatibility and fail-closed configuration passed.");
} finally {
  if (canonical === undefined) delete process.env.FORM_SENSITIVE_DATA_KEY;
  else process.env.FORM_SENSITIVE_DATA_KEY = canonical;
  if (legacy === undefined) delete process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY;
  else process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY = legacy;
}
