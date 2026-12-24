import { resolve } from "node:path";

import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "web");

// KaTeX lists each font as woff2, woff and ttf. Every browser the dashboard
// supports reads woff2, so only those are bundled.
const woff2Only = {
  name: "katex-woff2-only",
  enforce: "pre",
  transform(code, id) {
    if (/katex.*\.css/.test(id)) return code.replace(/,url\([^)]*\.(?:woff|ttf)\) format\("[a-z]+"\)/g, "");
  },
};

const assetName = ({ names }) => {
  if (names[0]?.endsWith(".woff2")) return "static/fonts/[name][extname]";
  return names[0]?.startsWith("katex") ? "static/katex[extname]" : "static/portal[extname]";
};

export default defineConfig({
  root,
  plugins: [woff2Only],
  base: "/",
  build: {
    target: "es2022",
    outDir: resolve(import.meta.dirname, "agent_swarm"),
    emptyOutDir: false,
    minify: false,
    assetsInlineLimit: file => (file.endsWith(".woff2") ? false : undefined),
    rollupOptions: {
      input: resolve(root, "portal.html"),
      output: {
        entryFileNames: "static/portal.js",
        // KaTeX, loaded by the first message that has math.
        chunkFileNames: "static/[name].js",
        assetFileNames: assetName,
      },
    },
  },
});
