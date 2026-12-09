import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { configDefaults } from "vitest/config";
import { manifest } from "./src/pwa/manifest.ts";

/**
 * Gives each build an id, in the code as `__BUILD_ID__` and on the server as `/version.json`, so
 * an app the service worker still serves from an older build can tell a newer one is out.
 */
function buildId(): Plugin {
  const id = Date.now().toString(36);
  return {
    name: "speis-build-id",
    config: (_, { command }) => ({
      define: { __BUILD_ID__: JSON.stringify(command === "build" ? id : "dev") },
    }),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ id }) });
    },
  };
}

export default defineConfig({
  plugins: [
    buildId(),
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src/pwa",
      filename: "sw.ts",
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "apple-touch-icon-180x180.png"],
      manifest,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,wasm}"],
      },
    }),
  ],
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
  server: {
    proxy: { "/api": process.env.SPEIS_API ?? "http://localhost:8000" },
  },
});
