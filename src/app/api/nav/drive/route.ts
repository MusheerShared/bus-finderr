import { NextResponse } from "next/server";
import { z } from "zod";
import { driveRoute } from "@/lib/ors/client";
import { LatLngSchema, parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({
  points: z.array(LatLngSchema).min(2).max(200),
});

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const route = await driveRoute(body.points);
  return NextResponse.json(route);
});
