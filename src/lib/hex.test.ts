import assert from "node:assert/strict";
import test from "node:test";
import { cellCenter, cellForPoint, coverageForStop } from "./hex";

test("maps a Mangaluru coordinate to the stored H3 cell", () => {
  assert.equal(cellForPoint(12.8626976, 74.8365413), "8860112753fffff");
});

test("a stop covers its own cell plus six neighbours", () => {
  const coverage = coverageForStop(12.8626976, 74.8365413);
  assert.equal(coverage.cells.length, 7);
  assert.equal(coverage.cells[0], coverage.own);
  assert.equal(new Set(coverage.cells).size, 7);
});

test("cell centres stay inside the Mangaluru box", () => {
  const [lat, lng] = cellCenter("8860112753fffff");
  assert.ok(lat > 12.75 && lat < 13.1);
  assert.ok(lng > 74.7 && lng < 75.05);
});
