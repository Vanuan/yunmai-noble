import { startHistorian, type HistorianApp } from "./app";
import { loadConfig, type HistorianConfig } from "./config";
import { consoleLogger } from "./logger";
import { removeRuntimeFile, runtimeFilePath, writeRuntimeFile } from "./runtime";

let shuttingDown = false;

async function main(): Promise<void> {
  let config: HistorianConfig;
  try {
    config = loadConfig();
  } catch (error) {
    consoleLogger.error(
      "historian: invalid configuration: " +
        (error instanceof Error ? error.message : String(error))
    );
    process.exit(1);
  }

  let app: HistorianApp;
  try {
    app = startHistorian({ config });
  } catch (error) {
    consoleLogger.error(
      "historian: failed to start: " +
        (error instanceof Error ? error.message : String(error))
    );
    process.exit(1);
  }

  const port = app.server.port;
  if (port === undefined) {
    throw new Error("historian did not report its bound port");
  }
  const displayHost =
    config.host === "0.0.0.0" || config.host === "::" ? "127.0.0.1" : config.host;
  const runtimeFile = runtimeFilePath();
  try {
    writeRuntimeFile(runtimeFile, {
      url: `http://${displayHost}:${port}`,
      host: displayHost,
      port,
      pid: process.pid,
      startedAt: new Date().toISOString(),
      config: null,
    });
  } catch (error) {
    consoleLogger.error(
      `historian: could not write ${runtimeFile}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  consoleLogger.log(`historian: listening on http://${displayHost}:${port}`);
  consoleLogger.log(
    config.upstreamUrls.length > 0
      ? `historian: upstreams ${config.upstreamUrls.join(", ")}`
      : "historian: upstream disabled (YUNMAI_WS_URL is unset)"
  );

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    consoleLogger.log(`historian: stopping (${signal})`);
    await app.close();
    try {
      removeRuntimeFile(runtimeFile);
    } catch {
      // The file may already be gone, or the runtime directory may be read-only.
    }
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

void main();
