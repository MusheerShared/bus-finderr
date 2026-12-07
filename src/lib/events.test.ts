import assert from "node:assert/strict";
import test from "node:test";
import {
  EventsBatchSchema,
  hexForPoint,
  normaliseLabel,
  round3,
} from "./events";

test("normalises common Mangalore spellings", () => {
  assert.equal(normaliseLabel("Town Hall Mangalore"), "town hall mangaluru");
  assert.equal(normaliseLabel("  KAVOOR, Manglore  "), "kavoor mangaluru");
  assert.equal(normaliseLabel("State   Bank.."), "state bank");
});

test("rounds coordinates to three decimals", () => {
  assert.equal(round3(12.8626976), 12.863);
  assert.equal(round3(74.8365413), 74.837);
});

test("derives a stable H3 cell from a point", () => {
  assert.equal(hexForPoint(12.8626976, 74.8365413), "8860112753fffff");
});

test("validates an event batch and caps it at 20", () => {
  const event = {
    type: "search",
    originType: "gps",
    origin: [12.8627, 74.8365],
    dest: [12.9181, 74.8593],
    destType: "stop",
    destLabel: "Kavoor",
    status: "ok",
    directCount: 1,
    indirectCount: 3,
  };
  assert.equal(EventsBatchSchema.safeParse({ events: [event] }).success, true);
  assert.equal(
    EventsBatchSchema.safeParse({
      events: Array.from({ length: 21 }, () => event),
    }).success,
    false,
  );
});
