import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "@/db/schema";

function createDbClient() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set.");
  }

  return drizzle(neon(databaseUrl), { schema });
}

let dbClient: ReturnType<typeof createDbClient> | null = null;

export function getDb() {
  dbClient ??= createDbClient();

  return dbClient;
}
