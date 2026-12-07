import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditLog } from "@/db/schema";
import { adminError } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const entity = url.searchParams.get("entity");
    const action = url.searchParams.get("action");
    const rows = await db
      .select()
      .from(auditLog)
      .where(
        entity
          ? eq(auditLog.entity, entity)
          : action
            ? eq(auditLog.action, action)
            : undefined,
      )
      .orderBy(desc(auditLog.createdAt))
      .limit(200);
    return NextResponse.json({ entries: rows });
  } catch (error) {
    return adminError(error);
  }
}
