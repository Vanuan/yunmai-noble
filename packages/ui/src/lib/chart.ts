import type { Measurement } from "../api";
import { groupMeasurements } from "./format";

export interface ChartSample {
  at: number;
  weight: number;
}

export interface ChartSeries {
  samples: ChartSample[];
  timed: boolean;
}

/** Fold repeats, keep the newest `limit` entries, and order oldest-first. */
export function chartSeries(
  measurements: Measurement[],
  limit = 24
): ChartSeries {
  const groups = groupMeasurements(measurements).slice(0, limit).reverse();
  const samples = groups.map((group) => ({
    at: Date.parse(group.newest.scaleDate),
    weight: group.newest.weightKg,
  }));
  const timed =
    samples.length >= 2 &&
    samples.every((sample) => Number.isFinite(sample.at)) &&
    samples[samples.length - 1].at > samples[0].at;

  return { samples, timed };
}

/** "Nice" axis ticks that cover the data and use a readable step. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];

  if (max - min < 1e-9) {
    const pad = Math.abs(min) > 1 ? 0.5 : 1;
    min -= pad;
    max += pad;
  }

  const span = max - min;
  const raw = span / Math.max(1, target - 1);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) *
    magnitude;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];

  for (
    let value = start;
    value <= end + step * 0.5 && ticks.length < 12;
    value += step
  ) {
    ticks.push(Number(value.toFixed(6)));
  }

  return ticks;
}

export function tickDecimals(ticks: number[]): number {
  if (ticks.length < 2) return 1;
  return Math.abs(ticks[1] - ticks[0]) < 0.1 ? 2 : 1;
}

export function formatAxisTime(at: number, spanMs: number): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";

  const span = Math.abs(spanMs);
  if (span >= 365 * 24 * 60 * 60 * 1000) {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
    }).format(date);
  }
  if (span >= 36 * 60 * 60 * 1000) {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
    }).format(date);
  }
  if (span < 2 * 60 * 1000) {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
