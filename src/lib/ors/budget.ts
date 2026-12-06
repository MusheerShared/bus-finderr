/** In-memory daily + per-minute budget guard for the free ORS quota. */

import { getOrsEnv } from "./env";
import { OrsError } from "./errors";

export type OrsEndpoint = "directions" | "matrix" | "isochrones" | "geocode";

const MINUTE_LIMITS: Record<OrsEndpoint, number> = {
  directions: 40,
  matrix: 10,
  isochrones: 20,
  geocode: 100,
};

const minuteCounters = new Map<
  OrsEndpoint,
  { minute: number; count: number }
>();
let daily = { day: "", count: 0 };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function checkBudget(endpoint: OrsEndpoint): void {
  const { dailyBudget } = getOrsEnv();
  const day = today();
  if (day !== daily.day) daily = { day, count: 0 };

  const minute = Math.floor(Date.now() / 60_000);
  const current = minuteCounters.get(endpoint);
  const minuteCount = current?.minute === minute ? current.count : 0;

  if (daily.count >= dailyBudget || minuteCount >= MINUTE_LIMITS[endpoint]) {
    throw new OrsError(
      "quota_exceeded",
      "ORS request budget exhausted; using fallback data.",
      {
        endpoint,
      },
    );
  }
}

export function recordRequest(endpoint: OrsEndpoint): void {
  const minute = Math.floor(Date.now() / 60_000);
  const current = minuteCounters.get(endpoint);
  minuteCounters.set(endpoint, {
    minute,
    count: current?.minute === minute ? current.count + 1 : 1,
  });
  if (daily.day !== today()) daily = { day: today(), count: 0 };
  daily.count += 1;
}

export function budgetStatus() {
  const { dailyBudget } = getOrsEnv();
  return { used: daily.day === today() ? daily.count : 0, limit: dailyBudget };
}

/** Test-only helper to reset counters between cases. */
export function resetBudgetsForTests(): void {
  minuteCounters.clear();
  daily = { day: "", count: 0 };
}
