import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/** Server-only Drizzle client. Connection string is never exposed to the browser. */
const globalForDb = globalThis as unknown as { __mangaluruPool?: Pool };

const pool =
  globalForDb.__mangaluruPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl:
      process.env.DATABASE_SSL === "true"
        ? {
            rejectUnauthorized:
              process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
          }
        : undefined,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") globalForDb.__mangaluruPool = pool;

export const db = drizzle(pool, { schema });
export { schema };
