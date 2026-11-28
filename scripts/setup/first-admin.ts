import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { bootstrap } from "./bootstrap";
import { verifySetupTarget } from "./target";

config({ path: ".env.local", quiet: true });
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const client = await pool.connect();
    try {
      await verifySetupTarget(client);
      const result = await bootstrap(client, {
        email: process.env.BOOTSTRAP_ADMIN_EMAIL ?? "", name: process.env.BOOTSTRAP_ADMIN_NAME ?? "",
        organizationName: process.env.BOOTSTRAP_ORGANIZATION_NAME ?? "Two of Swords",
      });
      console.log(`First administrator ${result.status}. Use the matching verified email in your Clerk instance.`);
    } finally { client.release(); }
  } finally { await pool.end(); }
}
main().catch(() => { console.error("Bootstrap stopped. Verify input, target and persisted access state before retrying."); process.exitCode=1; });
