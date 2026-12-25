import { chromium, type Page } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

const quote = 61;
const funnel = "/api/admin/leadgen/funnels/" + FUNNEL;
const framePath = funnel + "/frame";
const themePath = funnel + "/theme";
const visitorUrl = "https://visitor.example/lg";

async function fixture(withLook = true) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const frame = {
    version: 1, template: "centered", section_slot: { card: "card", max_width_px: 436 },
    background: { role: "surface_wash", style: "flat" },
  };
  const saved = await call(db, "PUT", framePath, { frame_config_json: frame });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(saved.json.frame_config).not.toHaveProperty("mobile.side_margin_px");
  const looks = { headline: { "text.weight": 600 } };
  if (withLook) {
    const theme = await call(db, "PUT", themePath, { looks });
    expect(theme.status, JSON.stringify(theme.json)).toBe(200);
  }
  expect((await call(db, "GET", themePath + "?looks=1")).json.looks).toEqual(withLook ? looks : {});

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
  return { db, context };
}

async function templateCard(editor: Page) {
  const templates = editor.locator('[data-panel="templates"]');
  await templates.locator('[data-template-view="layout"]').click();
  await templates.locator('[data-tplbox-pick="background"]').click();
  return templates.locator('[data-tplbox-panel="background"] [data-frame-key="section_slot.card"]');
}

async function chooseNone(withLook = true) {
  const { db, context } = await fixture(withLook);
  const editor = await context.newPage();
  const url = `https://editor.invalid/admin/leadgen/quotes/${quote}/edit?inspector=2#tab=templates`;
  expect((await editor.goto(url))?.status()).toBe(200);
  const card = await templateCard(editor);
  expect(await card.inputValue()).toBe("card");
  await card.selectOption({ label: "None" });
  expect(await card.inputValue()).toBe("bare");
  return { db, editor };
}

async function phoneMargin(editor: Page) {
  await editor.locator('[data-template-view="settings"]').click();
  await editor.locator('[data-insp-screen="theme-frame"]').click();
  const area = editor.locator('[data-insp-group="theme-frame/background/content-area"]');
  if (!(await area.evaluate(node => node.hasAttribute("open")))) await area.locator("summary").click();
  // The host renders disabled fields while it fetches the saved record on reload.
  return area.getByRole("spinbutton", { name: "Side margin on phones", exact: true })
    .and(editor.locator("input:enabled"));
}

async function smallBodyText(editor: Page) {
  await editor.locator('[data-template-view="settings"]').click();
  await editor.locator('[data-insp-screen="theme-fonts"]').click();
  const fonts = editor.locator('[data-insp-entry="theme-fonts"]');
  await fonts.getByRole("tab", { name: "Sizes", exact: true }).click();
  return fonts.getByRole("group", { name: "Body text size", exact: true })
    .getByRole("button", { name: "Small", exact: true }).and(editor.locator("button:enabled"));
}

// D-01 · Record the replies already received at each visible success, including a
// banner that is replaced by an error before the Save button becomes enabled again.
async function topSave(editor: Page, failTheme = false) {
  const writes: { path: string; status: number; body: unknown }[] = [];
  const successes: { text: string; statuses: number[] }[] = [];
  editor.on("response", response => {
    const req = response.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "PUT" && (path === framePath || path === themePath)) {
      writes.push({ path, status: response.status(), body: req.postDataJSON() });
    }
  });
  const ok = editor.locator("#lg-quote-ok");
  const error = editor.locator("#lg-quote-error");
  await editor.exposeFunction("recordSuccess", (text: string) => {
    successes.push({ text, statuses: writes.map(write => write.status) });
  });
  await ok.evaluate(node => {
    const view = node.ownerDocument.defaultView!;
    const { recordSuccess } = view as typeof view & { recordSuccess(text: string): Promise<void> };
    new view.MutationObserver(() => {
      if (node.getClientRects().length && view.getComputedStyle(node).visibility === "visible") {
        void recordSuccess(node.textContent ?? "");
      }
    }).observe(node, { attributes: true, childList: true, subtree: true });
  });
  await editor.route("**" + funnel + "/*", async route => {
    const req = route.request();
    if (req.method() !== "PUT") return route.fallback();
    // Give the editor a paint with each write held, including the second frame PUT.
    await ok.evaluate(node => new Promise<void>(resolve => {
      node.ownerDocument.defaultView!.requestAnimationFrame(() => resolve());
    }));
    if (failTheme && new URL(req.url()).pathname === themePath) {
      return route.fulfill({ status: 503, json: { error: "Try again." } });
    }
    await route.fallback();
  });
  await editor.locator("#lg-variant-save").click();
  await editor.locator("#lg-quote-ok:visible, #lg-quote-error:visible").first().waitFor();
  await editor.locator("#lg-variant-save:enabled").waitFor();
  return { writes, successes, ok, error };
}

it("B2b F1 · top Save waits for Templates None and Theme Page frame phone margin before Saved.", async () => {
  const { db, editor } = await chooseNone();
  const margin = await phoneMargin(editor);
  await margin.fill("24");
  await margin.blur();
  expect(await margin.inputValue()).toBe("24");
  const pending = editor.locator("[data-insp-changes]");
  expect(await pending.innerText()).toContain("Side margin on phones");

  const { writes, successes, ok } = await topSave(editor);
  const frames = writes.filter(write => write.path === framePath);
  expect.soft(frames.map(write => write.status), "both frame PUTs").toEqual([200, 200]);
  const bodies = frames.map(write => write.body);
  expect.soft(bodies).toContainEqual(expect.objectContaining({
    frame_config_json: expect.objectContaining({ section_slot: expect.objectContaining({ card: "bare" }) }),
  }));
  expect.soft(bodies).toContainEqual(expect.objectContaining({
    frame_config_json: expect.objectContaining({ mobile: expect.objectContaining({ side_margin_px: 24 }) }),
  }));
  expect.soft(await ok.isVisible()).toBe(true);
  expect.soft(await ok.innerText()).toMatch(/^Saved\./);
  expect.soft(successes.length).toBeGreaterThan(0);
  for (const notice of successes) expect.soft(notice.statuses, notice.text).toEqual([200, 200]);
  expect.soft(await pending.innerText()).not.toContain("Side margin on phones");

  const stored = await call(db, "GET", framePath);
  expect(stored.status).toBe(200);
  expect.soft(stored.json.frame_config).toMatchObject({ section_slot: { card: "bare" }, mobile: { side_margin_px: 24 } });
  expect((await editor.reload())?.status()).toBe(200);
  expect.soft(await (await templateCard(editor)).locator("option:checked").innerText()).toBe("None");
  expect.soft(await (await phoneMargin(editor)).inputValue()).toBe("24");
}, 45_000);

it("B2b F2 · a Theme 503 names the unsaved Theme, stores the Templates card and never says Saved.", async () => {
  const { db, editor } = await chooseNone(false);
  const small = await smallBodyText(editor);
  expect(await small.getAttribute("aria-pressed")).toBe("false");
  await small.click();
  expect(await small.getAttribute("aria-pressed")).toBe("true");

  const { writes, successes, ok, error } = await topSave(editor, true);
  expect.soft(writes).toMatchObject([
    { path: themePath, status: 503, body: { theme_json: { typography: { size: "s" } } } },
    { path: framePath, status: 200, body: { frame_config_json: { section_slot: { card: "bare" } } } }, // S0-0346: a refused theme holds nothing else back
  ]);
  expect.soft(successes).toEqual([]);
  expect.soft(await ok.isVisible()).toBe(false);
  expect.soft(await error.isVisible()).toBe(true);
  const reason = await error.innerText();
  expect.soft(reason).toMatch(/\btheme\b/i);
  expect.soft(reason).not.toMatch(/\b(card|frame|layout)\b/i); // it is stored, see below
  expect.soft(reason).toMatch(/\b(unsaved|not (?:been )?saved|could not save|couldn['’]t save|failed to save)\b/i);
  expect.soft(reason).not.toMatch(/(?:^|[.!?]\s+)Saved\./i);
  expect.soft(reason).not.toMatch(/\b(theme|card|frame|layout)(?: changes?)?(?: was| were)? saved\b/i);

  const frame = await call(db, "GET", framePath);
  const theme = await call(db, "GET", themePath);
  expect([frame.status, theme.status]).toEqual([200, 200]);
  expect.soft(frame.json.frame_config).toMatchObject({ section_slot: { card: "bare" } });
  expect.soft(theme.json.theme).toBeNull();
  expect((await editor.reload())?.status()).toBe(200);
  expect.soft(await (await templateCard(editor)).inputValue()).toBe("bare");
  expect.soft(await (await smallBodyText(editor)).getAttribute("aria-pressed")).toBe("false");
  expect.soft(await ok.isVisible()).toBe(false);
  expect.soft(successes).toEqual([]);
}, 45_000);

async function progress(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  expect((await page.goto(visitorUrl))?.status()).toBe(200);
  const root = page.locator('#lg-funnel-root[data-lg-ready="1"]');
  await root.locator(`[data-lg-section-id="${SEC.a}"] .lg-headline`).first().waitFor();
  const region = root.locator('[data-frame-region="progress"]');
  await region.waitFor({ state: "visible" });
  const paint = await region.evaluate(node => {
    const view = node.ownerDocument.defaultView!;
    const css = view.getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return { width: box.width, height: box.height, fill: css.backgroundColor, image: css.backgroundImage };
  });
  expect(paint.height).toBeGreaterThan(0);
  expect.soft(paint.image).toBe("none");
  if (width === 1280) expect.soft(paint.width).toBe(436);
  return paint.fill;
}

it("B2b F3 · None leaves no card colour behind visitor progress at 1280 and 390 and preserves no-look Card", async () => {
  const { editor } = await chooseNone();
  const { writes, ok } = await topSave(editor);
  expect(writes).toMatchObject([{ path: framePath, status: 200 }]);
  expect(await ok.innerText()).toMatch(/^Saved\./);
  expect((await editor.reload())?.status()).toBe(200);
  expect(await (await templateCard(editor)).locator("option:checked").innerText()).toBe("None");
  const page = await editor.context().newPage();
  const control = await (await fixture(false)).context.newPage();
  const transparent = "rgba(0, 0, 0, 0)";
  for (const width of [1280, 390]) {
    const fill = await progress(page, width);
    const card = await progress(control, width);
    expect.soft(card, `no-look Card at ${width}`).toBe(width === 1280 ? "rgb(255, 255, 255)" : transparent);
    if (width === 1280) {
      const column = await page.locator("#lg-funnel-root .lg-frame-background").evaluate(node =>
        node.ownerDocument.defaultView!.getComputedStyle(node, "::after").backgroundColor);
      expect.soft(column).toBe("rgb(245, 247, 250)");
      expect.soft(fill, "None still paints the card behind desktop progress").not.toBe(card);
      // Live identity only. Compare the exact progress rule served at 94f0b0abb.
      const css = await control.locator("#lg-dyn-theme").textContent();
      const rules = css?.match(/@media \(min-width: [^)]+\)\{#lg-funnel-root \[data-frame-region="progress"\]\{[^}]*\}\}/g);
      expect.soft(rules).toEqual([
        '@media (min-width: 640px){#lg-funnel-root [data-frame-region="progress"]' +
        '{max-width:436px;margin-top:0;padding-top:1rem;background:var(--lg-dyn-role-card_background)}}',
      ]);
    }
    expect.soft([transparent, "rgb(245, 247, 250)"], `None at ${width} painted ${fill}`).toContain(fill);
  }
}, 45_000);
