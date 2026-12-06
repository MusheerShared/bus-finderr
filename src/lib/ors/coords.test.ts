import assert from "node:assert/strict";
import test from "node:test";
import { fromLngLat, pathKey, pointKey, round5, toLngLat } from "./coords";

test("converts lat,lng to ORS lng,lat and back", () => {
  const point: [number, number] = [12.9142, 74.85603];
  assert.deepEqual(toLngLat(point), [74.85603, 12.9142]);
  assert.deepEqual(fromLngLat(toLngLat(point)), point);
});

test("rounds cache keys to five decimals", () => {
  assert.equal(round5(12.9142004), 12.9142);
  assert.equal(pointKey([12.9142004, 74.856031]), "12.9142,74.85603");
  assert.equal(
    pathKey([
      [12.9142, 74.85603],
      [12.92, 74.86],
    ]),
    "12.9142,74.85603;12.92,74.86",
  );
});
