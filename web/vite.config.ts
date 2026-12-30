import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { deploymentOrigin } from "../src/shared/deployment-origin.js";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  // Shared skin parsers live outside web/. Resolve them from the frontend install.
  resolve: { dedupe: ["postcss", "postcss-selector-parser", "postcss-value-parser"] },
  plugins: [
    vue(),
    {
      name: "validate-gateway-origin",
      configResolved(config) {
        const gateway = deploymentOrigin(config.env.VITE_WEBSPEAK_GATEWAY_ORIGIN);
        if (config.command === "build" && process.env.CF_PAGES === "1" && !gateway.startsWith("https://")) {
          throw new Error("Set VITE_WEBSPEAK_GATEWAY_ORIGIN to your HTTPS gateway origin in Cloudflare Pages build variables.");
        }
      },
    },
  ],
  // Android's generated asset copies and Gradle reports are not web entries.
  optimizeDeps: { entries: ["index.html"] },
  build: {
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL("./index.html", import.meta.url)),
        hostChromePreview: fileURLToPath(new URL("./host-chrome-preview.html", import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3040",
      "/ws": {
        target: "ws://localhost:3040",
        ws: true,
      },
    },
  },
});
