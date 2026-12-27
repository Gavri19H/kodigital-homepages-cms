// One section, one database, three places: the visitor's page (the real /lg route with its scripts), the editor's canvas
// and its Preview (the real editor). For the rows "the editor draws otherwise than the page" (S0, 24 December): the page
// is the truth, the editor is measured against it. Parts go in through the real section save, so nothing is drawn that
// a person could not store.
import { chromium, type Browser, type Frame, type Page } from "playwright";
import admin from "../../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../../src/public/leadgen/designs/theme-store";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../../src/leadgen/vehicles/format";
import { FUNNEL, SEC, seed } from "./dyn-look-s6-apply";
import { themesThere } from "./dyn-look-theme-there";
import { ctxCapture, makeKvStub } from "./leadgen-analytics-harness";
import { addSite, call, env } from "./x06-a2-sqlite";

export type Obj = Record<string, any>;
export const WIDTHS = [390, 1280] as const;
/** 320, the narrowest phone, only in the cases that ask for it. */
export type Width = 320 | (typeof WIDTHS)[number];
export type Where = "page" | "canvas" | "preview" | "play" | "other screen";
const EDITOR = "https://editor.invalid", VISITOR = "https://visitor.example", HEIGHT = 844;

export const text = (id: string, words: string, more: Obj = {}): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words, ...more } });
export const next = (id = "q_next", dyn?: Obj): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Next", ...(dyn && { dyn }) } });
export const holds = (type: "Stack" | "CardPanel" | "Columns", id: string, children: Obj[], props: Obj = {}): Obj => ({ type, question_id: id, children, props });

/** The car catalogue, as the car service stores it. Without one the page draws a text box in place of the car list. */
const CARS = "2026-01-01", carFiles: Obj = { [VEHICLE_LIVE_KEY]: { snapshot: CARS },
  [vehicleMakesKey(CARS)]: { snapshot: CARS, makes: [{ make_id: 1, name: "Make A", slug: "make-a" }, { make_id: 2, name: "Make B", slug: "make-b" }] } };
const MEDIA = { get: async (key: string) => carFiles[key] ? { text: async () => JSON.stringify(carFiles[key]), httpEtag: '"1"' } : null };

export async function startBoth({ cars = false, scrollPreview = false } = {}) {
  const db = seed();
  await markNewerEngine(db, FUNNEL);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  // Changing a theme deletes the stored pages it finds in the list. The stub's list ignores the asked prefix and would lose the theme too.
  const saved = Object.assign(makeKvStub().kv, { list: async () => ({ keys: [], list_complete: true, cacheStatus: null }) });
  const bindings = { ...env(db), CACHE: saved, ...(cars && { MEDIA }) };
  /** The page and the editor read the same saved themes; nothing else is kept from one request to the next. */
  const visits = async () => {
    await themesThere(db, bindings.CACHE);
    const { kv } = makeKvStub(), themes = await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY);
    if (themes) await kv.put(LEADGEN_THEMES_KV_KEY, themes);
    return kv;
  };
  const browser: Browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  context.setDefaultTimeout(20_000);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    const editor = url.origin === EDITOR && url.pathname.includes("/admin/leadgen/");
    // The theme's fonts and the runtime have the same address on both hosts; without them the editor draws a stand-in font.
    const runtime = [EDITOR, VISITOR].includes(url.origin) && url.pathname.startsWith("/lg/runtime/");
    if (!editor && !runtime && !(url.origin === VISITOR && url.pathname === "/lg")) return route.abort();
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = editor
      ? await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, { ...bindings, CACHE: await visits() }, ctx)
      : await leadgenPublicRouter.request(VISITOR + url.pathname + url.search, { headers: { Cookie: "ko_sid=test" } }, { ...bindings, CACHE: await visits(), EDGE_INNER: "1" }, ctx);
    await Promise.all(promises);
    // Studio needs the returned ETag to confirm a PATCH and advance its revision.
    const etag = res.headers.get("ETag");
    await route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain",
      ...(etag && { headers: { ETag: etag } }), body: Buffer.from(await res.arrayBuffer()) });
  });
  const page: Page = await context.newPage(), editor: Page = await context.newPage();

  /** Two equal readings, 400 ms apart; a drawing that never rests is a failure, not a value. */
  async function still<T>(where: string, read: () => Promise<T | null>): Promise<T> {
    let last = "";
    for (let i = 0; i < 25; i++) {
      const seen = await read(), now = JSON.stringify(seen);
      if (seen !== null && now === last) return seen;
      last = now;
      await editor.waitForTimeout(400);
    }
    throw new Error(`${where}: the parts are not drawn, or don't come to rest: ${last}`);
  }
  /** The document inside an editor frame, laid out as wide as the visitor's screen. How wide the editor itself draws it is
   *  row (1), a case of its own; here that difference must not hide or make another one. */
  async function wide(selector: string, width: Width): Promise<Frame> {
    const el = await editor.waitForSelector(selector, { state: "attached" }), frame = (await el.contentFrame())!;
    if (await frame.evaluate(() => (globalThis as any).innerWidth) !== width) await el.evaluate((node: any, px) => {
      node.style.setProperty("width", px + "px", "important");
      node.style.setProperty("max-width", "none", "important");
      node.style.setProperty("min-width", "0", "important");
    }, width);
    if (/canvas-frame/.test(selector)) await frame.addStyleTag({ content: "#lg-studio-canvas-render{max-width:none!important}" });
    return frame;
  }
  return {
    db, editor, page,
    /** Saves these parts into the funnel's first screen. */
    async show(parts: Obj[]) {
      const res = await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: parts } });
      if (res.status !== 200) throw new Error(`the save was refused (${res.status}): ${JSON.stringify(res.json).slice(0, 600)}`);
    },
    /** The same parts as an older version left them: written into the database, never saved by today's editor. */
    async stored(parts: Obj[]) {
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.content_json), components: parts }), SEC.a);
    },
    /** `site`: the "Site branding" picked for Preview and Play; the page is always the visitor site's.
     *  `read` runs inside the drawing with `arg`; null = not drawn yet. `asShown`: the canvas in the width the editor gives it.
     *  `open`: the screen the editor has open, the first one when not given. */
    async measure<T, A>(where: Where, width: Width, read: (arg: A) => T | null, arg: A, asShown = false, open: string = SEC.a, site?: string): Promise<T> {
      if (where === "page") {
        await page.setViewportSize({ width, height: HEIGHT });
        const res = await page.goto(VISITOR + "/lg");
        if (res?.status() !== 200) throw new Error("visitor page: " + res?.status());
        await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
        return still(`page ${width}`, () => page.evaluate(read as never, arg as never) as Promise<T | null>);
      }
      // The third screen is open in the editor when the first one is to be drawn as "another screen".
      const section = where === "other screen" ? SEC.c : open;
      // ▶ Play stands on the developer page.
      const res = await editor.goto(where === "play" ? `${EDITOR}/admin/leadgen/developer?section=${section}&quote_id=61` : `${EDITOR}/admin/leadgen/sections/${section}/edit?quote_id=61`);
      if (res?.status() !== 200) throw new Error("editor: " + res?.status());
      await editor.locator("#lg-studio-canvas-frame").waitFor();
      await editor.locator(`[data-canvas-viewport="${width < 1000 ? "mobile" : "desktop"}"]`).first().evaluate((el: any) => el.click());
      if (site) {
        const pick = editor.locator("[data-preview-site]");
        await pick.locator(`option[value="${site}"]`).waitFor({ state: "attached" });
        await pick.evaluate((el: any, id) => { el.value = id; el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); }, site);
      }
      let frame: Frame;
      if (where === "canvas") frame = asShown ? (await (await editor.waitForSelector("#lg-studio-canvas-frame")).contentFrame())! : await wide("#lg-studio-canvas-frame", width);
      else if (where === "preview") {
        // preview-overlay.ts fit() grows the iframe to the whole page. Keep a device viewport for scroll tests.
        if (scrollPreview) await editor.addStyleTag({ content: `[data-overlay-page] iframe{max-height:${HEIGHT}px}` });
        await editor.locator("[data-preview-show]").first().click();
        frame = await wide(`[data-overlay-page="${width < 1000 ? "phone" : "desktop"}"] iframe`, width);
      } else if (where === "play") {
        await editor.locator(`[data-preview-in] option[value="${FUNNEL}"]`).waitFor({ state: "attached" });
        await editor.locator("[data-preview-in]").evaluate((el: any, id) => {
          if (el.value !== id) { el.value = id; el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); }
        }, FUNNEL);
        await editor.locator("[data-play-screen]").click();
        const shell = await wide(".studio-play-surface iframe", width);
        frame = (await (await shell.waitForSelector("iframe[srcdoc]")).contentFrame())!;
      } else {
        await editor.waitForFunction(id => [...(globalThis as any).document.querySelectorAll("[data-preview-screen] option, select option")].some((o: any) => o.value === id), SEC.a);
        await editor.evaluate(id => {
          const list = [...(globalThis as any).document.querySelectorAll("select")].find((s: any) => [...s.options].some((o: any) => o.value === id)) as any;
          list.value = id; list.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
        }, SEC.a);
        frame = await wide("iframe.studio-preview-canvas[srcdoc]", width);
      }
      return still(`${where} ${width}`, () => frame.evaluate(read as never, arg as never).catch(() => null) as Promise<T | null>);
    },
    /** Creates or changes a saved theme through the real save; its id. */
    async theme(body: Obj, id?: string): Promise<string> {
      const res = await admin.request("/api/admin/leadgen/themes" + (id ? "/" + id : ""), { method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json", "X-Look-Version": "1" }, body: JSON.stringify(body) }, bindings, ctxCapture().ctx);
      if (!res.ok) throw new Error(`the theme was refused (${res.status}): ${(await res.text()).slice(0, 600)}`);
      return ((await res.json()) as Obj).item.id;
    },
    async stop() { await browser.close(); db.close(); },
  };
}
export type Both = Awaited<ReturnType<typeof startBoth>>;
