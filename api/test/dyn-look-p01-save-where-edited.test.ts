import { chromium, type Page } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const quote = 61; // Synthetic quote from seed().
const slot = '#lg-funnel-root [data-frame-region="section_slot"]';

async function fixture() {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  return db;
}

it("R6A-12 · Flow saves and retains a previously placed screen's settings after removal", async () => {
  const db = await fixture();
  const path = api + "/dyn/l12/flow?quote_id=" + quote;
  const settings = { v: 1, screens: [{ section: SEC.b, report_name: "Follow up" }] };
  const first = await call(db, "PUT", path, settings);
  expect(first.status, JSON.stringify(first.json)).toBe(200);

  // Remove just the placement. Flow still owns the row, including its report name.
  db.prepare(`DELETE FROM leadgen_funnel_variant_sections WHERE section_id =
    (SELECT id FROM leadgen_sections WHERE public_id = ?)`).run(SEC.b);
  const opened = await call(db, "GET", path);
  expect(opened.status).toBe(200);
  expect(opened.json.screens).not.toContainEqual(expect.objectContaining({ public_id: SEC.b }));
  expect(opened.json.settings).toEqual(settings);

  // Save what Flow just loaded. Changing another field already bypasses the refusal.
  const saved = await call(db, "PUT", path, opened.json.settings);
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(saved.json.settings).toEqual(settings);
  const reopened = await call(db, "GET", path);
  expect(reopened.status).toBe(200);
  expect(reopened.json.settings).toEqual(settings);
});

async function checkBarePage(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  expect((await page.reload())?.status()).toBe(200);
  const column = page.locator(slot);
  const screen = column.locator(`[data-lg-section-id="${SEC.a}"]`);
  await screen.locator(".lg-headline").first().waitFor({ state: "visible" });
  const box = await column.boundingBox();
  expect(box?.height, `visible question column at ${width}`).toBeGreaterThan(0);
  const cards = await page.locator(slot + ".lg-frame-slot--card").evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().toJSON()));
  expect.soft(cards, `section_slot card boxes at ${width}`).toEqual([]);

  // D-13 · Sections are designless. A layout wrapper may remain for stack spacing,
  // but None must also remove the surface and inset actually painted around the questions.
  const surfaces = await screen.locator(".lg-question-card").evaluateAll(nodes => nodes.map(node => {
    const css = node.ownerDocument.defaultView!.getComputedStyle(node);
    return { fill: css.backgroundColor, image: css.backgroundImage, border: css.borderWidth,
      shadow: css.boxShadow, padding: css.padding };
  }));
  for (const surface of surfaces) {
    expect.soft(surface, `question surface at ${width}`).toEqual({
      fill: "rgba(0, 0, 0, 0)", image: "none", border: "0px", shadow: "none", padding: "0px",
    });
  }

  if (width === 1280) {
    expect.soft(box).toMatchObject({ width: 430, x: (width - 430) / 2 });
    // The column behind the questions must remain visible against the page gutters.
    const band = await page.locator("#lg-funnel-root .lg-frame-background").evaluate(node => {
      const view = node.ownerDocument.defaultView!;
      const css = view.getComputedStyle(node, "::after");
      return { width: css.width, height: parseFloat(css.height), fill: css.backgroundColor,
        gutter: view.getComputedStyle(node).backgroundColor, visibility: css.visibility };
    });
    expect.soft(band.width).toBe("430px");
    expect.soft(band.height).toBeGreaterThan(0);
    expect.soft(band.visibility).toBe("visible");
    expect.soft(band.fill).not.toBe("rgba(0, 0, 0, 0)");
    expect.soft(band.fill).not.toBe(band.gutter);
  }
}

it("R7-121 · Templates › Card around the questions › None survives reload at 390 and 1280", async () => {
  const db = await fixture();
  const framePath = api + "/funnels/" + FUNNEL + "/frame";
  const initial = await call(db, "PUT", framePath, { frame_config_json: {
    version: 1, template: "centered", section_slot: { card: "card", max_width_px: 430 },
    background: { role: "surface_wash", style: "flat" },
  } });
  expect(initial.status, JSON.stringify(initial.json)).toBe(200);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', ?, 1)").run(quote);

  const browser = await chromium.launch();
  try {
    // Serve the real editor and visitor routes from the same disposable database.
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    context.setDefaultTimeout(8000);
    const bindings = env(db);
    const visitor = { ...bindings, CACHE: makeKvStub().kv, EDGE_INNER: "1" };
    await context.route("**/*", async route => {
      const req = route.request();
      const url = new URL(req.url());
      const editor = url.origin === "https://editor.invalid" && url.pathname.includes("/admin/leadgen/");
      const live = url.origin === "https://visitor.example" &&
        (url.pathname === "/lg" || url.pathname.startsWith("/lg/runtime/"));
      if (!editor && !live) return route.abort();
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const response = editor
        ? await admin.request(url.pathname + url.search, {
          method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
        }, bindings, ctx)
        : await leadgenPublicRouter.request(req.url(), { headers: { Cookie: "ko_sid=test" } }, visitor, ctx);
      await Promise.all(promises);
      await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
        body: Buffer.from(await response.arrayBuffer()) });
    });
    const page = await context.newPage();
    expect((await page.goto("https://visitor.example/lg"))?.status()).toBe(200);
    const original = page.locator(slot + ".lg-frame-slot--card .lg-question-card:visible").first();
    expect((await original.boundingBox())?.height, "initial card").toBeGreaterThan(0);

    const editor = await context.newPage();
    const url = `https://editor.invalid/admin/leadgen/quotes/${quote}/edit?inspector=2#tab=templates`;
    expect((await editor.goto(url))?.status()).toBe(200);
    const templates = editor.locator('[data-panel="templates"]');
    const background = templates.locator('[data-tplbox-pick="background"]');
    const choice = templates.locator('[data-tplbox-panel="background"] [data-frame-key="section_slot.card"]');
    await background.click();
    expect(await choice.inputValue()).toBe("card");
    await choice.selectOption({ label: "None" });
    const [put] = await Promise.all([
      editor.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === framePath),
      editor.locator("#lg-variant-save").click(),
    ]);
    expect(put.status(), await put.text()).toBe(200);
    await editor.locator("#lg-quote-ok").waitFor({ state: "visible" });
    await editor.reload();
    await background.click();
    expect.soft(await choice.locator("option:checked").innerText()).toBe("None");
    for (const width of [390, 1280]) await checkBarePage(page, width);
  } finally {
    await browser.close();
  }
}, 45_000);
