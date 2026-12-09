import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { configDefaults } from "vitest/config";
import { manifest } from "./src/pwa/manifest.ts";

export default defineConfig({
  plugins: [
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
