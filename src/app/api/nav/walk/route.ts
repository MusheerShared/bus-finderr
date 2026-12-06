import { NextResponse } from "next/server";
import { z } from "zod";
import { walkRoute } from "@/lib/ors/client";
import { LatLngSchema, parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({ from: LatLngSchema, to: LatLngSchema });

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const route = await walkRoute(body.from, body.to);
  return NextResponse.json(route);
});
