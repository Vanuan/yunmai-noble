import type { Measurement } from "../api";
import {
  chartSeries,
  formatAxisTime,
  niceTicks,
  tickDecimals,
} from "../lib/chart";
import { formatWeight } from "../lib/format";

const WIDTH = 600;
const HEIGHT = 220;
const PAD = { left: 46, right: 12, top: 12, bottom: 30 };
const PLOT_WIDTH = WIDTH - PAD.left - PAD.right;
const PLOT_HEIGHT = HEIGHT - PAD.top - PAD.bottom;
const PLOT_BOTTOM = PAD.top + PLOT_HEIGHT;
const PLOT_RIGHT = PAD.left + PLOT_WIDTH;

export function WeightChart({ measurements }: { measurements: Measurement[] }) {
  const { samples, timed } = chartSeries(measurements);

  if (samples.length < 2) {
    return (
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-stone-500 dark:text-stone-400">
            Trend
          </h2>
        </div>
        <p className="mt-10 text-sm text-stone-500 dark:text-stone-400">
          Not enough measurements yet.
        </p>
      </section>
    );
  }

  const values = samples.map((sample) => sample.weight);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const ticks = niceTicks(min, max, 4);
  const domainMin = Math.min(min, ticks[0] ?? min);
  const domainMax = Math.max(max, ticks[ticks.length - 1] ?? max);
  const domain = domainMax - domainMin || 1;
  const decimals = tickDecimals(ticks);
  const first = samples[0];
  const last = samples[samples.length - 1];
  const timeSpan = last.at - first.at;

  const xFor = (index: number): number => {
    if (!timed) return samples.length === 1 ? 0.5 : index / (samples.length - 1);
    return Math.min(1, Math.max(0, (samples[index].at - first.at) / timeSpan));
  };
  const px = (x: number): number => PAD.left + x * PLOT_WIDTH;
  const py = (weight: number): number =>
    PAD.top + ((domainMax - weight) / domain) * PLOT_HEIGHT;

  const points = samples.map((sample, index) => ({
    x: px(xFor(index)),
    y: py(sample.weight),
  }));
  const line = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`
    )
    .join(" ");
  const area = [
    `M${PAD.left},${PLOT_BOTTOM}`,
    ...points.map((point) => `L${point.x.toFixed(2)},${point.y.toFixed(2)}`),
    `L${PLOT_RIGHT},${PLOT_BOTTOM}`,
    "Z",
  ].join(" ");

  const xTicks = [0, 0.5, 1].map((fraction, index) => {
    const at = timed
      ? first.at + timeSpan * fraction
      : samples[Math.round(fraction * (samples.length - 1))].at;
    const anchor: "start" | "middle" | "end" =
      index === 0 ? "start" : index === 2 ? "end" : "middle";
    return {
      x: px(fraction),
      anchor,
      label: formatAxisTime(at, timed ? timeSpan : 0),
    };
  });

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-stone-500 dark:text-stone-400">
          Trend
        </h2>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {formatWeight(min)} – {formatWeight(max)}
        </p>
      </div>

      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        className="mt-4 h-auto w-full"
        role="img"
        aria-label="Weight trend in kilograms"
      >
        {ticks.map((tick) => (
          <g key={`y-${tick}`}>
            <path
              d={`M${PAD.left},${py(tick).toFixed(2)} L${PLOT_RIGHT},${py(tick).toFixed(2)}`}
              className="stroke-stone-200 dark:stroke-stone-700"
              strokeWidth="1"
            />
            <text
              x={PAD.left - 8}
              y={py(tick)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="10"
              className="fill-stone-400 dark:fill-stone-500"
            >
              {tick.toFixed(decimals)}
            </text>
          </g>
        ))}

        {xTicks.map((tick) => (
          <g key={`x-${tick.x}`}>
            <path
              d={`M${tick.x.toFixed(2)},${PAD.top} L${tick.x.toFixed(2)},${PLOT_BOTTOM}`}
              className="stroke-stone-100 dark:stroke-stone-800"
              strokeWidth="1"
            />
            <text
              x={tick.x}
              y={HEIGHT - 8}
              textAnchor={tick.anchor}
              fontSize="10"
              className="fill-stone-400 dark:fill-stone-500"
            >
              {tick.label}
            </text>
          </g>
        ))}

        <g className="text-amber-500">
          <path d={area} fill="currentColor" fillOpacity="0.12" />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {points.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r="3.5"
              fill="currentColor"
            />
          ))}
        </g>
      </svg>
    </section>
  );
}
