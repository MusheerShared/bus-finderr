import { NextResponse } from "next/server";
import { z } from "zod";
import { walkMatrix } from "@/lib/ors/client";
import { LatLngSchema, parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({
  sources: z.array(LatLngSchema).min(1).max(5),
  destinations: z.array(LatLngSchema).min(1).max(20),
});

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const matrix = await walkMatrix(body.sources, body.destinations);
  return NextResponse.json(matrix);
});
