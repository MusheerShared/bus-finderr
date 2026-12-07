import { NextResponse } from "next/server";
import type { z } from "zod";

export async function readJson<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<{ data: T } | { error: NextResponse }> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return {
      error: NextResponse.json(
        { error: { code: "invalid_request", message: "Body must be JSON." } },
        { status: 400 },
      ),
    };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      error: NextResponse.json(
        {
          error: { code: "invalid_request", message: "Invalid request body." },
        },
        { status: 400 },
      ),
    };
  }
  return { data: parsed.data };
}
