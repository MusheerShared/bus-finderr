import assert from "node:assert/strict";
import test from "node:test";
import { getTableName } from "drizzle-orm";
import {
  analyticsSessions,
  authSessions,
  dailyOdFlows,
  dailyPlaceStats,
  dailyRouteStats,
  dailySearchStats,
  dailyStopUsage,
  dataVersions,
  hexCells,
  hexStopCoverage,
  itineraryEvents,
  proposals,
  routeStops,
  routes,
  searchEvents,
  stops,
  unmetDemandCells,
  userRole,
} from "./schema";

test("network tables use the expected names", () => {
  assert.equal(getTableName(stops), "stops");
  assert.equal(getTableName(routes), "routes");
  assert.equal(getTableName(routeStops), "route_stops");
  assert.equal(getTableName(hexCells), "hex_cells");
  assert.equal(getTableName(hexStopCoverage), "hex_stop_coverage");
  assert.equal(getTableName(dataVersions), "data_versions");
});

test("analytics and rollup tables exist", () => {
  assert.equal(getTableName(analyticsSessions), "sessions");
  assert.equal(getTableName(searchEvents), "search_events");
  assert.equal(getTableName(itineraryEvents), "itinerary_events");
  assert.equal(getTableName(dailySearchStats), "daily_search_stats");
  assert.equal(getTableName(dailyPlaceStats), "daily_place_stats");
  assert.equal(getTableName(dailyRouteStats), "daily_route_stats");
  assert.equal(getTableName(dailyOdFlows), "daily_od_flows");
  assert.equal(getTableName(dailyStopUsage), "daily_stop_usage");
  assert.equal(getTableName(unmetDemandCells), "unmet_demand_cells");
});

test("auth sessions are separate from anonymous analytics sessions", () => {
  assert.equal(getTableName(authSessions), "auth_sessions");
  assert.notEqual(getTableName(analyticsSessions), getTableName(authSessions));
  assert.ok("sessionToken" in authSessions);
  assert.ok("id" in analyticsSessions);
});

test("privacy fields and authority tables are present", () => {
  assert.ok("destLabelNorm" in searchEvents);
  assert.ok("destHexId" in searchEvents);
  assert.ok("originHexId" in searchEvents);
  assert.ok("isDemo" in searchEvents);
  assert.ok("routeNos" in itineraryEvents);
  assert.ok("evidence" in proposals);
  assert.deepEqual(userRole.enumValues, ["viewer", "editor", "admin"]);
});
