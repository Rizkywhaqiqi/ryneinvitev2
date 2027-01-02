import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "public-brand-assets",
      apply: "build",
      async generateBundle() {
        const { readFile } = await import("node:fs/promises");
        for (const fileName of [
          "_headers",
          "favicon.ico",
          "favicon.png",
          "apple-touch-icon.png",
          "brand/ryne-logo.webp",
          "brand/ryne-mark.png",
        ]) {
          this.emitFile({
            type: "asset",
            fileName,
            source: await readFile("public/" + fileName),
          });
        }
      },
    },
  ],
  envPrefix: ["VITE_", "REACT_APP_"],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: { clientPort: 443 },
  },
  // Keep internal documentation out of public builds. Only the explicit HTTP headers and brand assets are emitted.
  build: {
    copyPublicDir: false,
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
});
