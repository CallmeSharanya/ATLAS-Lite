import assert from "node:assert/strict";
import test from "node:test";
import { haversineDistanceM, isWithinRadius } from "./geo.ts";

test("haversineDistanceM returns zero for the same point", () => {
  assert.equal(haversineDistanceM(12.9716, 77.5946, 12.9716, 77.5946), 0);
});

test("haversineDistanceM calculates a realistic short distance", () => {
  const distance = haversineDistanceM(12.9716, 77.5946, 12.9725, 77.5946);
  assert.ok(distance > 95 && distance < 105);
});

test("isWithinRadius detects duplicate coordinates", () => {
  const place = { lat: 12.9716, lng: 77.5946 };
  assert.equal(isWithinRadius(place, 12.9716, 77.5946, 30), true);
  assert.equal(isWithinRadius(place, 12.9725, 77.5946, 30), false);
});
