import { NextResponse } from "next/server";
import { z } from "zod";
import { isochrone } from "@/lib/ors/client";
import { LatLngSchema, parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({
  point: LatLngSchema,
  ranges: z
    .array(z.number().int().positive().max(3600))
    .min(1)
    .max(4)
    .default([300, 600]),
});

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const result = await isochrone(body.point, body.ranges);
  return NextResponse.json(result);
});
