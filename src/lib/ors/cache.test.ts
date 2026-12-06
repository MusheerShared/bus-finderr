import assert from "node:assert/strict";
import test from "node:test";
import { cached, createLruCache } from "./cache";

test("cache hit returns stored value", async () => {
  const cache = createLruCache(2);
  let loads = 0;
  const loader = async () => {
    loads += 1;
    return "value";
  };
  const first = await cached(cache, "a", 1000, loader);
  const second = await cached(cache, "a", 1000, loader);
  assert.equal(first.hit, false);
  assert.equal(second.hit, true);
  assert.equal(loads, 1);
});

test("identical in-flight requests coalesce", async () => {
  const cache = createLruCache(2);
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return 42;
  };
  const [a, b] = await Promise.all([
    cached(cache, "same", 1000, loader),
    cached(cache, "same", 1000, loader),
  ]);
  assert.equal(a.value, 42);
  assert.equal(b.value, 42);
  assert.equal(loads, 1);
});

test("LRU evicts the oldest entry", () => {
  const cache = createLruCache(2);
  cache.set("a", 1, 1000);
  cache.set("b", 2, 1000);
  cache.get("a");
  cache.set("c", 3, 1000);
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), 1);
});
