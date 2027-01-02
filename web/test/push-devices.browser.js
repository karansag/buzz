import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./fixtures/browser.js";
import { openMocked } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

test("Phone changes stay until seen and each action names the chosen device", async () => {
  const { page, state, errors } = await openMocked(browser, 390, 844);
  state.push_changes = 1;
  const phone = { id: "seed", name: "Garden", app: "full", environment: "sandbox", on: true };
  const listing = { ready: true, devices: [phone], changes: [{ ...phone, id: 4, event: "registered", at: 1 }] };
  const calls = [];
  try {
    await page.route("**/push/**", route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() === "GET") return route.fulfill({ json: listing });
      calls.push(req.method() + " " + path);
      if (path.endsWith("/seen")) { listing.changes = []; state.push_changes = 0; }
      if (req.method() === "DELETE") listing.devices = [];
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(base + "#/chats");
    const settings = page.locator(".settings-button");
    await page.getByText("phone changes (1)", { exact: false }).waitFor();
    await settings.click();
    await page.getByText("Garden · Buzz Full · registered", { exact: false }).waitFor();
    await page.getByText("mark changes seen").click();
    await page.getByText("Changes seen.").waitFor();
    await page.getByText("send a test").click();
    await page.getByText("Apple accepted the test.").waitFor();
    await page.getByRole("button", { name: "remove", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "remove" }).click();
    await page.getByText("Device removed.").waitFor();
    assert.deepEqual(calls, ["POST /push/changes/4/seen", "POST /push/devices/seed/test", "DELETE /push/devices/seed"]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
