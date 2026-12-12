import type { Measurement } from "../api";

export function formatWeight(weightKg: number): string {
  return `${weightKg.toFixed(2)} kg`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function measurementKey(
  measurement: Pick<
    Measurement,
    "deviceId" | "scaleDate" | "userId" | "weightKg"
  >
): string {
  return [
    measurement.deviceId,
    measurement.scaleDate,
    measurement.userId,
    measurement.weightKg,
  ].join("|");
}

export function mergeMeasurement(
  measurements: Measurement[],
  measurement: Measurement
): Measurement[] {
  const key = measurementKey(measurement);
  const next = measurements.filter((item) => measurementKey(item) !== key);
  next.push(measurement);
  next.sort((left, right) => {
    const byDate = right.scaleDate.localeCompare(left.scaleDate);
    return byDate !== 0 ? byDate : right.id - left.id;
  });
  return next.slice(0, 100);
}

export interface MeasurementGroup {
  newest: Measurement;
  oldest: Measurement;
  count: number;
}

const GROUP_WINDOW_MS = 5 * 60 * 1000;

function sameReading(left: Measurement, right: Measurement): boolean {
  return (
    left.deviceId === right.deviceId &&
    left.userId === right.userId &&
    Math.abs(left.weightKg - right.weightKg) < 0.005 &&
    left.fatPercentage === right.fatPercentage &&
    left.resistance === right.resistance
  );
}

function withinWindow(left: string, right: string): boolean {
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return false;
  return Math.abs(leftTime - rightTime) <= GROUP_WINDOW_MS;
}

/**
 * Fold runs of the same reading, matching the desktop history card. Input is
 * newest-first; runs only merge within five minutes so the same weight on
 * another day remains its own entry.
 */
export function groupMeasurements(
  measurements: Measurement[]
): MeasurementGroup[] {
  const groups: MeasurementGroup[] = [];

  for (const measurement of measurements) {
    const current = groups[groups.length - 1];
    if (
      current &&
      sameReading(current.newest, measurement) &&
      withinWindow(current.oldest.scaleDate, measurement.scaleDate)
    ) {
      current.oldest = measurement;
      current.count += 1;
      continue;
    }

    groups.push({
      newest: measurement,
      oldest: measurement,
      count: 1,
    });
  }

  return groups;
}

