import { NextResponse } from "next/server";
import { z } from "zod";
import { reverseGeocode } from "@/lib/ors/client";
import { LatLngSchema, parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({ point: LatLngSchema });

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const places = await reverseGeocode(body.point);
  return NextResponse.json(places);
});
