import "server-only";
import { db } from "@/db";
import { auditLog } from "@/db/schema";

/** Every admin write records an audit row. No auth in this demo, so user is null. */
export async function writeAudit(
  action: string,
  entity: string,
  entityId: string | number | null,
  before: unknown,
  after: unknown,
): Promise<void> {
  await db.insert(auditLog).values({
    userId: null,
    action,
    entity,
    entityId: entityId === null ? null : String(entityId),
    before: (before ?? null) as never,
    after: (after ?? null) as never,
  });
}
