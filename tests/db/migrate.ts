import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "./env";

export default async function setup() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  await pool.query("drop schema if exists drizzle cascade; drop schema public cascade; create schema public;");
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.LOCKIN_FAKE_AI = "1";
  process.env.LOCKIN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
}
