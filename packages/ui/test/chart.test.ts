import { test } from "bun:test";
import assert from "node:assert/strict";

import type { Measurement } from "../src/api";
import { chartSeries, niceTicks, tickDecimals } from "../src/lib/chart";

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

test("folds repeats and orders the series oldest first", () => {
  const readings = [
    measurement({ id: 4, scaleDate: "2026-11-01T10:04:00.000Z" }),
    measurement({ id: 3, scaleDate: "2026-11-01T10:03:00.000Z" }),
    measurement({
      id: 2,
      scaleDate: "2026-11-01T10:02:00.000Z",
      weightKg: 74.2,
    }),
    measurement({
      id: 1,
      scaleDate: "2026-11-01T10:01:00.000Z",
      weightKg: 74.2,
    }),
  ];

  const series = chartSeries(readings);
  assert.equal(series.timed, true);
  assert.deepEqual(
    series.samples.map((sample) => sample.weight),
    [74.2, 74.1]
  );
  assert.deepEqual(
    series.samples.map((sample) => sample.at),
    [Date.parse("2026-11-01T10:02:00.000Z"), Date.parse("2026-11-01T10:04:00.000Z")]
  );
});

test("keeps the newest samples when the limit is reached", () => {
  const readings = Array.from({ length: 5 }, (_, index) =>
    measurement({
      id: index + 1,
      scaleDate: new Date(Date.UTC(2026, 10, 1, 10, index)).toISOString(),
      weightKg: 70 + index,
    })
  ).reverse();

  const series = chartSeries(readings, 3);
  assert.deepEqual(
    series.samples.map((sample) => sample.weight),
    [72, 73, 74]
  );
});

test("falls back to index spacing when timestamps do not advance", () => {
  const readings = [
    measurement({ id: 2, scaleDate: "not-a-date" }),
    measurement({ id: 1, scaleDate: "not-a-date", weightKg: 74.2 }),
  ];
  assert.equal(chartSeries(readings).timed, false);
});

test("nice ticks cover the data with a readable step", () => {
  const ticks = niceTicks(71.8, 72.4);
  assert.ok(ticks.length >= 3);
  assert.ok(ticks[0] <= 71.8);
  assert.ok(ticks[ticks.length - 1] >= 72.4);
  assert.ok(ticks[1] - ticks[0] > 0);
});

test("nice ticks expand a flat series", () => {
  const ticks = niceTicks(72.4, 72.4);
  assert.ok(ticks[0] < 72.4);
  assert.ok(ticks[ticks.length - 1] > 72.4);
});

test("tick decimals follow the step size", () => {
  assert.equal(tickDecimals([70, 71, 72]), 1);
  assert.equal(tickDecimals([70, 70.05, 70.1]), 2);
});
