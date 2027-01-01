import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asFile, CASES, pageCases } from "./app-cases.js";

test("the iPhone app's cases are those of the page", async () => {
  const cases = await pageCases();
  assert.ok(cases.length > 200);
  assert.ok(readFileSync(CASES, "utf8") === asFile(cases),
    "The page's Markdown or its tests changed. Run `npm run app-cases`, then the tests in ios/BuzzKit.");
});
