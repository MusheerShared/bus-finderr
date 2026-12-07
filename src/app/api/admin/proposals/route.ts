import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { proposals } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { adminError } from "../shared";
import { readJson } from "../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Create = z.object({
  type: z.enum([
    "add_stop",
    "move_stop",
    "add_route_stop",
    "increase_frequency",
    "new_route",
    "note",
  ]),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  payload: z.record(z.string(), z.unknown()).nullable().optional(),
  evidence: z.record(z.string(), z.unknown()).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const status = new URL(request.url).searchParams.get("status");
    const rows = await db
      .select()
      .from(proposals)
      .where(
        status
          ? eq(
              proposals.status,
              status as
                | "draft"
                | "submitted"
                | "approved"
                | "rejected"
                | "applied",
            )
          : undefined,
      )
      .orderBy(desc(proposals.createdAt))
      .limit(200);
    return NextResponse.json({ proposals: rows });
  } catch (error) {
    return adminError(error);
  }
}

export async function POST(request: Request) {
  const parsed = await readJson(request, Create);
  if ("error" in parsed) return parsed.error;
  try {
    const [row] = await db
      .insert(proposals)
      .values({
        type: parsed.data.type,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        payload: (parsed.data.payload ?? null) as never,
        evidence: (parsed.data.evidence ?? null) as never,
        status: "draft",
      })
      .returning();
    await writeAudit("create", "proposal", row.id, null, row);
    return NextResponse.json({ proposal: row }, { status: 201 });
  } catch (error) {
    return adminError(error);
  }
}
