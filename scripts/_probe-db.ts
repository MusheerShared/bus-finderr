import { Pool } from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("NO DATABASE_URL");
  process.exit(0);
}
const pool = new Pool({
  connectionString: url,
  ssl:
    process.env.DATABASE_SSL === "true"
      ? { rejectUnauthorized: false }
      : undefined,
});
try {
  const r = await pool.query(
    "select current_database() as db, version() as version",
  );
  console.log(
    "CONNECTED",
    r.rows[0].db,
    String(r.rows[0].version).slice(0, 40),
  );
} catch (e) {
  console.log(
    "FAILED",
    e instanceof Error ? e.message.slice(0, 120) : "unknown",
  );
} finally {
  await pool.end();
}
