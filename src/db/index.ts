import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { lockinPool?: Pool };

function createPool() {
  // pg tratta già "require" come "verify-full", ma avvisa a ogni avvio. Scriverlo per esteso tiene puliti i log.
  const connectionString = process.env.DATABASE_URL?.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)\b/, "$1verify-full");
  const pool = new Pool({ connectionString, max: 5 });
  if (process.env.VERCEL) attachDatabasePool(pool);
  return pool;
}

const pool = (globalForDb.lockinPool ??= createPool());

export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export * from "./schema";
