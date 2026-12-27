import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  publicDir: mode === "pages" ? false : "public",
  server: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
  preview: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
  build: {
    outDir: mode === "pages" ? "dist/pages" : "dist",
    emptyOutDir: true,
  },
}));
