import { NextResponse } from "next/server";
import { z } from "zod";
import { geocodeAutocomplete, geocodeSearch } from "@/lib/ors/client";
import { parseBody, wrap } from "../shared";

export const runtime = "nodejs";

const Body = z.object({
  text: z.string().min(1).max(120),
  mode: z.enum(["search", "autocomplete"]).default("search"),
});

export const POST = wrap(async (request: Request) => {
  const body = await parseBody(request, Body);
  if (body instanceof NextResponse) return body;
  const places =
    body.mode === "autocomplete"
      ? await geocodeAutocomplete(body.text)
      : await geocodeSearch(body.text);
  return NextResponse.json(places);
});
