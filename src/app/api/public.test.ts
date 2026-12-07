import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { analyticsSessions, searchEvents } from "@/db/schema";
import { GET as busDataGet } from "./bus-data/route";
import { POST as eventsPost } from "./events/route";

const hasDb = Boolean(process.env.DATABASE_URL);

test(
  "GET /api/bus-data returns the setBusData shape",
  { skip: !hasDb, timeout: 30_000 },
  async () => {
    const response = await busDataGet(
      new Request("http://localhost/api/bus-data"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      version: number;
      routes: unknown[];
      stops: Record<string, unknown>;
      hexIndex: Record<string, string[]>;
    };
    assert.equal(typeof body.version, "number");
    assert.equal(body.routes.length, 92);
    assert.equal(Object.keys(body.stops).length, 166);
    assert.ok(Object.keys(body.hexIndex).length > 0);
    assert.ok(response.headers.get("etag")?.startsWith('W/"mb-'));
  },
);

test(
  "POST /api/events rounds coordinates and stores a search",
  { skip: !hasDb, timeout: 30_000 },
  async () => {
    const sessionId = "11111111-2222-3333-4444-555555555555";
    try {
      const response = await eventsPost(
        new Request("http://localhost/api/events", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: `mb_session=${sessionId}`,
          },
          body: JSON.stringify({
            events: [
              {
                type: "search",
                originType: "gps",
                origin: [12.8626976, 74.8365413],
                dest: [12.9180644, 74.8593498],
                destType: "stop",
                destLabel: "Kavoor",
                status: "ok",
                directCount: 1,
                indirectCount: 3,
                bestTotalMins: 25,
              },
            ],
          }),
        }),
      );
      assert.equal(response.status, 204);

      const rows = await db
        .select()
        .from(searchEvents)
        .where(eq(searchEvents.sessionId, sessionId));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].originLat, 12.863);
      assert.equal(rows[0].destLat, 12.918);
      assert.equal(rows[0].destLabelNorm, "kavoor");
      assert.ok(rows[0].destNearestStopId != null);
    } finally {
      await db
        .delete(searchEvents)
        .where(eq(searchEvents.sessionId, sessionId));
      await db
        .delete(analyticsSessions)
        .where(eq(analyticsSessions.id, sessionId));
    }
  },
);
