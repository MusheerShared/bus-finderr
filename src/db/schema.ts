/**
 * PostgreSQL schema for the Mangaluru Bus Finder.
 *
 * Network data is the authority; analytics tables are privacy-safe (rounded
 * coordinates + H3 cells, no IP or Name). See architecture.md for the ER model.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ---------------------------------------------------------------- enums */

export const userRole = pgEnum("user_role", ["viewer", "editor", "admin"]);
export const deviceType = pgEnum("device_type", ["mobile", "desktop"]);
export const geocodeSource = pgEnum("geocode_source", [
  "override",
  "cache",
  "google",
  "nominatim",
  "photon",
  "manual",
]);
export const originType = pgEnum("origin_type", [
  "gps",
  "typed",
  "map_pin",
  "stop",
]);
export const destType = pgEnum("dest_type", ["stop", "place", "map_pin"]);
export const searchStatus = pgEnum("search_status", [
  "ok",
  "no_route",
  "error",
  "not_found",
]);
export const itineraryEventKind = pgEnum("itinerary_event_kind", [
  "viewed",
  "expanded",
  "selected",
]);
export const clientEventType = pgEnum("client_event_type", [
  "geolocation_denied",
  "geocode_empty",
  "suggestion_picked",
  "pin_dropped",
  "pin_dragged",
  "api_error",
]);
export const proposalType = pgEnum("proposal_type", [
  "add_stop",
  "move_stop",
  "add_route_stop",
  "increase_frequency",
  "new_route",
  "note",
]);
export const proposalStatus = pgEnum("proposal_status", [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "applied",
]);

/* ------------------------------------------------------------ network */

export const stops = pgTable(
  "stops",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    hexId: text("hex_id"),
    geocodeSource: geocodeSource("geocode_source").default("manual"),
    needsReview: boolean("needs_review").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("stops_name_key").on(table.name),
    uniqueIndex("stops_name_lower_idx").on(sql`lower(${table.name})`),
    index("stops_hex_id_idx").on(table.hexId),
    index("stops_needs_review_idx").on(table.needsReview),
  ],
);

export const routes = pgTable(
  "routes",
  {
    id: serial("id").primaryKey(),
    routeNo: text("route_no").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    peakHeadwayMin: integer("peak_headway_min"),
    offpeakHeadwayMin: integer("offpeak_headway_min"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex("routes_route_no_key").on(table.routeNo)],
);

export const routeStops = pgTable(
  "route_stops",
  {
    routeId: integer("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    stopId: integer("stop_id")
      .notNull()
      .references(() => stops.id),
  },
  (table) => [
    primaryKey({ columns: [table.routeId, table.seq] }),
    uniqueIndex("route_stops_route_stop_seq_idx").on(
      table.routeId,
      table.stopId,
      table.seq,
    ),
    index("route_stops_stop_id_idx").on(table.stopId),
  ],
);

export const hexCells = pgTable("hex_cells", {
  hexId: text("hex_id").primaryKey(),
  resolution: integer("resolution").default(8).notNull(),
  centerLat: doublePrecision("center_lat").notNull(),
  centerLng: doublePrecision("center_lng").notNull(),
  stopCount: integer("stop_count").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hexStopCoverage = pgTable(
  "hex_stop_coverage",
  {
    hexId: text("hex_id")
      .notNull()
      .references(() => hexCells.hexId, { onDelete: "cascade" }),
    stopId: integer("stop_id")
      .notNull()
      .references(() => stops.id, { onDelete: "cascade" }),
    isOwn: boolean("is_own").default(false).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.hexId, table.stopId] }),
    index("hex_stop_coverage_stop_id_idx").on(table.stopId),
  ],
);

export const dataVersions = pgTable("data_versions", {
  id: serial("id").primaryKey(),
  version: integer("version").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  publishedBy: text("published_by"),
  note: text("note"),
});

/* ---------------------------------------------------------- analytics */

export const analyticsSessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    deviceType: deviceType("device_type"),
    userAgentFamily: text("user_agent_family"),
  },
  (table) => [index("sessions_last_seen_idx").on(table.lastSeenAt)],
);

export const searchEvents = pgTable(
  "search_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => analyticsSessions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    originType: originType("origin_type").notNull(),
    originHexId: text("origin_hex_id"),
    originLat: doublePrecision("origin_lat"), // rounded to 3 decimals on the server
    originLng: doublePrecision("origin_lng"),
    destType: destType("dest_type").notNull(),
    destLabel: text("dest_label").notNull(),
    destLabelNorm: text("dest_label_norm").notNull(),
    destHexId: text("dest_hex_id"),
    destLat: doublePrecision("dest_lat"),
    destLng: doublePrecision("dest_lng"),
    destNearestStopId: integer("dest_nearest_stop_id").references(
      () => stops.id,
    ),
    status: searchStatus("status").notNull(),
    directCount: integer("direct_count").default(0).notNull(),
    indirectCount: integer("indirect_count").default(0).notNull(),
    bestTotalMins: integer("best_total_mins"),
    bestWalkStartM: integer("best_walk_start_m"),
    bestWalkEndM: integer("best_walk_end_m"),
    latencyMs: integer("latency_ms"),
    isDemo: boolean("is_demo").default(false).notNull(),
  },
  (table) => [
    index("search_events_created_at_idx").on(table.createdAt),
    index("search_events_dest_hex_time_idx").on(
      table.destHexId,
      table.createdAt,
    ),
    index("search_events_dest_label_norm_idx").on(table.destLabelNorm),
    index("search_events_origin_hex_idx").on(table.originHexId),
    index("search_events_session_idx").on(table.sessionId),
  ],
);

export const itineraryEvents = pgTable(
  "itinerary_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    searchId: uuid("search_id").references(() => searchEvents.id, {
      onDelete: "cascade",
    }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => analyticsSessions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    kind: itineraryEventKind("kind").notNull(),
    transfers: integer("transfers").default(0).notNull(),
    routeNos: text("route_nos").array().notNull(),
    boardStopId: integer("board_stop_id").references(() => stops.id),
    alightStopId: integer("alight_stop_id").references(() => stops.id),
    transferStopId: integer("transfer_stop_id").references(() => stops.id),
    totalMins: integer("total_mins"),
    walkStartM: integer("walk_start_m"),
    walkEndM: integer("walk_end_m"),
    isDemo: boolean("is_demo").default(false).notNull(),
  },
  (table) => [
    index("itinerary_events_created_at_idx").on(table.createdAt),
    index("itinerary_events_route_nos_gin_idx").using("gin", table.routeNos),
    index("itinerary_events_search_idx").on(table.searchId),
  ],
);

export const clientEvents = pgTable(
  "client_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => analyticsSessions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    type: clientEventType("type").notNull(),
    payload: jsonb("payload"),
    isDemo: boolean("is_demo").default(false).notNull(),
  },
  (table) => [
    index("client_events_created_at_idx").on(table.createdAt),
    index("client_events_session_idx").on(table.sessionId),
  ],
);

/* -------------------------------------------------------- rollup tables */

export const dailySearchStats = pgTable("daily_search_stats", {
  day: date("day", { mode: "string" }).primaryKey(),
  searches: integer("searches").default(0).notNull(),
  uniqueSessions: integer("unique_sessions").default(0).notNull(),
  noRoute: integer("no_route").default(0).notNull(),
  errors: integer("errors").default(0).notNull(),
  avgWalkStartM: doublePrecision("avg_walk_start_m").default(0).notNull(),
  avgWalkEndM: doublePrecision("avg_walk_end_m").default(0).notNull(),
  avgBestTotalMins: doublePrecision("avg_best_total_mins").default(0).notNull(),
  directShare: doublePrecision("direct_share").default(0).notNull(),
  transferShare: doublePrecision("transfer_share").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const dailyPlaceStats = pgTable(
  "daily_place_stats",
  {
    day: date("day", { mode: "string" }).notNull(),
    destLabelNorm: text("dest_label_norm").notNull(),
    destHexId: text("dest_hex_id").notNull(),
    searches: integer("searches").default(0).notNull(),
    nearestStopId: integer("nearest_stop_id").references(() => stops.id),
  },
  (table) => [
    primaryKey({ columns: [table.day, table.destLabelNorm, table.destHexId] }),
  ],
);

export const dailyRouteStats = pgTable(
  "daily_route_stats",
  {
    day: date("day", { mode: "string" }).notNull(),
    routeNo: text("route_no").notNull(),
    hour: integer("hour").notNull(),
    weekday: integer("weekday").notNull(),
    views: integer("views").default(0).notNull(),
    selections: integer("selections").default(0).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.day, table.routeNo, table.hour, table.weekday],
    }),
  ],
);

export const dailyOdFlows = pgTable(
  "daily_od_flows",
  {
    day: date("day", { mode: "string" }).notNull(),
    originHexId: text("origin_hex_id").notNull(),
    destHexId: text("dest_hex_id").notNull(),
    searches: integer("searches").default(0).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.day, table.originHexId, table.destHexId] }),
  ],
);

export const dailyStopUsage = pgTable(
  "daily_stop_usage",
  {
    day: date("day", { mode: "string" }).notNull(),
    stopId: integer("stop_id")
      .notNull()
      .references(() => stops.id, { onDelete: "cascade" }),
    boardings: integer("boardings").default(0).notNull(),
    alightings: integer("alightings").default(0).notNull(),
    nearestSearches: integer("nearest_searches").default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.stopId] })],
);

export const unmetDemandCells = pgTable("unmet_demand_cells", {
  hexId: text("hex_id")
    .primaryKey()
    .references(() => hexCells.hexId, { onDelete: "cascade" }),
  searches: integer("searches").default(0).notNull(),
  noRouteShare: doublePrecision("no_route_share").default(0).notNull(),
  transferShare: doublePrecision("transfer_share").default(0).notNull(),
  avgEndWalkM: doublePrecision("avg_end_walk_m").default(0).notNull(),
  priorityScore: doublePrecision("priority_score").default(0).notNull(),
  nearestStopIds: text("nearest_stop_ids").array(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/* ---------------------------------------------------- authority workflow */

export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: proposalType("type").notNull(),
    status: proposalStatus("status").default("draft").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    payload: jsonb("payload"),
    evidence: jsonb("evidence"),
    createdBy: text("created_by"),
    reviewedBy: text("reviewed_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (table) => [
    index("proposals_status_idx").on(table.status),
    index("proposals_created_at_idx").on(table.createdAt),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt)],
);

/* ------------------------------------------------------- Auth.js tables */

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: timestamp("email_verified", { withTimezone: true }),
    image: text("image"),
    role: userRole("role").default("viewer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex("users_email_key").on(table.email)],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refreshToken: text("refresh_token"),
    accessToken: text("access_token"),
    expiresAt: integer("expires_at"),
    tokenType: text("token_type"),
    scope: text("scope"),
    idToken: text("id_token"),
    sessionState: text("session_state"),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
    index("accounts_user_id_idx").on(table.userId),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [index("auth_sessions_user_id_idx").on(table.userId)],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.identifier, table.token] })],
);

/* ------------------------------------------------------------- types */

export type StopRow = typeof stops.$inferSelect;
export type NewStopRow = typeof stops.$inferInsert;
export type RouteRow = typeof routes.$inferSelect;
export type NewRouteRow = typeof routes.$inferInsert;
export type SearchEventRow = typeof searchEvents.$inferSelect;
export type NewSearchEventRow = typeof searchEvents.$inferInsert;
