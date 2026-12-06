import assert from "node:assert/strict";
import test from "node:test";
import { resetBudgetsForTests } from "./budget";
import {
  chunkWaypoints,
  driveRoute,
  resetOrsCachesForTests,
  walkRoute,
} from "./client";
import type { LatLng } from "./coords";
import { resetOrsEnvForTests } from "./env";

function setup() {
  process.env.ORS_API_KEY = "demo-key-with-at-least-20-characters";
  process.env.NAV_ENABLED = "true";
  process.env.ORS_DAILY_BUDGET = "500";
  resetOrsEnvForTests();
  resetBudgetsForTests();
  resetOrsCachesForTests();
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const route = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [74.85, 12.9],
          [74.86, 12.91],
        ],
      },
      properties: {
        summary: { distance: 1000, duration: 720 },
        segments: [
          {
            steps: [
              {
                instruction: "Turn left",
                distance: 100,
                duration: 60,
                name: "Road",
              },
            ],
          },
        ],
      },
    },
  ],
};

test("converts coordinates and normalises a walking route", async () => {
  setup();
  const originalFetch = globalThis.fetch;
  let body: { coordinates?: number[][] } = {};
  let url = "";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input);
    body = JSON.parse(String(init?.body ?? "{}"));
    return json(200, route);
  }) as typeof fetch;
  try {
    const from: LatLng = [12.8627, 74.8365];
    const to: LatLng = [12.9181, 74.8593];
    const result = await walkRoute(from, to);
    assert.ok(url.includes("/v2/directions/foot-walking/geojson"));
    assert.deepEqual(body.coordinates, [
      [74.8365, 12.8627],
      [74.8593, 12.9181],
    ]);
    assert.deepEqual(result.path, [
      [12.9, 74.85],
      [12.91, 74.86],
    ]);
    assert.equal(result.meters, 1000);
    assert.equal(result.seconds, 720);
    assert.equal(result.steps[0].text, "Turn left");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("chunks 120 waypoints with a one-point overlap", () => {
  const points: LatLng[] = Array.from({ length: 120 }, (_, i) => [
    12.9 + i * 0.0001,
    74.85,
  ]);
  const chunks = chunkWaypoints(points);
  assert.equal(chunks.length, 3);
  assert.ok(chunks.every((chunk) => chunk.length <= 50));
  assert.deepEqual(chunks[0].at(-1), chunks[1][0]);
  assert.deepEqual(chunks[1].at(-1), chunks[2][0]);
});

test("stitches chunked driving geometry without duplicate join points", async () => {
  setup();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const body = JSON.parse(String(init?.body ?? "{}"));
    const coordinates: [number, number][] = body.coordinates;
    return json(200, {
      ...route,
      features: [
        {
          ...route.features[0],
          geometry: {
            type: "LineString",
            coordinates: [coordinates[0], coordinates.at(-1)],
          },
        },
      ],
    });
  }) as typeof fetch;
  try {
    const points: LatLng[] = Array.from({ length: 120 }, (_, i) => [
      12.9 + i * 0.0001,
      74.85,
    ]);
    const result = await driveRoute(points);
    assert.equal(calls, 3);
    assert.deepEqual(result.path[0], points[0]);
    assert.deepEqual(result.path.at(-1), points.at(-1));
    assert.equal(result.meters, 3000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("retries once on HTTP 429", async () => {
  setup();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return calls === 1
      ? json(429, { error: { code: 2099, message: "rate limit" } })
      : json(200, route);
  }) as typeof fetch;
  try {
    const result = await walkRoute([12.7 + Math.random(), 74.7], [12.8, 74.8]);
    assert.equal(result.meters, 1000);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("2010 routable-point error retries with unlimited radiuses", async () => {
  setup();
  const originalFetch = globalThis.fetch;
  const bodies: Array<{ coordinates?: number[][]; radiuses?: number[] }> = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return bodies.length === 1
      ? json(400, {
          error: {
            code: 2010,
            message:
              "Could not find routable point within a radius of 350 meters",
          },
        })
      : json(200, route);
  }) as typeof fetch;
  try {
    const result = await walkRoute([12.71, 74.71], [12.81, 74.81]);
    assert.equal(result.meters, 1000);
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[0].radiuses, [1000, 1000]);
    assert.deepEqual(bodies[1].radiuses, [-1, -1]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
