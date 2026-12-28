import { recordedPage } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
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
    await templates.getByRole("group", { name: "Question card" }).getByRole("button", { name: "None", exact: true }).click();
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

const framePath = api + "/funnels/" + FUNNEL + "/frame";
const themePath = api + "/funnels/" + FUNNEL + "/theme";
const visitorUrl = "https://visitor.example/lg";

async function frameFixture(card: "card" | "bare", withLook = false) {
  const db = await fixture();
  const frame = {
    version: 1, template: "centered", section_slot: { card, max_width_px: 430 },
    // 837190d97 maps an explicit flat style to frame_background.place.variant.
    background: { role: "surface_wash" }, mobile: { side_margin_px: 0 },
  };
  const saved = await call(db, "PUT", framePath, { frame_config_json: frame });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  // Vary only the presence of a stored look, without prescribing any horizontal spacing.
  const looks = { headline: { "text.weight": 500 } };
  if (withLook) {
    const theme = await call(db, "PUT", themePath, { looks });
    expect(theme.status, JSON.stringify(theme.json)).toBe(200);
  }
  expect((await call(db, "GET", themePath + "?looks=1")).json.looks).toEqual(withLook ? looks : {});
  expect((await call(db, "GET", framePath)).json.frame_config).toMatchObject(frame);
  return db;
}

async function openVisitor(db: ReturnType<typeof seed>) {
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', ?, 1)").run(quote);

  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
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
  const response = await page.goto(visitorUrl);
  expect(response?.status()).toBe(200);
  return { page, response: response! };
}

async function openThemeCard(editor: Page) {
  // T125 mounts the frame's Question card bar in Layout.
  await editor.locator('[data-template-view="layout"]').click();
  await editor.locator('[data-tplbox-pick="background"]').click();
  return editor.locator('[data-tplbox-panel="background"] [data-el-bar][aria-label="Question card"]');
}

it("R7-121 · Theme › Card around the questions › None, top Save", async () => {
  const db = await frameFixture("card");
  const { page } = await openVisitor(db);
  const original = page.locator(slot + ".lg-frame-slot--card .lg-question-card:visible").first();
  expect((await original.boundingBox())?.height, "initial card").toBeGreaterThan(0);

  const editor = await page.context().newPage();
  const url = `https://editor.invalid/admin/leadgen/quotes/${quote}/edit?inspector=2#tab=templates`;
  expect((await editor.goto(url))?.status()).toBe(200);
  const card = await openThemeCard(editor);
  await card.getByRole("button", { name: "Card", pressed: true }).waitFor();
  await card.getByRole("button", { name: "None" }).click();
  await card.getByRole("button", { name: "None", pressed: true }).waitFor();

  // Keep the PUT pending until we have checked the status. The real router handles it on release.
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await editor.route("**" + framePath, async route => {
    if (route.request().method() === "PUT") await pending;
    await route.fallback();
  });
  const saved = editor.locator("#lg-quote-ok");
  const shown = saved.waitFor({ state: "visible" });
  const request = editor.waitForRequest(req => req.method() === "PUT" && new URL(req.url()).pathname === framePath);
  const first = Promise.race([request, shown]);
  try {
    await editor.locator("#lg-variant-save").click();
    const put = await first;
    expect(put, "Top Save showed Saved without sending the frame PUT").toBeDefined();
    expect(put!.postDataJSON()).toMatchObject({ frame_config_json: { section_slot: { card: "bare" } } });
    expect(await saved.isVisible(), "Saved while the frame PUT is pending").toBe(false);
    const returned = editor.waitForResponse(response => response.request() === put);
    release();
    const response = await Promise.race([returned, shown]);
    expect(response?.status(), "The frame PUT must succeed before Saved").toBe(200);
  } finally {
    release();
  }
  await shown;
  expect(await saved.innerText()).toMatch(/^Saved\b/);
  expect((await call(db, "GET", framePath)).json.frame_config).toMatchObject({ section_slot: { card: "bare" } });
  expect((await editor.reload())?.status()).toBe(200);
  const reopened = await openThemeCard(editor);
  await reopened.getByRole("button", { name: "None", pressed: true }).waitFor();
  for (const width of [390, 1280]) await checkBarePage(page, width);
}, 45_000);

it("R7-121 · None on phones keeps equal gutters", async () => {
  const db = await frameFixture("bare", true);
  const { page } = await openVisitor(db);
  for (const width of [390, 375]) {
    await checkBarePage(page, width);
    // Measure the actual question content inside the transparent wrapper.
    const heading = page.locator(`${slot} [data-lg-section-id="${SEC.a}"] .lg-headline`).first();
    const { left, right } = await heading.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: node.ownerDocument.defaultView!.innerWidth - rect.right };
    });
    const label = `question at ${width}: left ${left}px, right ${right}px`;
    expect.soft(left, label).toBeGreaterThan(0);
    expect.soft(right, label).toBeGreaterThan(0);
    expect.soft(Math.abs(left - right), label).toBeLessThanOrEqual(1);
  }
}, 45_000);

it("R7-121 · a funnel with no stored look is unchanged", async () => {
  const db = await frameFixture("bare");
  const { page, response } = await openVisitor(db);
  // Live identity only. Captured from /lg and its runtime on 4a5900554 with this zero-margin frame.
  const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
  expect.soft(sha256(recordedPage(await response.text()))).toBe("7fc28bb5b3382b5a59b6def6ad99266a327655f2d35818f6be888f67a3e0eb8a");
  // This fixture loads only inline styles, including one added by the runtime at boot.
  const root = page.locator('#lg-funnel-root[data-lg-ready="1"]');
  type Sheet = { ownerNode: { textContent: string | null } | null };
  const sheets = await root.evaluate(node => Array.from(node.ownerDocument.styleSheets,
    (sheet: Sheet) => sheet.ownerNode?.textContent ?? ""));
  expect.soft(sheets.map(sha256)).toEqual([
    "137cc40c08bb1f9c3a24155a02a4dac1f3018c3d4124bc3bd3f743df6853769c", // dynamic theme
    "2b7e8521c7fc1573b8f472b96cc191fbf4b310b54fee88951cf2a66a2d95788d", // page
    "7464173d20e4bd186b6cbf2a53e09bbca56739bc7cd321e255233d5b5279422f", // runtime image sizing
    "56280063a4d7bd5ecde67d3cef5b73c5a9cbb060d8f610a21bd0c6044c97b4f2", // frame
  ]);
  await checkBarePage(page, 390);
}, 45_000);

it("R7-121 · the None inset never leaks", async () => {
  // Live identity from /lg on 121ebe204. Card keeps its own phone padding. With None,
  // the content padding and negative card margins cancel, leaving just the slot margin.
  const baselines = [
    { card: "card", margin: 0, inset: 20, widths: { 390: "390px", 375: "375px" },
      frameSha: "56280063a4d7bd5ecde67d3cef5b73c5a9cbb060d8f610a21bd0c6044c97b4f2" },
    { card: "bare", margin: 12, inset: 12, widths: { 390: "366px", 375: "351px" },
      frameSha: "01fbfeb0158d1161873c41ed093d400438b8282c27759c1133f96c7d9516d36d" },
  ] as const;
  for (const { card, margin, inset, widths, frameSha } of baselines) {
    const db = await frameFixture(card, true);
    if (margin > 0) {
      const frame = (await call(db, "GET", framePath)).json.frame_config;
      if (!frame || typeof frame !== "object") throw new Error("Missing saved frame");
      const saved = await call(db, "PUT", framePath, { frame_config_json: {
        ...frame, mobile: { side_margin_px: margin },
      } });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      expect((await call(db, "GET", framePath)).json.frame_config).toMatchObject({
        section_slot: { card }, mobile: { side_margin_px: margin },
      });
      expect((await call(db, "GET", themePath + "?looks=1")).json.looks).toEqual({ headline: { "text.weight": 500 } });
    }
    const { page } = await openVisitor(db);
    for (const width of [390, 375] as const) {
      await page.setViewportSize({ width, height: 900 });
      expect((await page.reload())?.status()).toBe(200);
      const column = page.locator(slot);
      const heading = column.locator(`[data-lg-section-id="${SEC.a}"] .lg-headline`).first();
      await heading.waitFor({ state: "visible" });
      const label = `${card} with ${margin}px phone margin at ${width}`;
      const insets = await heading.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: node.ownerDocument.defaultView!.innerWidth - rect.right };
      });
      expect.soft(insets, label).toEqual({ left: inset, right: inset });
      const css = await column.evaluate(node => {
        const style = node.ownerDocument.defaultView!.getComputedStyle(node);
        return { width: style.width, marginLeft: style.marginLeft, marginRight: style.marginRight,
          paddingLeft: style.paddingLeft, paddingRight: style.paddingRight };
      });
      expect.soft(css, label).toEqual({
        width: widths[width], marginLeft: `${margin}px`, marginRight: `${margin}px`,
        paddingLeft: "0px", paddingRight: "0px",
      });
      const frame = await page.locator("#lg-funnel-root > style").textContent();
      expect.soft(createHash("sha256").update(frame ?? "").digest("hex"), label).toBe(frameSha);
    }
  }
}, 45_000);

it("R7-121 · None at zero phone margin keeps equal gutters in every place", async () => {
  const db = await frameFixture("bare", true);
  const { page } = await openVisitor(db);
  const editor = await page.context().newPage();
  const url = `https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=${quote}`;
  const question = `${slot} [data-lg-section-id="${SEC.a}"] .lg-headline`;

  for (const width of [390, 375]) {
    async function check(place: string, view: Page | ReturnType<Page["frameLocator"]>) {
      const heading = view.locator(question).first();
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

    await page.setViewportSize({ width, height: 900 });
    expect((await page.reload())?.status(), `visitor page at ${width}`).toBe(200);
    await check("visitor page", page);

    // P07 M2 opens on the editable canvas. Size only the host's phone viewports.
    expect((await editor.goto(url))?.status(), `editor at ${width}`).toBe(200);
    await editor.addStyleTag({ content: `
      .studio-cell-canvas { width: 100% !important }
      #lg-studio-canvas-frame, [data-overlay-page="phone"] iframe, .studio-play-surface iframe { width: ${width}px !important }
    ` });
    await check("editor canvas", editor.frameLocator("#lg-studio-canvas-frame:visible"));

    await editor.locator("[data-preview-show]").click();
    await check("Preview", editor.frameLocator('[data-overlay-page="phone"] iframe:visible'));
    await editor.locator("[data-overlay-close]").click();

    await editor.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').click();
    await editor.locator("[data-timing-open]").click();
    await editor.locator("[data-timing-play]").click();
    await editor.locator("[data-timing-status]", { hasText: "Playing" }).waitFor({ state: "visible" });
    const play = editor.frameLocator(".studio-play-surface iframe:visible");
    await check("Play", play.frameLocator('iframe[title="Playing screen"]:visible'));
  }
}, 45_000);

async function openBodySize(editor: Page) {
  await editor.locator('[data-template-view="settings"]').click();
  await editor.locator('[data-insp-screen="theme-fonts"]').click();
  const fonts = editor.locator('[data-insp-entry="theme-fonts"]');
  await fonts.getByRole("tab", { name: "Sizes", exact: true }).click();
  return fonts.getByRole("group", { name: "Body text size", exact: true });
}

async function editBodySize(alsoChangeFrame: boolean) {
  const db = await frameFixture("card");
  const { page } = await openVisitor(db);
  const editor = await page.context().newPage();
  const url = `https://editor.invalid/admin/leadgen/quotes/${quote}/edit?inspector=2#tab=templates`;
  expect((await editor.goto(url))?.status()).toBe(200);
  if (alsoChangeFrame) {
    const card = await openThemeCard(editor);
    await card.getByRole("button", { name: "Card", pressed: true }).waitFor();
    await card.getByRole("button", { name: "None" }).click();
    await card.getByRole("button", { name: "None", pressed: true }).waitFor();
  }
  const size = await openBodySize(editor);
  await size.getByRole("button", { name: "Small", pressed: false }).click();
  await size.getByRole("button", { name: "Small", pressed: true }).waitFor();
  return { db, editor };
}

// D-01 top Save and D-13 Templates › Settings. Hold the theme write so the
// banner cannot claim success while any step is pending.
async function topSave(editor: Page, failTheme: boolean) {
  const ok = editor.locator("#lg-quote-ok");
  const error = editor.locator("#lg-quote-error");
  const successes = await ok.evaluateHandle(node => {
    const messages: string[] = [];
    const view = node.ownerDocument.defaultView!;
    new view.MutationObserver(() => {
      if (node.getClientRects().length && view.getComputedStyle(node).visibility === "visible") {
        messages.push(node.textContent ?? "");
      }
    }).observe(node, { attributes: true, childList: true, subtree: true });
    return messages;
  });
  const themeStatuses: number[] = [];
  const frameStatuses: number[] = [];
  editor.on("response", response => {
    if (response.request().method() !== "PUT") return;
    const path = new URL(response.url()).pathname;
    if (path === themePath) themeStatuses.push(response.status());
    if (path === framePath) frameStatuses.push(response.status());
  });
  let started!: () => void, release!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const pending = new Promise<void>(resolve => { release = resolve; });
  await editor.route("**" + themePath, async route => {
    if (route.request().method() !== "PUT") return route.fallback();
    started();
    await pending;
    // The server gives no clue about the edit. The top banner must name it.
    if (failTheme) return route.fulfill({ status: 503, json: { error: "Try again." } });
    await route.fallback();
  });
  await editor.locator("#lg-variant-save").click();
  const result = editor.locator("#lg-quote-ok:visible, #lg-quote-error:visible").first().waitFor();
  try {
    // On the broken path the banner arrives without a PUT. Still check reload.
    await Promise.race([writing, result]);
    expect.soft(await successes.jsonValue(), "Saved before the theme write completed").toEqual([]);
  } finally {
    release();
  }
  await result;
  await editor.locator("#lg-variant-save:enabled").waitFor();
  await editor.unroute("**" + themePath);
  return { ok, error, successes: await successes.jsonValue(), themeStatuses, frameStatuses };
}

it("B2b · top Save saves a Theme-panel edit", async () => {
  const { db, editor } = await editBodySize(false);
  const { ok, themeStatuses } = await topSave(editor, false);
  expect.soft(themeStatuses, "Body text size must be written before Saved").toEqual([200]);
  expect.soft(await ok.isVisible()).toBe(true);
  expect.soft(await ok.innerText()).toMatch(/^Saved\./);
  expect((await editor.reload())?.status()).toBe(200);
  const reopened = await openBodySize(editor);
  const stored = await call(db, "GET", themePath);
  expect(stored.status).toBe(200);
  expect.soft(stored.json.theme).toMatchObject({ typography: { size: "s" } });
  await reopened.getByRole("button", { name: "Small", pressed: true }).waitFor();
}, 45_000);

it("B2b · top Save names both pending edits on Theme refusal and stores both on retry.", async () => {
  const { db, editor } = await editBodySize(true);
  const { ok, error, successes, themeStatuses, frameStatuses } = await topSave(editor, true);
  // T125 puts Question card in Templates. The inspector now runs first,
  // so a Theme refusal must leave the frame draft for the next press.
  expect.soft(frameStatuses).toEqual([]);
  expect.soft(themeStatuses, "The theme write must reach the forced failure").toEqual([503]);
  expect.soft(successes, "Even a temporary success banner is misleading").toEqual([]);
  expect.soft(await ok.isVisible()).toBe(false);
  expect.soft(await error.isVisible()).toBe(true);
  const reason = await error.innerText();
  expect.soft(reason).toMatch(/Unsaved changes in Themes, Templates\./);
  expect.soft(reason).not.toMatch(/(?:^|[.!?]\s+)Saved\./i);
  const stored = await call(db, "GET", themePath);
  expect(stored.status).toBe(200);
  expect(stored.json.theme).toBeNull();
  expect((await call(db, "GET", framePath)).json.frame_config).toMatchObject({ section_slot: { card: "card" } });
  const retry = await topSave(editor, false);
  expect.soft(retry.themeStatuses).toEqual([200]);
  expect.soft(retry.frameStatuses).toEqual([200]);
  expect.soft(await retry.ok.innerText()).toMatch(/^Saved\./);
  expect((await call(db, "GET", framePath)).json.frame_config).toMatchObject({ section_slot: { card: "bare" } });
  expect((await call(db, "GET", themePath)).json.theme).toMatchObject({ typography: { size: "s" } });
}, 45_000);
