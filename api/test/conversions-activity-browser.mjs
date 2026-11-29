// Real-browser check of the Activity and Controls screens inside the real admin
// layout, with the committed bundle and every service answer stubbed locally.
// Run: node test/conversions-activity-browser.mjs  (optional SCREENSHOT_DIR=…)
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

const context = {
  schema_version: "cms_conversions_ui_context.v2",
  workspace_id: "0198f0aa-0000-7000-8000-000000000084",
  role: "accountable_owner",
  capabilities: ["conversions.view", "activity.replay", "controls.manage", "ownership.manage"],
  account_scope: [{ account_id: "account_one", currency: "USD" }],
  reporting_currency: "USD",
  time_zone: "UTC",
  recipient_scope: [{ recipient_id: "0198f0aa-0000-7000-8000-000000000085", display_label: "operator@example.test" }],
};
const health = {
  status: "degraded",
  actionable_error: "Delivery remote_accept_response_lost needs operator review",
  actionable_error_at: "2026-11-28T10:00:00.000Z",
  window_days: 7,
  stuck_count: 1,
  alerts: [{ code: "delivery_failures", severity: "error", count: 3, latest_at: "2026-11-28T09:00:00.000Z", message: "m" }],
  last_success_at: "2026-11-29T08:00:00.000Z",
  backlog_count: 0,
};
const replay = {
  replay_id: "0198f0aa-0000-7000-8000-0000000000a1",
  mode: "external_redelivery", status: "queued", estimated_count: 3, actual_count: 0, generation: 2,
  requested_at: "2026-11-29T09:00:00.000Z", completed_at: null, error_code: null,
  progress: { total: 3, redelivered: 1, skipped: 1, failed: 0 }, hold_reason: "replay_switch_off",
};
const page = (items) => ({ items, next_cursor: null });
const json = (value, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(value) });

function layoutHtml(section) {
  return adminLayout({
    title: "Conversions",
    activePath: `/admin/conversions/${section}`,
    content: `<div id="ko-conversions-root" data-page="${section}" data-bootstrap-active="false"></div>`,
    stylesheets: [`/assets/admin/conversions/${cssName}`],
    moduleScripts: [`/assets/admin/conversions/${jsName}`],
    conversionsUiEnabled: true,
  });
}

const reporterContext = { ...context, role: "reporter", capabilities: ["conversions.view", "reporting.view"] };
const forbidden = json({ error: "Forbidden" }, 403);

async function openPage(browser, { width, height = 900, section, slowMs = 0, clock = false, reporter = false, manager = false }) {
  const calls = [];
  const tab = await browser.newPage({ viewport: { width, height } });
  if (clock) await tab.clock.install({ time: new Date("2026-11-29T10:00:00.000Z") });
  await tab.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    calls.push({ method, path: url.pathname, search: url.search, body: request.postData() });
    if (request.resourceType() === "document") return route.fulfill({ status: 200, contentType: "text/html", body: layoutHtml(section) });
    if (url.pathname.endsWith(jsName)) return route.fulfill({ status: 200, contentType: "text/javascript", body: js });
    if (url.pathname.endsWith(cssName)) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    const p = url.pathname.replace("/api/admin/conversions", "");
    if (p === "/ui-context") {
      return route.fulfill(json(reporter ? reporterContext
        : manager ? { ...context, capabilities: [...context.capabilities, "connections.manage"] } : context));
    }
    if (reporter && (p === "/v1/audit" || p === "/v1/dead-letters" || p === "/v1/replays" || p === "/provider-approval-health")) return route.fulfill(forbidden);
    if (p === "/provider-approval-health") return route.fulfill(json({ schema_version: "cms_provider_approval_health.v1", items: [] }));
    if (["/v1/runs", "/v1/events", "/v1/deliveries"].includes(p)) {
      if (slowMs > 0) await new Promise((resolve) => setTimeout(resolve, slowMs));
      return route.fulfill(json(page([])));
    }
    if (p === "/v1/connections") return route.fulfill(json(page([])));
    if (p === "/v1/activity/health") return route.fulfill(json({ result: health }));
    if (p === "/health-review" && method === "GET") return route.fulfill(json({ review: null, can_review: true }));
    if (p === "/health-review" && method === "POST") {
      const body = JSON.parse(request.postData() ?? "{}");
      return route.fulfill(json({ review: { reviewed_through: body.reviewed_through, reviewed_by: "p", reviewed_at: body.reviewed_through, row_version: 1 }, can_review: true }));
    }
    if (p === "/v1/dead-letters") {
      return route.fulfill(json({ result: { items: [{
        id: "dl1", source: "Example Partner postback", platform: "meta", code: "prepare_failed",
        first_seen: "2026-11-28T08:00:00.000Z", last_seen: "2026-11-28T09:00:00.000Z", summary: "The send could not be prepared.",
      }] } }));
    }
    if (p === "/v1/dead-letters/dl1/resend" && method === "POST") return route.fulfill(json({ result: { status: "queued" } }));
    if (p === "/v1/replays" && method === "GET") return route.fulfill(json({ result: { items: [replay] } }));
    if (p === `/v1/replays/${replay.replay_id}`) {
      return route.fulfill(json({ result: { ...replay, items: [
        { delivery_id: "d1", outcome: "skipped", code: "outcome_unknown_unsafe", at: "2026-11-29T09:01:00.000Z" },
        { delivery_id: "d2", outcome: "redelivered", code: null, at: "2026-11-29T09:01:00.000Z" },
      ] } }));
    }
    if (p === "/v1/audit") {
      const before = url.searchParams.get("cursor");
      return route.fulfill(json({ result: before === null
        ? { items: [
          { audit_id: "a2", created_at: "2026-11-29T09:00:00.000Z", actor_email: "owner@example.test", action: "control_update", resource_type: "system_control", resource_id: "replay_backfill", safe_metadata: { value: true } },
          { audit_id: "a1", created_at: "2026-11-29T08:00:00.000Z", actor_id: "p1", action: "flow_publish", resource_type: "flow", resource_id: "f1" },
        ], next_cursor: "c-page-2" }
        : { items: [{ audit_id: "a0", created_at: "2026-11-28T08:00:00.000Z", actor_id: "p1", action: "connection_create" }], next_cursor: null } }));
    }
    if (p === "/v1/controls" && method === "GET") return route.fulfill(json({ controls: [] }));
    if (p.startsWith("/v1/controls/") && method === "PATCH") {
      const body = JSON.parse(request.postData() ?? "{}");
      return route.fulfill(json({ result: { control_key: p.split("/").at(-1), value: body.value, row_version: 1, updated_at: "2026-11-29T10:00:00.000Z" } }));
    }
    if (p === "/v1/ownership") return route.fulfill(json(page([])));
    return route.fulfill(json({ error: { code: "not_found" } }, 404));
  });
  await tab.goto(`https://cms.test/admin/conversions/${section}`);
  return { tab, calls };
}

/** The element a real click at the centre of `locator` would hit must be inside it. */
async function assertClickReaches(tab, locator, label) {
  const handle = await locator.elementHandle();
  assert(handle, `${label} is missing`);
  const reaches = await handle.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && (hit === element || element.contains(hit));
  });
  assert.equal(reaches, true, `${label}: a click at its centre lands on another element (for example the menu)`);
}

async function assertNoSideScroll(tab, width) {
  const scrollWidth = await tab.evaluate(() => document.scrollingElement.scrollWidth);
  assert(scrollWidth <= width + 1, `page scrolls sideways at ${width}px (${scrollWidth})`);
}

async function shot(tab, name) {
  if (SCREENSHOT_DIR) await tab.screenshot({ path: join(SCREENSHOT_DIR, `${name}.png`), fullPage: true });
}

const browser = await chromium.launch({ headless: true });
const results = {};
try {
  // #17: a tab switches at once, even while Activity is still loading.
  {
    const { tab } = await openPage(browser, { width: 1280, section: "activity", slowMs: 2500 });
    await tab.getByRole("tab", { name: "Deliveries" }).waitFor();
    assert.equal(await tab.locator(".ko-loading").count(), 1, "Activity should still be loading");
    await tab.getByRole("tab", { name: "Deliveries" }).click();
    await tab.getByRole("heading", { name: "Destination deliveries" }).waitFor({ timeout: 800 });
    assert.equal(await tab.getByRole("tab", { name: "Deliveries" }).getAttribute("aria-selected"), "true");
    assert.equal(await tab.locator(".ko-loading").count(), 1, "the switch must not wait for loading");
    await tab.getByRole("tab", { name: "Runs" }).focus();
    await tab.keyboard.press("ArrowRight");
    await tab.getByRole("heading", { name: "Canonical record identities" }).waitFor({ timeout: 800 });
    results.tabs = "switch immediately during loading; arrow keys move between tabs";
    await tab.close();
  }

  // #16 health alerts, banner and Mark reviewed; #1 replay progress with polling; #5; #6.
  for (const width of [1280, 770, 375]) {
    const { tab, calls } = await openPage(browser, { width, section: "activity", clock: true });
    const banner = tab.locator(".ko-attention-banner");
    await banner.getByText("Needs a look: 1 health alert and 1 conversion waiting to be re-sent.").waitFor();
    await tab.getByText("3 deliveries failed in the last 7 days.").waitFor();
    await tab.getByText("Delivery remote_accept_response_lost needs operator review").waitFor();
    await shot(tab, `activity-health-${width}`);
    await assertNoSideScroll(tab, width);
    await tab.getByRole("button", { name: "Mark reviewed" }).click();
    await tab.getByText("Marked as reviewed. Anything newer will still show here.").waitFor();
    const review = calls.find((call) => call.path === "/api/admin/conversions/health-review" && call.method === "POST");
    assert.deepEqual(JSON.parse(review.body), { reviewed_through: "2026-11-28T10:00:00.000Z" });
    assert.equal(await tab.getByText("3 deliveries failed in the last 7 days.").count(), 0);
    assert.equal(await tab.getByText("Delivery remote_accept_response_lost needs operator review").count(), 0);
    await banner.getByText("Needs a look: 1 conversion waiting to be re-sent.").waitFor();

    await tab.getByRole("tab", { name: "Replay" }).click();
    await tab.getByRole("heading", { name: "Recent replays" }).waitFor();
    await tab.getByText("Waiting: the Replay switch on the Controls page is off.").first().waitFor();
    await tab.getByText("2 of 3 done: 1 sent again, 1 skipped, 0 failed").first().waitFor();
    const listCalls = () => calls.filter((call) => call.path === "/api/admin/conversions/v1/replays").length;
    const before = listCalls();
    // runFor fires every timer due in the window, including the polling timer that
    // Preact's effect (itself on the fake clock) creates after the list renders.
    await tab.clock.runFor(11_000);
    for (let attempt = 0; attempt < 20 && listCalls() === before; attempt += 1) await tab.waitForTimeout(50);
    assert(listCalls() > before, "a queued replay must be polled every 10 seconds");
    await tab.getByRole("button", { name: "Details" }).click();
    await tab.getByText("We could not tell if the last send arrived, so sending again could count it twice.").waitFor();
    await shot(tab, `activity-replay-${width}`);
    await assertNoSideScroll(tab, width);

    await tab.getByRole("tab", { name: /Needs attention/u }).click();
    await tab.getByRole("heading", { name: "Needs attention" }).waitFor();
    await tab.getByRole("button", { name: "Re-send…" }).click();
    const confirm = tab.getByRole("button", { name: "Confirm re-send" });
    await confirm.waitFor();
    await assertClickReaches(tab, confirm, `re-send confirm at ${width}px`);
    await shot(tab, `activity-resend-confirm-${width}`);
    await confirm.click();
    await tab.getByText("Sent back for delivery. Check the Deliveries tab in a few minutes.").waitFor();
    const resend = calls.find((call) => call.path === "/api/admin/conversions/v1/dead-letters/dl1/resend");
    assert.equal(resend.method, "POST");
    assert.deepEqual(JSON.parse(resend.body), {});

    await tab.getByRole("tab", { name: "Audit log" }).click();
    await tab.getByText("owner@example.test").waitFor();
    await tab.getByText("system control replay_backfill").waitFor();
    await tab.getByRole("button", { name: "Older" }).click();
    await tab.getByText("connection create").waitFor();
    assert(calls.some((call) => call.path === "/api/admin/conversions/v1/audit" && call.search.includes("cursor=c-page-2")));
    assert.equal(await tab.getByRole("button", { name: "Older" }).count(), 0);
    await shot(tab, `activity-audit-${width}`);
    await assertNoSideScroll(tab, width);
    await tab.close();
  }
  results.activity = "banner, alerts, Mark reviewed, replay list + 10 s polling + details, re-send with confirm, audit paging at 1280 and 375 px";

  // R4-8 + audit.read: a reporter sees "You don't have permission" (never
  // "Not available yet"), no misleading count, and no approval list request.
  for (const width of [1280, 770, 375]) {
    const { tab, calls } = await openPage(browser, { width, section: "activity", reporter: true });
    await tab.getByRole("tab", { name: "Audit log" }).click();
    await tab.getByText("You don't have permission to see the audit log. Only people who can manage connections can see it.").waitFor();
    assert.equal(await tab.getByText(/Not available yet/u).count(), 0, "a refusal is not 'not available yet'");
    await shot(tab, `activity-audit-no-permission-${width}`);
    await assertNoSideScroll(tab, width);
    const attention = tab.getByRole("tab", { name: /Needs attention/u });
    assert.equal((await attention.textContent()).trim(), "Needs attention", "no count when the list is refused");
    await attention.click();
    await tab.getByText("You don't have permission to see this. Ask the accountable owner if you need it.").waitFor();
    assert.equal(await tab.getByText("Nothing needs attention.").count(), 0, "a refused list must not claim zero");
    await tab.getByRole("tab", { name: "Replay" }).click();
    await tab.getByRole("heading", { name: "Recent replays" }).waitFor();
    await tab.locator("#activity-recent-replays ~ p").filter({ hasText: "You don't have permission to see this." }).first().waitFor();
    assert.equal(await tab.getByText(/Not available yet/u).count(), 0);
    assert.equal(calls.some((call) => call.path === "/api/admin/conversions/provider-approval-health"), false,
      "people without connections.manage never ask for the approval list");
    await tab.close();
  }
  {
    const { tab, calls } = await openPage(browser, { width: 1280, section: "activity", manager: true });
    await tab.getByRole("tab", { name: "Audit log" }).waitFor();
    for (let attempt = 0; attempt < 40 && !calls.some((call) => call.path === "/api/admin/conversions/provider-approval-health"); attempt += 1) await tab.waitForTimeout(50);
    assert.equal(calls.some((call) => call.path === "/api/admin/conversions/provider-approval-health"), true,
      "people with connections.manage get the approval list");
    await tab.close();
  }
  results.permissions = "reporter: audit, Needs attention and replays say no permission (no count, no 'not available yet') and no approval list request at 1280, 770 and 375 px; manager gets the approval list";

  // #13 + #18: never-set emergency stop, and the confirm dialog above the menu at 770/1280/375 px.
  for (const width of [770, 1280, 375]) {
    const { tab, calls } = await openPage(browser, { width, section: "controls" });
    const card = tab.locator(".ko-control-card").filter({ hasText: "Global emergency stop" });
    await card.getByText("Stopped (never set)").waitFor();
    assert.equal(await tab.getByRole("tab", { name: "Offer ownership" }).count(), 1);
    await card.getByRole("button", { name: "Resume processing…" }).click();
    const confirm = tab.getByRole("button", { name: "Confirm change" });
    await confirm.waitFor();
    await assertClickReaches(tab, confirm, `Confirm change at ${width}px`);
    await shot(tab, `controls-confirm-${width}`);
    await confirm.click();
    await tab.getByText("Global emergency stop changed and audited.").waitFor();
    const patch = calls.find((call) => call.method === "PATCH");
    assert.equal(patch.path, "/api/admin/conversions/v1/controls/global_emergency_stop");
    assert.deepEqual({ ...JSON.parse(patch.body), reason: "x" }, { value: false, row_version: 0, reason: "x" });
    await assertNoSideScroll(tab, width);
    await tab.close();
  }
  results.controls = "never-set stop shows Stopped (never set); Confirm change receives the click at 770, 1280 and 375 px";

  // #6: a checkbox and its label sit on one line, even inside a wizard card.
  {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 400 } });
    await tab.setContent(`<style>${css}</style><div class="ko-wizard-card"><label class="ko-checkbox"><input type="checkbox"><span>Find our visitor for each conversion</span></label></div>`);
    const geometry = await tab.evaluate(() => {
      const input = document.querySelector("input").getBoundingClientRect();
      const label = document.querySelector("span").getBoundingClientRect();
      return { inputTop: input.top, inputWidth: input.width, labelTop: label.top, labelLeft: label.left, inputRight: input.right };
    });
    assert(Math.abs(geometry.inputTop - geometry.labelTop) < 8, `checkbox is not on the label's line: ${JSON.stringify(geometry)}`);
    assert(geometry.inputWidth <= 24, `checkbox is stretched: ${geometry.inputWidth}px`);
    assert(geometry.labelLeft >= geometry.inputRight, "label must follow the checkbox");
    results.checkbox = "checkbox and label on one line";
    await tab.close();
  }

  process.stdout.write(JSON.stringify({ result: "PASS", ...results }) + "\n");
} finally {
  await browser.close();
}
