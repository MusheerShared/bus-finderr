import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { routeStops, routes } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { adminError } from "../../shared";
import { readJson } from "../../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const PatchRoute = z.object({
  routeNo: z.string().min(1).max(20).optional(),
  peakHeadwayMin: z.number().int().positive().nullable().optional(),
  offpeakHeadwayMin: z.number().int().positive().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_request: Request, { params }: Params) {
  try {
    const id = Number((await params).id);
    const [row] = await db
      .select()
      .from(routes)
      .where(eq(routes.id, id))
      .limit(1);
    if (!row) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Route not found." } },
        { status: 404 },
      );
    }
    const ordered = await db
      .select({ seq: routeStops.seq, stopId: routeStops.stopId })
      .from(routeStops)
      .where(eq(routeStops.routeId, id));
    return NextResponse.json({
      route: row,
      stopIds: ordered.sort((a, b) => a.seq - b.seq).map((r) => r.stopId),
    });
  } catch (error) {
    return adminError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const parsed = await readJson(request, PatchRoute);
  if ("error" in parsed) return parsed.error;
  const id = Number((await params).id);
  try {
    const [before] = await db
      .select()
      .from(routes)
      .where(eq(routes.id, id))
      .limit(1);
    if (!before) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Route not found." } },
        { status: 404 },
      );
    }
    const [after] = await db
      .update(routes)
      .set({
        routeNo: parsed.data.routeNo ?? before.routeNo,
        peakHeadwayMin:
          parsed.data.peakHeadwayMin !== undefined
            ? parsed.data.peakHeadwayMin
            : before.peakHeadwayMin,
        offpeakHeadwayMin:
          parsed.data.offpeakHeadwayMin !== undefined
            ? parsed.data.offpeakHeadwayMin
            : before.offpeakHeadwayMin,
        notes:
          parsed.data.notes !== undefined ? parsed.data.notes : before.notes,
        isActive: parsed.data.isActive ?? before.isActive,
        updatedAt: new Date(),
      })
      .where(eq(routes.id, id))
      .returning();
    await writeAudit("update", "route", id, before, after);
    return NextResponse.json({ route: after });
  } catch (error) {
    return adminError(error);
  }
}
