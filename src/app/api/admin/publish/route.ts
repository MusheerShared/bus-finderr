import { desc } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dataVersions, routes, stops } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { adminError } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const dryRun = url.searchParams.get("dryRun") === "true";
    const [latest] = await db
      .select()
      .from(dataVersions)
      .orderBy(desc(dataVersions.version))
      .limit(1);
    const [stopCount] = await db.select({ count: stops.id }).from(stops);
    const [routeCount] = await db.select({ count: routes.id }).from(routes);
    const preview = {
      previousVersion: latest?.version ?? 0,
      nextVersion: (latest?.version ?? 0) + 1,
      stops: Number(stopCount?.count ?? 0),
      routes: Number(routeCount?.count ?? 0),
      changes:
        "Stops, ordered route stops and H3 coverage are published together.",
    };
    if (dryRun) return NextResponse.json({ dryRun: true, preview });

    const [row] = await db
      .insert(dataVersions)
      .values({
        version: (latest?.version ?? 0) + 1,
        note: `Published ${preview.stops} stops and ${preview.routes} routes`,
      })
      .returning();
    revalidateTag("bus-data", "max");
    await writeAudit("publish", "data_versions", row.id, latest ?? null, row);
    return NextResponse.json({ version: row.version });
  } catch (error) {
    return adminError(error);
  }
}
