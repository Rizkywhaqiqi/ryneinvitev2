import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name: "public-headers",
    apply: "build",
    async generateBundle() {
      const { readFile } = await import("node:fs/promises");
      this.emitFile({ type: "asset", fileName: "_headers", source: await readFile("public/_headers") });
    },
  }],
  envPrefix: ["VITE_", "REACT_APP_"],
  server: { host: "0.0.0.0", port: 3000, allowedHosts: true, hmr: { clientPort: 443 } },
  // Keep internal documentation out of public builds. Only the HTTP headers are needed.
  build: { copyPublicDir: false, outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 700 },
});
