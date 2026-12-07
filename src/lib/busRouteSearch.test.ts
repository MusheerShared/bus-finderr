import assert from "node:assert/strict";
import {
  findDirectRoutes,
  findIndirectRoutes,
  groupTransfersByFirstBus,
  loadBusData,
  resolvePlace,
  searchMangaluruBuses,
  snapToStops,
  toCompactDirectRoutes,
  toCompactTransfers,
  toReadableTransfers,
} from "./busRouteSearch";

const data = await loadBusData();

// Data loading
assert.equal(data.routes.length, 92);
assert.equal(Object.keys(data.stops).length, 166);
assert.ok(Object.keys(data.hexIndex).length > 0);
console.log(
  "PASS: data loaded",
  data.routes.length,
  "routes /",
  Object.keys(data.stops).length,
  "stops",
);

// Area validation (offline)
const inside = await resolvePlace({ lat: 12.8627, lng: 74.8365 });
assert.equal(inside.status, "ok");
assert.equal(inside.isInMangalore, true);
const outside = await resolvePlace({ lat: 28.6, lng: 77.2 });
assert.equal(outside.status, "out_of_area");
assert.equal(outside.isInMangalore, false);
console.log("PASS: area check (inside ok, outside = out_of_area)");

// Place-name geocoding (needs internet; set SKIP_NETWORK=1 to skip)
if (process.env.SKIP_NETWORK !== "1") {
  const place = await resolvePlace("State Bank, Mangaluru");
  assert.equal(place.status, "ok");
  assert.ok(Math.abs((place.lat as number) - 12.8627) < 0.01);
  console.log("PASS: geocoded", place.displayName, "via", place.source);
}

// Nearest stop snapping
const nearby = await snapToStops(
  { lat: 12.8627, lng: 74.8365 },
  { limit: 3, data },
);
assert.equal(nearby[0].stop.name, "State Bank");
assert.ok(nearby[0].distanceMeters < 50);
console.log(
  "PASS: snapped to",
  nearby
    .map((n) => `${n.stop.name} (${Math.round(n.distanceMeters)}m)`)
    .join(", "),
);

// Direct buses
const direct = await findDirectRoutes("State Bank", "Kavoor", { data });
assert.ok(direct.some((option) => option.busNumber === "1"));
const bus1 = direct.find((option) => option.busNumber === "1");
assert.equal(bus1?.boardingStop, "State Bank");
assert.equal(bus1?.alightingStop, "Kavoor");
assert.ok((bus1?.intermediateStops.length ?? 0) > 0);
console.log("PASS: direct State Bank -> Kavoor includes bus 1");

const compactDirect = toCompactDirectRoutes(direct);
assert.equal(compactDirect["1"].from, "State Bank");
assert.equal(compactDirect["1"].to, "Kavoor");
console.log("PASS: direct routes render as { busNumber: { from, to } }");

// One-transfer buses
const indirect = await findIndirectRoutes("Morgan Gate", "Kavoor", {
  data,
  maxResults: 5,
});
assert.ok(indirect.length > 0);
assert.ok(
  indirect.every(
    (option) =>
      option.transferStop !== "Morgan Gate" && option.transferStop !== "Kavoor",
  ),
);
assert.ok(indirect.every((option) => option.leg1Bus !== option.leg2Bus));
assert.ok(
  indirect.some(
    (option) =>
      option.leg1Bus === "9A" &&
      option.transferStop === "State Bank" &&
      option.leg2Bus === "1",
  ),
);
for (let i = 1; i < indirect.length; i++) {
  assert.ok(indirect[i - 1].totalStopCount <= indirect[i].totalStopCount);
}
console.log("PASS: indirect Morgan Gate -> Kavoor ranked by total stops");

const readable = toReadableTransfers(indirect);
assert.equal(readable[0].firstLeg.busNumber, indirect[0].leg1Bus);
assert.equal(readable[0].firstLeg.from, "Morgan Gate");
assert.equal(readable[0].firstLeg.to, readable[0].transferStop);
assert.equal(readable[0].secondLeg.from, readable[0].transferStop);
assert.equal(readable[0].secondLeg.to, "Kavoor");
assert.ok(
  Object.keys(groupTransfersByFirstBus(indirect)).includes(indirect[0].leg1Bus),
);
console.log("PASS: transfers render as { busNumber, from, to } legs");

const compact = toCompactTransfers(indirect);
if (compact.length > 0) {
  const keys = Object.keys(compact[0]);
  assert.ok(keys.includes(indirect[0].leg1Bus));
  assert.ok(keys.includes(indirect[0].leg2Bus));
  assert.ok(compact[0][keys[0]].from != null && compact[0][keys[0]].to != null);
}
console.log("PASS: compact transfers grouped by transfer stop");

// High-level entry point
const result = await searchMangaluruBuses({
  currentLat: 12.8627,
  currentLng: 74.8365,
  targetQueryOrCoords: { lat: 12.9180644, lng: 74.8593498 },
  includeIndirect: true,
  data,
});
assert.equal(result.status, "ok");
assert.equal(result.selectedStartStop, "State Bank");
assert.equal(result.selectedEndStop, "Kavoor");
assert.ok(result.direct.some((option) => option.busNumber === "1"));
assert.ok(result.indirect.length > 0);
assert.ok(Object.keys(result.indirectByTransfer).length > 0);
console.log("PASS: searchMangaluruBuses returned direct + indirect options");

const farCurrent = await searchMangaluruBuses({
  currentLat: 12.72,
  currentLng: 74.72,
  targetQueryOrCoords: { lat: 12.8627, lng: 74.8365 },
  data,
});
assert.equal(farCurrent.status, "no_stops_near_current");
assert.match(farCurrent.message ?? "", /No bus stop within 1500 m/);
const farTarget = await searchMangaluruBuses({
  currentLat: 12.8627,
  currentLng: 74.8365,
  targetQueryOrCoords: { lat: 12.72, lng: 74.72 },
  data,
});
assert.equal(farTarget.status, "no_stops_near_target");
console.log("PASS: far endpoints return a clear no-stop status");
