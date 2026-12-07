/** Shared event schemas and sanitising helpers (safe to import in the browser). */

import { latLngToCell } from "h3-js";
import { z } from "zod";

export const EVENT_COOKIE = "mb_session";
export const OPT_OUT_KEY = "mb_analytics_optout";

const LatLng = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);
const OriginType = z.enum(["gps", "typed", "map_pin", "stop"]);
const DestType = z.enum(["stop", "place", "map_pin"]);
const SearchStatus = z.enum(["ok", "no_route", "error", "not_found"]);

export const SearchEventInput = z.object({
  type: z.literal("search"),
  originType: OriginType,
  origin: LatLng,
  dest: LatLng,
  destType: DestType,
  destLabel: z.string().min(1).max(200),
  status: SearchStatus,
  directCount: z.number().int().nonnegative(),
  indirectCount: z.number().int().nonnegative(),
  bestTotalMins: z.number().int().nonnegative().nullable().optional(),
  bestWalkStartM: z.number().int().nonnegative().nullable().optional(),
  bestWalkEndM: z.number().int().nonnegative().nullable().optional(),
  latencyMs: z.number().int().nonnegative().nullable().optional(),
});

export const ItineraryEventInput = z.object({
  type: z.enum(["itinerary_view", "itinerary_select"]),
  transfers: z.number().int().nonnegative(),
  routeNos: z.array(z.string()).max(4),
  boardStop: z.string().max(200),
  alightStop: z.string().max(200),
  transferStop: z.string().max(200).nullable().optional(),
  totalMins: z.number().int().nonnegative().nullable().optional(),
  walkStartM: z.number().int().nonnegative().nullable().optional(),
  walkEndM: z.number().int().nonnegative().nullable().optional(),
});

export const ClientEventInput = z.object({
  type: z.literal("client_event"),
  name: z.enum([
    "geolocation_denied",
    "geocode_empty",
    "suggestion_picked",
    "pin_dropped",
    "pin_dragged",
    "api_error",
  ]),
  payload: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
});

export const EventSchema = z.discriminatedUnion("type", [
  SearchEventInput,
  ItineraryEventInput,
  ClientEventInput,
]);

export const EventsBatchSchema = z.object({
  events: z.array(EventSchema).min(1).max(20),
});

export type AnalyticsEvent = z.infer<typeof EventSchema>;
export type AnalyticsEventType = AnalyticsEvent["type"];

/** Canonical label for grouping: spelling fix, lower-case, whitespace collapsed. */
export function normaliseLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/\bmangl?(?:o|a)re\b/g, "mangaluru")
    .replace(/\bmangalore\b/g, "mangaluru")
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** Server-side rounding to ~110 m before anything is stored. */
export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function hexForPoint(lat: number, lng: number): string {
  return latLngToCell(lat, lng, 8);
}
