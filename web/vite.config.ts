import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { deploymentOrigin } from "../src/shared/deployment-origin.js";
import { plainClient } from "./build/plain-client.js";
import vue from "@vitejs/plugin-vue";
import { bundledSkins } from "./build/bundled-skins.js";

export default defineConfig(({ mode }) => ({
  // Android serves this bundle from its embedded gateway. Never import web deployment variables.
  envPrefix: mode === "android" ? [] : "VITE_",
  // Shared skin parsers live outside web/. Resolve them from the frontend install.
  resolve: { dedupe: ["postcss", "postcss-selector-parser", "postcss-value-parser"] },
  plugins: [
    vue(),
    bundledSkins(),
    plainClient(),
    {
      name: "validate-gateway-origin",
      configResolved(config) {
        const gateway = deploymentOrigin(config.env.VITE_WEBSPEAK_GATEWAY_ORIGIN);
        if (mode !== "android" && config.command === "build" && process.env.CF_PAGES === "1" && !gateway.startsWith("https://")) {
          throw new Error("Set VITE_WEBSPEAK_GATEWAY_ORIGIN to your HTTPS gateway origin in Cloudflare Pages build variables.");
        }
      },
    },
  ],
  // Android's generated asset copies and Gradle reports are not web entries.
  optimizeDeps: { entries: ["index.html", "lite/index.html", "lite/plain/index.html"] },
  build: {
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL("./index.html", import.meta.url)),
        lite: fileURLToPath(new URL("./lite/index.html", import.meta.url)),
        plain: fileURLToPath(new URL("./lite/plain/index.html", import.meta.url)),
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
}));
