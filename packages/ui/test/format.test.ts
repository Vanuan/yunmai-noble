import { test } from "bun:test";
import assert from "node:assert/strict";

import type { Measurement } from "../src/api";
import {
  formatWeight,
  groupMeasurements,
  measurementKey,
  mergeMeasurement,
} from "../src/lib/format";

function measurement(overrides: Partial<Measurement> = {}): Measurement {
  return {
    id: 1,
    deviceId: "scale-1",
    scaleDate: "2026-11-01T10:00:00.000Z",
    receivedAt: "2026-11-01T10:00:01.000Z",
    userId: 1,
    weightKg: 74.1,
    resistance: 0,
    fatPercentage: 0,
    historical: false,
    firmwareVersion: 1,
    ...overrides,
  };
}

test("formats weight with two decimals", () => {
  assert.equal(formatWeight(74.1), "74.10 kg");
  assert.equal(formatWeight(100), "100.00 kg");
});

test("builds a stable measurement key", () => {
  assert.equal(
    measurementKey(measurement()),
    "scale-1|2026-11-01T10:00:00.000Z|1|74.1"
  );
});

test("merges a measurement, replacing duplicates and sorting newest first", () => {
  const older = measurement({
    id: 1,
    scaleDate: "2026-11-01T09:00:00.000Z",
    weightKg: 73.8,
  });
  const newer = measurement({
    id: 2,
    scaleDate: "2026-11-01T11:00:00.000Z",
    weightKg: 74.2,
  });

  const merged = mergeMeasurement([older], newer);
  assert.deepEqual(
    merged.map((item) => item.id),
    [2, 1]
  );

  const replaced = mergeMeasurement([older], { ...older, id: 3 });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].id, 3);
});

test("keeps the merged history capped at 100 readings", () => {
  const history = Array.from({ length: 100 }, (_, index) =>
    measurement({
      id: index,
      scaleDate: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    })
  );
  const merged = mergeMeasurement(
    history,
    measurement({
      id: 100,
      scaleDate: "2027-01-01T00:00:00.000Z",
    })
  );

  assert.equal(merged.length, 100);
  assert.equal(merged[0].id, 100);
});

test("groups repeated readings within the five-minute window", () => {
  const readings = [
    measurement({ id: 3, scaleDate: "2026-11-01T10:01:00.000Z" }),
    measurement({ id: 2, scaleDate: "2026-11-01T10:00:30.000Z" }),
    measurement({ id: 1, scaleDate: "2026-11-01T10:00:00.000Z" }),
  ];

  const groups = groupMeasurements(readings);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].newest.id, 3);
  assert.equal(groups[0].oldest.id, 1);
});

test("does not group different weights or distant readings", () => {
  assert.equal(
    groupMeasurements([
      measurement({ id: 2, scaleDate: "2026-11-01T10:00:00.000Z" }),
      measurement({
        id: 1,
        scaleDate: "2026-11-01T10:01:00.000Z",
        weightKg: 74.2,
      }),
    ]).length,
    2
  );

  assert.equal(
    groupMeasurements([
      measurement({ id: 2, scaleDate: "2026-11-02T10:00:00.000Z" }),
      measurement({ id: 1, scaleDate: "2026-11-01T10:00:00.000Z" }),
    ]).length,
    2
  );
});

