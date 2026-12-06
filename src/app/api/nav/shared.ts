import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrsEnv } from "@/lib/ors/env";
import { OrsError, toOrsError } from "@/lib/ors/errors";

export const runtime = "nodejs";

export const LatLngSchema = z
  .tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
  .describe("[latitude, longitude]");

const buckets = new Map<string, { minute: number; count: number }>();
const RATE_PER_MINUTE = 60;

/** Rate limit by IP and, when present, a client session id. No coordinates logged. */
export function rateLimited(request: Request): boolean {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const cookie = request.headers.get("cookie") ?? "";
  const session = /(?:^|;\s*)nav_sid=([^;]+)/.exec(cookie)?.[1];
  const key = `${ip}:${session ?? "anon"}`;
  const minute = Math.floor(Date.now() / 60_000);
  const current = buckets.get(key);
  if (current?.minute === minute && current.count >= RATE_PER_MINUTE)
    return true;
  buckets.set(key, {
    minute,
    count: current?.minute === minute ? current.count + 1 : 1,
  });
  return false;
}

export function navDisabled(): NextResponse | null {
  if (getOrsEnv().enabled) return null;
  return NextResponse.json(
    {
      error: {
        code: "disabled",
        message: "Navigation is disabled on this deployment.",
      },
    },
    { status: 503 },
  );
}

export async function parseBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T | NextResponse> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "invalid_request",
          message: "Request body must be JSON.",
        },
      },
      { status: 400 },
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "invalid_request",
          message: "Invalid request parameters.",
        },
      },
      { status: 400 },
    );
  }
  return parsed.data;
}

export function navError(error: unknown): NextResponse {
  const typed = toOrsError(error);
  const status =
    typed.code === "disabled"
      ? 503
      : typed.code === "rate_limited"
        ? 429
        : typed.code === "invalid_request"
          ? 400
          : typed.code === "no_route"
            ? 404
            : 502;
  return NextResponse.json(
    { error: { code: typed.code, message: typed.message } },
    { status },
  );
}

export function wrap(
  handler: (request: Request) => Promise<NextResponse>,
): (request: Request) => Promise<NextResponse> {
  return async (request: Request) => {
    const disabled = navDisabled();
    if (disabled) return disabled;
    if (rateLimited(request)) {
      return NextResponse.json(
        {
          error: {
            code: "rate_limited",
            message: "Too many navigation requests.",
          },
        },
        { status: 429 },
      );
    }
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof OrsError || error instanceof Error)
        return navError(error);
      return navError(new OrsError("upstream", "Navigation request failed"));
    }
  };
}

export const ROUTES = {
  walk: "/api/nav/walk",
  drive: "/api/nav/drive",
} as const;
