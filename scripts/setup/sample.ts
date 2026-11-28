import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { seedSampleData } from "./sample-data";
import { verifySetupTarget } from "./target";

config({ path: ".env.local", quiet: true });
async function main() {
  if (process.env.SAMPLE_DATA_ALLOW !== "1" || !process.env.DATABASE_URL) throw new Error("Sample opt-in required.");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const client = await pool.connect();
    try {
      await verifySetupTarget(client);
      await seedSampleData(client, process.env.BOOTSTRAP_ADMIN_EMAIL ?? "");
      console.log("Synthetic sample merchants available. Repeat leaves existing samples unchanged.");
    }
    finally { client.release(); }
  } finally { await pool.end(); }
}
main().catch(()=>{console.error("Sample setup stopped; check configuration and persisted state.");process.exitCode=1;});
