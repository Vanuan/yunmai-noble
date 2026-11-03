'use strict';

const { test } = require('bun:test');
const assert = require('node:assert/strict');

const normalize = require('../src/yunmai/normalize');

test('keeps a plausible scale timestamp', () => {
  const measurement = { date: 1506149167, weight: 9877 };

  assert.equal(
    normalize.normalizeMeasurement(measurement, 1700000000).date,
    1506149167
  );
});

test('falls back to the receive time when the scale clock is unset', () => {
  assert.equal(
    normalize.normalizeMeasurement({ date: 0, weight: 9877 }, 1700000000).date,
    1700000000
  );
  assert.equal(
    normalize.normalizeMeasurement({ weight: 9877 }, 1700000000).date,
    1700000000
  );
  assert.equal(
    normalize.normalizeMeasurement(
      { date: normalize.EARLIEST_PLAUSIBLE_DATE - 1, weight: 9877 },
      1700000000
    ).date,
    1700000000
  );
});

test('drops measurements without weight', () => {
  assert.equal(
    normalize.normalizeMeasurement({ date: 1506149167, weight: 0 }, 1700000000),
    null
  );
  assert.equal(
    normalize.normalizeMeasurement({ date: 1506149167, weight: -1 }, 1700000000),
    null
  );
});

test('detects repeated final frames', () => {
  const first = {
    date: 1506149167,
    weight: 9877,
    resistance: 165,
    fatPercentage: 2290
  };

  assert.equal(normalize.isDuplicateMeasurement(first, null), false);

  assert.equal(
    normalize.isDuplicateMeasurement(
      { date: 1506149168, weight: 9877, resistance: 165, fatPercentage: 2290 },
      first
    ),
    true
  );

  // A later weighing is a new measurement.
  assert.equal(
    normalize.isDuplicateMeasurement(
      { date: 1506149175, weight: 9877, resistance: 165, fatPercentage: 2290 },
      first
    ),
    false
  );

  // Any published difference makes it a new reading.
  assert.equal(
    normalize.isDuplicateMeasurement(
      { date: 1506149168, weight: 9900, resistance: 165, fatPercentage: 2290 },
      first
    ),
    false
  );
  assert.equal(
    normalize.isDuplicateMeasurement(
      { date: 1506149168, weight: 9877, resistance: 166, fatPercentage: 2290 },
      first
    ),
    false
  );
  assert.equal(
    normalize.isDuplicateMeasurement(
      { date: 1506149168, weight: 9877, resistance: 165, fatPercentage: 2300 },
      first
    ),
    false
  );
});
