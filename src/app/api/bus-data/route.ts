import { NextResponse } from "next/server";
import { loadPublicBusData } from "@/lib/bus-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const data = await loadPublicBusData();
    const etag = `W/"mb-${data.version}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      });
    }
    return NextResponse.json(data, {
      headers: {
        ETag: etag,
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "unavailable",
          message: "Bus data is temporarily unavailable.",
        },
      },
      { status: 503 },
    );
  }
}
