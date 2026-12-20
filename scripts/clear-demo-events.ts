import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { clientEvents, itineraryEvents, searchEvents } from "../src/db/schema";

await db.delete(clientEvents).where(eq(clientEvents.isDemo, true));
await db.delete(itineraryEvents).where(eq(itineraryEvents.isDemo, true));
await db.delete(searchEvents).where(eq(searchEvents.isDemo, true));
console.log(
  "Deleted all demo analytics rows (rollups left intact). Re-run db:refresh-stats.",
);
