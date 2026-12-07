import { asc, like } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { stops } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { recomputeCoverage } from "@/lib/hex";
import { adminError } from "../shared";
import { readJson } from "../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LatLng = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);
const CreateStop = z.object({
  name: z.string().min(1).max(200),
  latLng: LatLng.nullable().optional(),
  needsReview: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const query = url.searchParams.get("q")?.trim();
    const rows = await db
      .select()
      .from(stops)
      .where(query ? like(stops.name, `%${query}%`) : undefined)
      .orderBy(asc(stops.name))
      .limit(200);
    return NextResponse.json({ stops: rows });
  } catch (error) {
    return adminError(error);
  }
}

export async function POST(request: Request) {
  const parsed = await readJson(request, CreateStop);
  if ("error" in parsed) return parsed.error;
  try {
    const [row] = await db
      .insert(stops)
      .values({
        name: parsed.data.name,
        lat: parsed.data.latLng?.[0] ?? null,
        lng: parsed.data.latLng?.[1] ?? null,
        needsReview: parsed.data.needsReview ?? false,
        isActive: parsed.data.isActive ?? true,
        geocodeSource: "manual",
      })
      .returning();
    await recomputeCoverage(row.id);
    await writeAudit("create", "stop", row.id, null, row);
    return NextResponse.json({ stop: row }, { status: 201 });
  } catch (error) {
    return adminError(error);
  }
}
