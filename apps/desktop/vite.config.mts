import { defineConfig } from "vite";

// Keep bundled KaTeX fonts as local files under the renderer's self-only CSP.
export default defineConfig({ build: { assetsInlineLimit: 0 } });
