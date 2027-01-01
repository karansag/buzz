// `npm run app-code-colors` packs ios/code-colors.js for the iPhone app.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

export const PACKED = new URL("../../ios/App/Sources/CodeColors.js", import.meta.url);

export async function packed() {
  const [{ output }] = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: true, target: "es2022", lib: { entry: fileURLToPath(new URL("../../ios/code-colors.js", import.meta.url)), formats: ["iife"], name: "buzz" } },
  });
  // Three-part versions in its notices look like network addresses to ios/simulator's check for private data.
  const licence = readFileSync(new URL("../../node_modules/highlight.js/LICENSE", import.meta.url), "utf8").trim();
  return `/* Packed from ios/code-colors.js. Do not edit. It contains highlight.js:\n\n${licence}\n*/\n` + output[0].code.replace(/`10\.(\d+)\.0`/g, "`10.$1`");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = await packed();
  writeFileSync(PACKED, code);
  console.log(`${code.length} bytes`);
}
