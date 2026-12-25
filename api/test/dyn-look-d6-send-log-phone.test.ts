// OL-09 "Connection log is readable on a phone without sideways scroll": the real panel and its script in Chromium.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import { browserArgs } from "./helpers/browser-args";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const id = "3f0c5b9e-7a51-4c1e-9d0c-1f6a2b3c4d5e", quote = "lgq_00000000000000000000000041";
const connector = { name: "Partner", id, kind: "web", web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] } };
const sends = [{ at: Date.UTC(2026, 11, 17, 10), moment: "payment_info_added", event: "PaymentInformationAddedByVisitor", outcome: "refused",
  http_status: 400, reason: "HTTP 400 · the_event_name_is_not_known_to_this_account", attempt: 1, test: true }];

describe.skipIf(!existsSync(chromium.executablePath()))("the last 50 sends", () => {
  let browser: Browser, page: Page;
  beforeAll(async () => {
    const sql = createDb();
    sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (41, ?, 'First', 'quote_funnel', '[]')").run(quote);
    sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (41, 'connectors', ?)")
      .run(JSON.stringify({ v: 1, connectors: [connector], plan: [] }));
    const panel = await renderConnectorsPanel({ db: env(sql).DB, quoteId: 41 }, {});
    sql.close();
    browser = await chromium.launch({ args: browserArgs });
    page = await browser.newPage();
    await page.route("**/*", route => route.request().url().endsWith("/sends")
      ? route.fulfill({ json: sends })
      : route.fulfill({ contentType: "text/html", body: `<!doctype html><meta name="viewport" content="width=device-width"><style>
          .table{width:100%;border-collapse:collapse}.table th,.table td{padding:12px 16px;text-align:left}.table th{white-space:nowrap}</style>
          ${panel}<script>${CONNECTORS_SCRIPT}</script>` }));
  }, 60_000);
  afterAll(async () => { await browser?.close(); });

  const open = async (width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("http://localhost/panel");
    await page.locator(`[data-l11-card="${id}"]`).getByRole("button", { name: "Edit" }).click();
    const table = page.locator("[data-l11-editor] table", { has: page.locator("caption", { hasText: "Last 50 sends" }) });
    await table.locator("td").nth(5).waitFor({ state: "attached" });
    return table;
  };

  it.each([320, 375])("stands in named lines at %i, nothing to scroll sideways", async width => {
    const table = await open(width);
    const box = await table.evaluate((el: any) => [el.parentNode.scrollWidth, el.parentNode.clientWidth]);
    expect(box[0]).toBeLessThanOrEqual(box[1]!);
    const lines = await table.locator("td").evaluateAll((all: any[]) => all.map(td => [td.dataset.label, Math.round(td.getBoundingClientRect().left)]));
    expect(lines.map(line => line[0])).toEqual(["Time (UTC)", "Moment", "Event", "Answer", "Reason", "Test"]);
    expect(new Set(lines.map(line => line[1])).size).toBe(1);
  });

  it("stays a table with its header at 1280", async () => {
    const table = await open(1280);
    const tops = await table.locator("td").evaluateAll((all: any[]) => all.map(td => Math.round(td.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    expect(await table.locator("th").first().evaluate((el: any) => el.getBoundingClientRect().height)).toBeGreaterThan(10);
  });
});
