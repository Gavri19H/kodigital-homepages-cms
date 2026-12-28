import { recordedPage } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
import { chromium, type FrameLocator, type Page } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

const quote = 61;
const funnel = "/api/admin/leadgen/funnels/" + FUNNEL;
const visitorUrl = "https://visitor.example/lg";

async function unsetMargin(withLook: boolean) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  // D-13 · Card around the questions = None. Leave the phone settings untouched.
  const frame = {
    version: 1, template: "centered", section_slot: { card: "bare", max_width_px: 430 },
    background: { role: "surface_wash", style: "flat" },
  };
  // T81 moves a newly picked Flat into the funnel looks. For the legacy
  // byte comparison start with Flat already stored, so the same PUT keeps it.
  if (!withLook) {
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ version: 1, template: "centered", background: frame.background }), FUNNEL);
  }
  const saved = await call(db, "PUT", funnel + "/frame", { frame_config_json: frame });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const looks = { headline: { "text.weight": 500 } };
  if (withLook) {
    const theme = await call(db, "PUT", funnel + "/theme", { looks });
    expect(theme.status, JSON.stringify(theme.json)).toBe(200);
  }
  const stored = await call(db, "GET", funnel + "/frame");
  expect(stored.json.frame_config).toMatchObject(frame);
  expect(stored.json.frame_config).not.toHaveProperty("mobile.side_margin_px");
  expect((await call(db, "GET", funnel + "/theme?looks=1")).json.looks).toEqual(withLook
    ? { ...looks, frame_background: { "place.variant": "flat" } } : {});

  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', ?, 1)").run(quote);
  const bindings = env(db);
  const visitor = { ...bindings, CACHE: makeKvStub().kv, EDGE_INNER: "1" };
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(8000);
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
  return context.newPage();
}

async function checkGutters(view: Page | FrameLocator, place: string, width: number) {
  // Measure the question box in its own viewport, even inside the nested Play frame.
  const heading = view.locator(`#lg-funnel-root [data-frame-region="section_slot"] [data-lg-section-id="${SEC.a}"] .lg-headline`).first();
  await heading.waitFor({ state: "visible" });
  const { viewport, left, right } = await heading.evaluate(node => {
    const viewport = node.ownerDocument.defaultView!.innerWidth;
    const rect = node.getBoundingClientRect();
    return { viewport, left: rect.left, right: viewport - rect.right };
  });
  const label = `${place} at ${width}: left ${left}px, right ${right}px`;
  // S0, 3344 (1): the editor lays the phone page out at 390 whatever the frame measures, and scales it into the pane.
  expect.soft(viewport, label).toBe(place === "editor canvas" ? 390 : width);
  expect.soft(left, label).toBeGreaterThan(0);
  expect.soft(right, label).toBeGreaterThan(0);
  expect.soft(Math.abs(left - right), label).toBeLessThanOrEqual(1);
}

it("B2b · None with stored looks and an unset phone margin keeps equal positive gutters in all four places", async () => {
  const page = await unsetMargin(true);
  const editor = await page.context().newPage();
  const url = `https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=${quote}`;
  for (const width of [390, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.goto(visitorUrl))?.status()).toBe(200);
    await checkGutters(page, "visitor page", width);

    // P07 M2 opens on the editable canvas. Size only the host's phone viewports.
    expect((await editor.goto(url))?.status()).toBe(200);
    await editor.addStyleTag({ content: `
      .studio-cell-canvas { width: 100% !important }
      #lg-studio-canvas-frame, [data-overlay-page="phone"] iframe, .studio-play-surface iframe { width: ${width}px !important }
    ` });
    await checkGutters(editor.frameLocator("#lg-studio-canvas-frame:visible"), "editor canvas", width);

    await editor.locator("[data-preview-show]").click();
    await checkGutters(editor.frameLocator('[data-overlay-page="phone"] iframe:visible'), "Preview", width);
    await editor.locator("[data-overlay-close]").click();

    await editor.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').click();
    await editor.locator("[data-timing-open]").click();
    await editor.locator("[data-timing-play]").click();
    await editor.locator("[data-timing-status]", { hasText: "Playing" }).waitFor({ state: "visible" });
    const play = editor.frameLocator(".studio-play-surface iframe:visible");
    await checkGutters(play.frameLocator('iframe[title="Playing screen"]:visible'), "Play", width);
  }
}, 45_000);

it("B2b · None without stored looks and with an unset phone margin preserves visitor HTML and CSS", async () => {
  const page = await unsetMargin(false);
  const response = await page.goto(visitorUrl);
  expect(response?.status()).toBe(200);
  // Live identity only. /lg and its inline styles at 80aa9a6cf, plus the same
  // runtime image sizing sheet as the explicit-zero R7-121 fixture.
  const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
  expect.soft(sha256(recordedPage(await response!.text()))).toBe("f980dbf4e578ef28089d97d17a408027575fe170513f64ebbeb9ebc695637f1c");
  const root = page.locator('#lg-funnel-root[data-lg-ready="1"]');
  type Sheet = { ownerNode: { textContent: string | null } | null };
  const sheets = await root.evaluate(node => Array.from(node.ownerDocument.styleSheets,
    (sheet: Sheet) => sheet.ownerNode?.textContent ?? ""));
  expect.soft(sheets.map(sha256)).toEqual([
    "137cc40c08bb1f9c3a24155a02a4dac1f3018c3d4124bc3bd3f743df6853769c", // dynamic theme
    "2b7e8521c7fc1573b8f472b96cc191fbf4b310b54fee88951cf2a66a2d95788d", // page
    "7464173d20e4bd186b6cbf2a53e09bbca56739bc7cd321e255233d5b5279422f", // runtime image sizing
    "8d40147adae5f12f728f3637baa7926b14054261c8c1024b599f3ac9da426f41", // frame
  ]);
}, 45_000);
