'use strict';

// A scale whose clock was never set reports dates near the Unix epoch. Treat
// anything before 1980 as missing and fall back to the receive time instead.
const EARLIEST_PLAUSIBLE_DATE = 315532800; // 1980-01-01T00:00:00Z, seconds

// The scale can resend the final frame. Two readings this close are the same
// measurement, not two weighings.
const DUPLICATE_WINDOW_SECONDS = 2;
const DUPLICATE_WEIGHT_TOLERANCE = 1; // hundredths of a kilogram

/**
 * Returns the measurement with a usable timestamp, or null when it carries no
 * weight. Mutates the parsed measurement, which nothing else owns.
 */
function normalizeMeasurement(measurement, nowSeconds) {
  if (!(measurement.weight > 0)) return null;

  if (!measurement.date || measurement.date < EARLIEST_PLAUSIBLE_DATE) {
    measurement.date = nowSeconds === undefined
      ? Math.floor(Date.now() / 1000)
      : nowSeconds;
  }

  return measurement;
}

function isDuplicateMeasurement(next, previous) {
  if (!previous) return false;
  if (Math.abs(next.date - previous.date) > DUPLICATE_WINDOW_SECONDS) return false;
  if (Math.abs(next.weight - previous.weight) > DUPLICATE_WEIGHT_TOLERANCE) return false;
  if ((next.fatPercentage || 0) !== (previous.fatPercentage || 0)) return false;
  if ((next.resistance || 0) !== (previous.resistance || 0)) return false;
  return true;
}

module.exports = {
  EARLIEST_PLAUSIBLE_DATE,
  DUPLICATE_WINDOW_SECONDS,
  DUPLICATE_WEIGHT_TOLERANCE,
  normalizeMeasurement,
  isDuplicateMeasurement
};
