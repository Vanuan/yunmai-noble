import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

const historianUrl =
  process.env.YUNMAI_HISTORIAN_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        dashboard: fileURLToPath(new URL("index.html", import.meta.url)),
        simulator: fileURLToPath(
          new URL("simulator/index.html", import.meta.url)
        ),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": historianUrl,
      "/health": historianUrl,
    },
  },
});
