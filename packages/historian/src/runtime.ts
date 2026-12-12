import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export interface HistorianRuntime {
  url: string;
  host: string;
  port: number;
  pid: number;
  startedAt: string;
  config: string | null;
}

/**
 * Where clients look for the running historian. `YUNMAI_RUNTIME_FILE` wins so
 * the packaged simulator can keep its file separate from the main service.
 * Otherwise the system service uses `/run/yunmai-noble` and a user-run suite
 * uses `$XDG_RUNTIME_DIR`.
 */
export function runtimeFilePath(
  env: Record<string, string | undefined> = process.env
): string {
  const explicit = env.YUNMAI_RUNTIME_FILE?.trim();
  if (explicit) return explicit;

  const runtimeDir = env.XDG_RUNTIME_DIR?.trim();
  if (runtimeDir) return join(runtimeDir, "yunmai-noble", "historian.json");

  return "/run/yunmai-noble/historian.json";
}

/** Atomically publish the address the server actually bound. */
export function writeRuntimeFile(file: string, runtime: HistorianRuntime): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o755 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(runtime)}\n`, { mode: 0o644 });
  renameSync(temporary, file);
}

export function removeRuntimeFile(file: string): void {
  rmSync(file, { force: true });
}

export function readRuntimeFile(file: string): HistorianRuntime | null {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Partial<HistorianRuntime>;
    if (
      typeof value.url !== "string" ||
      !/^https?:\/\//i.test(value.url) ||
      typeof value.port !== "number"
    ) {
      return null;
    }
    return {
      url: value.url,
      host: typeof value.host === "string" ? value.host : "127.0.0.1",
      port: value.port,
      pid: typeof value.pid === "number" ? value.pid : 0,
      startedAt: typeof value.startedAt === "string" ? value.startedAt : "",
      config: typeof value.config === "string" ? value.config : null,
    };
  } catch {
    return null;
  }
}
