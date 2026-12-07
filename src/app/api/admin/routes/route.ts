import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { routes } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { adminError } from "../shared";
import { readJson } from "../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateRoute = z.object({
  routeNo: z.string().min(1).max(20),
  peakHeadwayMin: z.number().int().positive().nullable().optional(),
  offpeakHeadwayMin: z.number().int().positive().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(routes)
      .orderBy(asc(routes.routeNo))
      .limit(300);
    return NextResponse.json({ routes: rows });
  } catch (error) {
    return adminError(error);
  }
}

export async function POST(request: Request) {
  const parsed = await readJson(request, CreateRoute);
  if ("error" in parsed) return parsed.error;
  try {
    const [row] = await db
      .insert(routes)
      .values({
        routeNo: parsed.data.routeNo,
        peakHeadwayMin: parsed.data.peakHeadwayMin ?? null,
        offpeakHeadwayMin: parsed.data.offpeakHeadwayMin ?? null,
        notes: parsed.data.notes ?? null,
      })
      .returning();
    await writeAudit("create", "route", row.id, null, row);
    return NextResponse.json({ route: row }, { status: 201 });
  } catch (error) {
    return adminError(error);
  }
}
