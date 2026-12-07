import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { proposals, stops } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { recomputeCoverage } from "@/lib/hex";
import { adminError } from "../../shared";
import { readJson } from "../../validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Patch = z.object({
  status: z
    .enum(["draft", "submitted", "approved", "rejected", "applied"])
    .optional(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = await readJson(request, Patch);
  if ("error" in parsed) return parsed.error;
  const id = (await params).id;
  try {
    const [before] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, id))
      .limit(1);
    if (!before) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Proposal not found." } },
        { status: 404 },
      );
    }

    // Applying an add_stop / move_stop proposal performs the change.
    if (
      parsed.data.status === "applied" &&
      (before.type === "add_stop" || before.type === "move_stop")
    ) {
      const payload = (before.payload ?? {}) as {
        name?: string;
        lat?: number;
        lng?: number;
      };
      if (!payload.name || payload.lat == null || payload.lng == null) {
        return NextResponse.json(
          {
            error: {
              code: "invalid_request",
              message: "Proposal payload must contain name, lat and lng.",
            },
          },
          { status: 400 },
        );
      }
      const [existing] = await db
        .select()
        .from(stops)
        .where(eq(stops.name, payload.name))
        .limit(1);
      if (existing) {
        await db
          .update(stops)
          .set({ lat: payload.lat, lng: payload.lng, updatedAt: new Date() })
          .where(eq(stops.id, existing.id));
        await recomputeCoverage(existing.id);
      } else {
        const [created] = await db
          .insert(stops)
          .values({
            name: payload.name,
            lat: payload.lat,
            lng: payload.lng,
            geocodeSource: "manual",
          })
          .returning();
        await recomputeCoverage(created.id);
      }
    }

    const [after] = await db
      .update(proposals)
      .set({
        status: parsed.data.status ?? before.status,
        title: parsed.data.title ?? before.title,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description
            : before.description,
        reviewedAt: parsed.data.status ? new Date() : before.reviewedAt,
        updatedAt: new Date(),
      })
      .where(eq(proposals.id, id))
      .returning();
    await writeAudit("update", "proposal", id, before, after);
    return NextResponse.json({ proposal: after });
  } catch (error) {
    return adminError(error);
  }
}
