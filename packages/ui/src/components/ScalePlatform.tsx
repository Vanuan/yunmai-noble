import scaleImage from "../assets/yunmai-scale.png";
import { SevenSegment } from "./SevenSegment";

function BluetoothMark({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-3 w-3 ${active ? "text-stone-500" : "text-stone-300"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path
        d="M7 7l10 10-5 4V3l5 4L7 17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface ScalePlatformProps {
  weightKg: number;
  powered: boolean;
  running: boolean;
  subscribed: boolean;
  disabled: boolean;
  onPress(): void;
}

export function ScalePlatform({
  weightKg,
  powered,
  running,
  subscribed,
  disabled,
  onPress,
}: ScalePlatformProps) {
  const display = powered ? weightKg.toFixed(2) : "--.--";

  return (
    <div className="relative mx-auto w-full max-w-[30rem]">
      <div className="pointer-events-none absolute inset-x-12 bottom-1 h-16 rounded-[50%] bg-stone-900/15 blur-2xl dark:bg-black/60" />

      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        aria-label={
          powered
            ? "Step on the simulated scale"
            : "Switch on the simulated scale"
        }
        className="group relative block aspect-square w-full rounded-[2.75rem] outline-none transition duration-150 focus-visible:ring-2 focus-visible:ring-stone-400/60 focus-visible:ring-offset-4 focus-visible:ring-offset-stone-50 active:scale-[0.994] disabled:cursor-default disabled:opacity-90 dark:focus-visible:ring-offset-stone-950"
      >
        <img
          src={scaleImage}
          alt=""
          draggable={false}
          className={`pointer-events-none block h-full w-full select-none object-contain drop-shadow-[0_14px_26px_rgba(41,37,36,0.2)] transition-opacity duration-150 ${
            powered ? "opacity-100" : "opacity-80"
          }`}
        />

        <div
          className={`pointer-events-none absolute left-1/2 top-[7%] w-[58%] -translate-x-1/2 text-center transition-opacity ${
            powered ? "opacity-100" : "opacity-40"
          }`}
        >
          <div className="flex h-[clamp(2.1rem,7.2vw,3.6rem)] justify-center">
            <SevenSegment value={display} className="h-full w-auto" />
          </div>
          <div className="mt-2 flex items-center justify-center gap-3 text-[0.55rem] font-medium uppercase tracking-[0.3em] text-stone-500">
            <span>kg</span>
            <span className="flex items-center gap-1">
              <BluetoothMark active={powered && subscribed} />
              {powered ? (subscribed ? "ready" : "offline") : "off"}
            </span>
          </div>
        </div>

        {running ? (
          <span className="pointer-events-none absolute inset-0 animate-pulse rounded-[2.75rem] ring-2 ring-emerald-400/40" />
        ) : null}
      </button>

      <p className="mt-4 text-center text-xs text-stone-500 dark:text-stone-400">
        {running
          ? "Weighing..."
          : powered
            ? "Tap the platform to start a weighing"
            : "Tap the platform to switch it on"}
      </p>
    </div>
  );
}
