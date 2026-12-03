// Real-browser check of Renew on "Sending to the ad platform" (R4-4): Renew
// re-approves the SAVED settings and is disabled while the form has unsaved
// edits. The committed bundle runs inside the real admin layout; every
// service answer is stubbed locally. Run from api/: node test/conversions-platform-renew-browser.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { adminLayout } from "../src/admin/templates/layout.ts";

const manifest = readFileSync(new URL("../src/admin/conversions/asset-manifest.generated.ts", import.meta.url), "utf8");
const jsName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.js)"/u)?.[1];
const cssName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.css)"/u)?.[1];
if (!jsName || !cssName) throw new Error("conversions assets are missing from the generated manifest");
const js = readFileSync(new URL(`../public/assets/admin/conversions/${jsName}`, import.meta.url), "utf8");
const css = readFileSync(new URL(`../public/assets/admin/conversions/${cssName}`, import.meta.url), "utf8");
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? null;

const CONNECTION = "0198f0aa-0000-7000-8000-0000000000e1";
const NOW_SECONDS = Math.floor(Date.now() / 1_000);
const SAVED = {
  destination_reference: "purchase_action",
  operating_account: { account_id: "1234567890", account_type: "GOOGLE_ADS" },
  login_account: null,
  linked_account: null,
  product_destination_id: "987654321",
};
const context = {
  schema_version: "cms_conversions_ui_context.v2",
  workspace_id: "0198f0aa-0000-7000-8000-0000000000e2",
  role: "administrator",
  capabilities: ["conversions.view", "connections.manage"],
  account_scope: [{ account_id: "account_one", currency: "USD" }],
  reporting_currency: "USD",
  time_zone: "UTC",
  recipient_scope: [{ recipient_id: "0198f0aa-0000-7000-8000-0000000000e3", display_label: "operator@example.test" }],
};
const connection = {
  connection_id: CONNECTION, public_id: "conn_public", name: "Example Google destination", description: "",
  direction: "destination", adapter_type: "google_data_manager", status: "active", config_schema_version: 1,
  config: {}, credential_present: true, credential_version: 1, last_test_status: null, last_test_code: null,
  last_test_at: null, last_success_at: null, created_at: "2026-11-01T00:00:00.000Z", updated_at: "2026-11-01T00:00:00.000Z",
  archived_at: null, row_version: 1, account_id: "account_one", currency: "USD",
};
const view = (settings, headRowVersion, expiresAt) => ({
  schema_version: "cms_provider_platform_config_view.v1", connection_id: CONNECTION, adapter_type: "google_data_manager",
  configured: true, status: "live", allowed_statuses: ["disabled", "test_only", "live"], settings,
  head_row_version: headRowVersion, config_version: headRowVersion,
  release: { release_mode: "provider_live", expires_at: expiresAt, ended: false },
});
const json = (value, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(value) });

function layoutHtml() {
  return adminLayout({
    title: "Conversions",
    activePath: "/admin/conversions/connections",
    content: `<div id="ko-conversions-root" data-page="connections" data-bootstrap-active="false"></div>`,
    stylesheets: [`/assets/admin/conversions/${cssName}`],
    moduleScripts: [`/assets/admin/conversions/${jsName}`],
    conversionsUiEnabled: true,
  });
}

async function openPage(browser, width, refusals = []) {
  const puts = [];
  const gets = [];
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  await tab.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (request.resourceType() === "document") return route.fulfill({ status: 200, contentType: "text/html", body: layoutHtml() });
    if (url.pathname.endsWith(jsName)) return route.fulfill({ status: 200, contentType: "text/javascript", body: js });
    if (url.pathname.endsWith(cssName)) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    const p = url.pathname.replace("/api/admin/conversions", "");
    if (p === "/ui-context") return route.fulfill(json(context));
    if (p === `/v1/connections/${CONNECTION}` && method === "GET") return route.fulfill(json({ result: connection }));
    if (p === `/provider-connections/${CONNECTION}/platform/google_data_manager`) {
      if (method === "GET") {
        gets.push(url.pathname);
        return route.fulfill(json(view(SAVED, 4, NOW_SECONDS + 10 * 86_400)));
      }
      const body = JSON.parse(request.postData() ?? "{}");
      puts.push(body);
      const refusal = refusals.shift();
      if (refusal) return route.fulfill(json({ error: { code: refusal, message: "server text" } }, 409));
      return route.fulfill(json(view(body.settings, 5, NOW_SECONDS + 365 * 86_400)));
    }
    return route.fulfill(json({ error: { code: "not_found" } }, 404));
  });
  await tab.goto(`https://cms.test/admin/conversions/connections/${CONNECTION}`);
  return { tab, puts, gets };
}

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1280, 770, 375]) {
    const { tab, puts } = await openPage(browser, width);
    const panel = tab.locator("section").filter({ has: tab.getByRole("heading", { name: "Sending to the ad platform" }) });
    const renew = panel.getByRole("button", { name: "Renew" });
    await renew.waitFor();
    assert.equal(await renew.isEnabled(), true, "Renew is available with no unsaved edits");
    const receiving = panel.locator("label.ko-config-field").filter({ has: tab.locator("span", { hasText: /^Receiving account$/u }) }).locator("input");
    await receiving.fill("5555555555");
    assert.equal(await renew.isDisabled(), true, `Renew must be disabled while the form has unsaved edits (${width}px)`);
    await panel.getByText("Renew keeps the saved settings. Save or undo your changes first.").waitFor();
    if (SCREENSHOT_DIR) await tab.screenshot({ path: join(SCREENSHOT_DIR, `platform-renew-unsaved-${width}.png`), fullPage: true });
    await receiving.fill("1234567890");
    assert.equal(await renew.isEnabled(), true, "undoing the edit enables Renew again");
    await renew.click();
    await panel.getByText("Sending settings saved.").waitFor();
    assert.equal(puts.length, 1);
    assert.deepEqual(puts[0], {
      schema_version: "cms_provider_platform_config.v1", adapter_type: "google_data_manager", status: "live",
      settings: SAVED, expected_head_row_version: 4,
    });
    const scrollWidth = await tab.evaluate(() => document.scrollingElement.scrollWidth);
    assert(scrollWidth <= width + 1, `page scrolls sideways at ${width}px (${scrollWidth})`);
    await tab.close();
  }
  // R4 round 2 N1: a 409 "sign in first" or "sign-in switched off" shows its own
  // text and keeps the edits; only "this item changed" reloads the form.
  for (const width of [1280, 770, 375]) {
    const { tab, puts, gets } = await openPage(browser, width, ["sign_in_required", "credential_alias_inactive", "resource_changed"]);
    const panel = tab.locator("section").filter({ has: tab.getByRole("heading", { name: "Sending to the ad platform" }) });
    const save = panel.getByRole("button", { name: "Save sending settings" });
    await save.waitFor();
    const receiving = panel.locator("label.ko-config-field").filter({ has: tab.locator("span", { hasText: /^Receiving account$/u }) }).locator("input");
    await receiving.fill("5555555555");
    await save.click();
    await panel.getByText("Sign in with Google first, then save again.").waitFor();
    assert.equal(await receiving.inputValue(), "5555555555", `edits kept after sign_in_required (${width}px)`);
    if (SCREENSHOT_DIR) await tab.screenshot({ path: join(SCREENSHOT_DIR, `platform-sign-in-required-${width}.png`), fullPage: true });
    await save.click();
    await panel.getByText("The saved sign-in or key for this platform is switched off. Turn it back on, then save again.").waitFor();
    assert.equal(await receiving.inputValue(), "5555555555", `edits kept after credential_alias_inactive (${width}px)`);
    assert.equal(gets.length, 1, "no reload for a sign-in refusal");
    await save.click();
    for (let tries = 0; tries < 50 && (gets.length < 2 || await receiving.inputValue().catch(() => "") !== "1234567890"); tries += 1) {
      await tab.waitForTimeout(100);
    }
    assert.equal(gets.length, 2, "resource_changed reloads the saved settings");
    assert.equal(await receiving.inputValue(), "1234567890", `resource_changed shows the saved value again (${width}px)`);
    assert.equal(puts.length, 3);
    const scrollWidth = await tab.evaluate(() => document.scrollingElement.scrollWidth);
    assert(scrollWidth <= width + 1, `page scrolls sideways at ${width}px (${scrollWidth})`);
    await tab.close();
  }
  process.stdout.write(`${JSON.stringify({ result: "PASS", renew: "disabled with unsaved edits, sends the saved settings, at 1280, 770 and 375 px", conflicts: "sign-in refusals keep edits with their own text; item changed reloads, at 1280, 770 and 375 px" })}\n`);
} finally {
  await browser.close();
}
