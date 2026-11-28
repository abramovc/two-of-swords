import assert from "node:assert/strict";
import { getDeveloperDocsUrl } from "../../lib/developer-docs-url";
for (const value of ["", " ", "invalid", "/docs", "http://docs.example", "javascript:alert(1)", "https://user:password@docs.example"]) {
  assert.equal(getDeveloperDocsUrl(value), undefined);
}
assert.equal(getDeveloperDocsUrl(" https://docs.example/reference "), "https://docs.example/reference");
const previous = process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL;
try {
  delete process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL;
  assert.equal(getDeveloperDocsUrl(), undefined);
  process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL = "https://docs.example/api";
  assert.equal(getDeveloperDocsUrl(), "https://docs.example/api");
} finally {
  if (previous === undefined) delete process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL;
  else process.env.NEXT_PUBLIC_DEVELOPER_DOCS_URL = previous;
}
console.log("Developer documentation URL configuration passed");
