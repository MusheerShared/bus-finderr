import { defineConfig } from "drizzle-kit";

/** drizzle-kit reads the local .env automatically; the fallback is only for `generate`. */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgres://mangaluru:mangaluru@localhost:5432/mangaluru_bus",
  },
  strict: true,
  verbose: true,
});
