import { NextResponse } from "next/server";

export const runtime = "nodejs";

export interface RangeOptions {
  from: string;
  to: string;
  hourFrom?: number;
  hourTo?: number;
  weekday?: number;
  limit: number;
}

/** Default to the last 30 days; ISO date strings compare lexicographically. */
export function parseRange(url: URL): RangeOptions {
  const to =
    url.searchParams.get("to") ?? new Date().toISOString().slice(0, 10);
  const from =
    url.searchParams.get("from") ??
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const hourFrom = url.searchParams.get("hourFrom");
  const hourTo = url.searchParams.get("hourTo");
  const weekday = url.searchParams.get("weekday");
  const limit = Number(url.searchParams.get("limit") ?? "20");
  return {
    from,
    to,
    hourFrom: hourFrom === null ? undefined : Number(hourFrom),
    hourTo: hourTo === null ? undefined : Number(hourTo),
    weekday: weekday === null ? undefined : Number(weekday),
    limit: Number.isFinite(limit) ? Math.min(Math.max(1, limit), 200) : 20,
  };
}

export function adminError(error: unknown): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "internal",
        message:
          error instanceof Error
            ? error.message.slice(0, 200)
            : "Request failed",
      },
    },
    { status: 500 },
  );
}

export function csv(
  rows: Array<Record<string, string | number | null>>,
): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const cell = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    headers.join(","),
    ...rows.map((row) => headers.map((h) => cell(row[h] ?? null)).join(",")),
  ].join("\n");
}
