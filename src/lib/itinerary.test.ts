import assert from "node:assert/strict";
import test from "node:test";
import type {
  BusStopRecord,
  DirectRouteOption,
} from "../../../src/lib/busRouteSearch";
import { buildItineraries, type LatLng } from "./itinerary";

const stopDb: Record<string, BusStopRecord> = {
  A: { name: "A", lat: 12.9, lng: 74.8, hexId: null, routes: ["1"] },
  B: { name: "B", lat: 12.901, lng: 74.801, hexId: null, routes: ["1"] },
};

const direct: DirectRouteOption = {
  busNumber: "1",
  boardingStop: "A",
  alightingStop: "B",
  direction: "forward",
  stops: ["A", "B"],
  intermediateStops: [],
  stopCount: 1,
};

test("itineraries expose walking distances at both ends", () => {
  const origin: LatLng = [12.9002, 74.8002];
  const destination: LatLng = [12.9015, 74.8015];
  const list = buildItineraries(
    stopDb,
    origin,
    "Origin",
    destination,
    [direct],
    [],
  );
  assert.equal(list.length, 1);
  assert.ok(list[0].walkStartMeters > 0);
  assert.ok(list[0].walkEndMeters > 0);
  assert.equal(list[0].transfers, 0);
});

test("sorts by transfers then total time", () => {
  const list = buildItineraries(
    stopDb,
    [12.9, 74.8],
    "A",
    [12.901, 74.801],
    [direct, { ...direct, busNumber: "2", stopCount: 3 }],
    [],
  );
  const firstBus = list[0].legs.find((leg) => leg.kind === "bus");
  assert.equal(firstBus?.kind === "bus" ? firstBus.bus : null, "1");
});
