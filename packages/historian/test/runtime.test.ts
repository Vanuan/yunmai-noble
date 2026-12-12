import { test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  readRuntimeFile,
  removeRuntimeFile,
  runtimeFilePath,
  writeRuntimeFile,
} from "../src/runtime";

test("an explicit runtime file wins", () => {
  assert.equal(
    runtimeFilePath({
      YUNMAI_RUNTIME_FILE: "/run/yunmai-simulator/historian.json",
      XDG_RUNTIME_DIR: "/run/user/1000",
    }),
    "/run/yunmai-simulator/historian.json"
  );
});

test("uses the user runtime directory next", () => {
  assert.equal(
    runtimeFilePath({ XDG_RUNTIME_DIR: "/run/user/1000" }),
    "/run/user/1000/yunmai-noble/historian.json"
  );
});

test("falls back to the system runtime directory", () => {
  assert.equal(
    runtimeFilePath({}),
    "/run/yunmai-noble/historian.json"
  );
});

test("writes, reads, and removes the published address", () => {
  const directory = mkdtempSync(join(tmpdir(), "yunmai-runtime-"));
  const file = join(directory, "historian.json");

  try {
    writeRuntimeFile(file, {
      url: "http://127.0.0.1:34567",
      host: "127.0.0.1",
      port: 34567,
      pid: 42,
      startedAt: "2026-11-03T00:00:00.000Z",
      config: "/etc/yunmai-noble/config.toml",
    });

    assert.deepEqual(readRuntimeFile(file), {
      url: "http://127.0.0.1:34567",
      host: "127.0.0.1",
      port: 34567,
      pid: 42,
      startedAt: "2026-11-03T00:00:00.000Z",
      config: "/etc/yunmai-noble/config.toml",
    });

    removeRuntimeFile(file);
    assert.equal(readRuntimeFile(file), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("ignores malformed runtime files", () => {
  const directory = mkdtempSync(join(tmpdir(), "yunmai-runtime-"));
  const file = join(directory, "historian.json");

  try {
    writeFileSync(file, '{"url":"not-a-url","port":123}\n');
    assert.equal(readRuntimeFile(file), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
