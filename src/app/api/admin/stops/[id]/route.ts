import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { routeStops, stops } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { recomputeCoverage } from "@/lib/hex";
import { adminError } from "../../shared";
import { readJson } from "../../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const PatchStop = z.object({
  name: z.string().min(1).max(200).optional(),
  latLng: z
    .tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
    .nullable()
    .optional(),
  needsReview: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_request: Request, { params }: Params) {
  try {
    const id = Number((await params).id);
    const [row] = await db
      .select()
      .from(stops)
      .where(eq(stops.id, id))
      .limit(1);
    if (!row) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Stop not found." } },
        { status: 404 },
      );
    }
    const routeNos = await db
      .select({ routeNo: routeStops.routeId })
      .from(routeStops)
      .where(eq(routeStops.stopId, id));
    return NextResponse.json({ stop: row, routeLinks: routeNos.length });
  } catch (error) {
    return adminError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const parsed = await readJson(request, PatchStop);
  if ("error" in parsed) return parsed.error;
  const id = Number((await params).id);
  try {
    const [before] = await db
      .select()
      .from(stops)
      .where(eq(stops.id, id))
      .limit(1);
    if (!before) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Stop not found." } },
        { status: 404 },
      );
    }
    const [after] = await db
      .update(stops)
      .set({
        name: parsed.data.name ?? before.name,
        lat: parsed.data.latLng
          ? parsed.data.latLng[0]
          : parsed.data.latLng === null
            ? null
            : before.lat,
        lng: parsed.data.latLng
          ? parsed.data.latLng[1]
          : parsed.data.latLng === null
            ? null
            : before.lng,
        needsReview: parsed.data.needsReview ?? before.needsReview,
        isActive: parsed.data.isActive ?? before.isActive,
        updatedAt: new Date(),
      })
      .where(eq(stops.id, id))
      .returning();
    if (parsed.data.latLng !== undefined) await recomputeCoverage(id);
    await writeAudit("update", "stop", id, before, after);
    return NextResponse.json({ stop: after });
  } catch (error) {
    return adminError(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const id = Number((await params).id);
  const force = new URL(request.url).searchParams.get("force") === "true";
  try {
    const [before] = await db
      .select()
      .from(stops)
      .where(eq(stops.id, id))
      .limit(1);
    if (!before) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Stop not found." } },
        { status: 404 },
      );
    }
    const used = await db
      .select()
      .from(routeStops)
      .where(eq(routeStops.stopId, id))
      .limit(1);
    if (used.length && !force) {
      return NextResponse.json(
        {
          error: {
            code: "in_use",
            message: "Stop is used by an active route. Use ?force=true.",
          },
        },
        { status: 409 },
      );
    }
    await db.delete(stops).where(eq(stops.id, id));
    await writeAudit("delete", "stop", id, before, null);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return adminError(error);
  }
}
