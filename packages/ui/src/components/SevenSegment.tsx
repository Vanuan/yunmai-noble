import { useId, type ReactNode } from "react";

const SEGMENTS = {
  a: [8, 0, 40, 10],
  b: [46, 8, 10, 38],
  c: [46, 54, 10, 38],
  d: [8, 90, 40, 10],
  e: [0, 54, 10, 38],
  f: [0, 8, 10, 38],
  g: [8, 45, 40, 10],
} as const;

const DIGITS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abged",
  "3": "abgcd",
  "4": "fgbc",
  "5": "afgcd",
  "6": "afgecd",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
  "-": "g",
  " ": "",
};

const CELL_WIDTH = 56;
const CELL_HEIGHT = 100;
const GAP = 8;
const DOT_WIDTH = 24;
const DOT_RADIUS = 5;

export function SevenSegment({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const filterId = `seven-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const parts: ReactNode[] = [];
  let x = 0;

  Array.from(value).forEach((character, index) => {
    if (character === ".") {
      parts.push(
        <circle
          key={`dot-${index}`}
          cx={x + DOT_WIDTH / 2}
          cy={CELL_HEIGHT - DOT_RADIUS - 1}
          r={DOT_RADIUS}
          fill="#f8fbff"
          stroke="#8fb8d4"
          strokeWidth="1"
        />
      );
      x += DOT_WIDTH + GAP;
      return;
    }

    for (const segment of DIGITS[character] ?? "") {
      const [sx, sy, width, height] =
        SEGMENTS[segment as keyof typeof SEGMENTS];
      parts.push(
        <rect
          key={`${index}-${segment}`}
          x={x + sx}
          y={sy}
          width={width}
          height={height}
          rx="3"
          fill="#f8fbff"
          stroke="#8fb8d4"
          strokeWidth="1"
        />
      );
    }
    x += CELL_WIDTH + GAP;
  });

  const width = Math.max(x - GAP, 1);

  return (
    <svg
      viewBox={`0 0 ${width} ${CELL_HEIGHT}`}
      width={width}
      height={CELL_HEIGHT}
      className={className}
      role="img"
      aria-label={value}
    >
      <defs>
        <filter id={filterId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g filter={`url(#${filterId})`}>{parts}</g>
    </svg>
  );
}
