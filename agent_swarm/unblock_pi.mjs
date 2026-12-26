import zlib from "node:zlib";
const send = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("unexpected fetch"); };
// Use Pi's installed Codex adapter directly. No agent loop, session,
// extensions, credential manager, configuration files or catalog refresh.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = pathToFileURL(process.argv[2] + "/");
const { stream } = await import(new URL("api/openai-codex-responses.js", root));
const { OPENAI_CODEX_MODELS } = await import(new URL("providers/openai-codex.models.js", root));
const model = OPENAI_CODEX_MODELS["gpt-6-luna"];
const endpoint = "https://chatgpt.com/backend-api/codex/responses";
if (model?.provider !== "openai-codex" || model.api !== "openai-codex-responses" ||
    model.baseUrl !== "https://chatgpt.com/backend-api" || model.id !== "gpt-6-luna") process.exit(1);

let called = false;
const once = async (url, options) => {
  if (called || url !== endpoint || options.method !== "POST") throw new Error("unexpected request");
  called = true;
  const body = JSON.parse(typeof options.body === "string" ? options.body : zlib.zstdDecompressSync(options.body).toString());
  if (body.tools?.length || body.store !== false || body.model !== model.id) throw new Error("unexpected payload");
  const reply = await send(url, {...options, redirect:"error"});
  if (reply.ok === false) {
    process.stdout.write(String(reply.status));
    process.exitCode = 1;
    throw new Error("provider refused");
  }
  return reply;
};
const { access, system, data } = JSON.parse(readFileSync(0, "utf8"));
const response = await stream(model, {
  systemPrompt: system, messages: [{role:"user", content:data, timestamp:Date.now()}],
}, {apiKey:access, transport:"sse", maxRetries:0, fetch:once, toolChoice:"none", reasoningEffort:"low"}).result();
if (response.stopReason !== "stop") process.exit(1);
const text = response.content.filter(part => part.type === "text");
if (text.length !== 1 || response.content.some(part => part.type === "toolCall")) process.exit(1);
process.stdout.write(text[0].text);
