import "server-only";
import { z } from "zod";
import { OrsError } from "./errors";

/**
 * Server-only configuration. The key is read from ORS_API_KEY and is never
 * returned to callers or logged.
 */
const EnvSchema = z.object({
  ORS_API_KEY: z.string().min(20).optional(),
  ORS_BASE_URL: z.string().url().default("https://api.openrouteservice.org"),
  NAV_ENABLED: z.enum(["true", "false"]).default("false"),
  ORS_DAILY_BUDGET: z.coerce.number().int().positive().default(1500),
});

export interface OrsEnv {
  baseUrl: string;
  enabled: boolean;
  dailyBudget: number;
  keyConfigured: boolean;
}

let cached: (OrsEnv & { apiKey?: string }) | null = null;

function load(): OrsEnv & { apiKey?: string } {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse({
    ORS_API_KEY: process.env.ORS_API_KEY,
    ORS_BASE_URL: process.env.ORS_BASE_URL,
    NAV_ENABLED: process.env.NAV_ENABLED,
    ORS_DAILY_BUDGET: process.env.ORS_DAILY_BUDGET,
  });
  if (!parsed.success) {
    cached = {
      baseUrl: "https://api.openrouteservice.org",
      enabled: false,
      dailyBudget: 1500,
      keyConfigured: false,
    };
    return cached;
  }
  const env = parsed.data;
  const keyConfigured = Boolean(env.ORS_API_KEY);
  cached = {
    baseUrl: env.ORS_BASE_URL.replace(/\/$/, ""),
    enabled: env.NAV_ENABLED === "true" && keyConfigured,
    dailyBudget: env.ORS_DAILY_BUDGET,
    keyConfigured,
    apiKey: env.ORS_API_KEY,
  };
  return cached;
}

/** Test-only helper to re-read environment variables. */
export function resetOrsEnvForTests(): void {
  cached = null;
}

/** Public configuration (safe to include in health responses). */
export function getOrsEnv(): OrsEnv {
  const { baseUrl, enabled, dailyBudget, keyConfigured } = load();
  return { baseUrl, enabled, dailyBudget, keyConfigured };
}

/** Throws a typed `disabled` error when navigation is off or the key is absent. */
export function requireOrsKey(): string {
  const env = load();
  if (!env.enabled || !env.apiKey) {
    throw new OrsError(
      "disabled",
      "Navigation is disabled: set NAV_ENABLED=true and ORS_API_KEY on the server.",
    );
  }
  return env.apiKey;
}
