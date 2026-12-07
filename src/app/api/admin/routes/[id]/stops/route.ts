import { eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { routeStops, stops } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { adminError } from "../../../shared";
import { readJson } from "../../../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  stopIds: z.array(z.number().int().positive()).min(2).max(100),
});

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = await readJson(request, Body);
  if ("error" in parsed) return parsed.error;
  const routeId = Number((await params).id);
  const ids = parsed.data.stopIds;

  if (new Set(ids).size !== ids.length) {
    return NextResponse.json(
      {
        error: {
          code: "invalid_request",
          message: "Duplicate stops are not allowed.",
        },
      },
      { status: 400 },
    );
  }
  try {
    const existing = await db
      .select({ id: stops.id })
      .from(stops)
      .where(inArray(stops.id, ids));
    if (existing.length !== ids.length) {
      return NextResponse.json(
        {
          error: {
            code: "invalid_request",
            message: "One or more stops do not exist.",
          },
        },
        { status: 400 },
      );
    }
    const before = await db
      .select()
      .from(routeStops)
      .where(eq(routeStops.routeId, routeId));
    await db.transaction(async (tx) => {
      await tx.delete(routeStops).where(eq(routeStops.routeId, routeId));
      await tx
        .insert(routeStops)
        .values(ids.map((stopId, seq) => ({ routeId, stopId, seq })));
    });
    await writeAudit("replace_stops", "route", routeId, before, ids);
    return NextResponse.json({ routeId, stopIds: ids });
  } catch (error) {
    return adminError(error);
  }
}
