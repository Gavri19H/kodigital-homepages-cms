// The editor's Preview draws the "Card around the questions" like the visitor's page: one picture of each, at 390 and 1280,
// for a funnel with a frame of its own, with a saved template and with a theme only. Both pictures are taken of the drawn
// document in the same window without scripts, so nothing but the drawing itself is compared.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

const funnel = "/api/admin/leadgen/funnels/" + FUNNEL, VISITOR = "https://visitor.example/lg";
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } } as const;
const kinds = ["own frame, Card", "own frame, None", "saved template Centered card", "theme only"] as const;

describe.skipIf(!existsSync(chromium.executablePath()))("Centered card in the Preview and on the page", { timeout: 120_000 }, () => {
  let browser: Browser;
  const refused: string[] = [];
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  async function open(kind: (typeof kinds)[number]): Promise<BrowserContext> {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false); // as in the product: only files named dyn-* have the dynamic parts on by themselves
    ensureDynamicRegistered();
    refused.length = 0;
    const db = seed();
    onTestFinished(() => db.close());
    await markNewerEngine(db, FUNNEL);
    const put = async (path: string, body: object, method = "PUT", status = 200) => {
      const answer = await call(db, method, path, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(status);
    };
    if (kind.startsWith("own frame")) await put(funnel + "/frame", { frame_config_json: { version: 1, template: "centered",
      section_slot: { card: kind.endsWith("Card") ? "card" : "bare" } } });
    if (kind.startsWith("saved")) {
      await put("/api/admin/leadgen/frame-template-records", { name: "Own template", frame_json: { version: 1, template: "centered", section_slot: { card: "card" } } }, "POST", 201);
      db.prepare("UPDATE leadgen_funnels SET frame_template_id = (SELECT MAX(id) FROM leadgen_frame_templates) WHERE public_id = ?").run(FUNNEL);
    }
    if (kind === "theme only") await put(funnel + "/theme", { looks: { headline: { "text.weight": 500 } } });
    addSite(db, "visitor", "Example", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
    const bindings = env(db), visitor = { ...bindings, CACHE: makeKvStub().kv, EDGE_INNER: "1" };
    const context = await browser.newContext({ viewport: sizes.desktop });
    onTestFinished(() => context.close());
    context.setDefaultTimeout(20_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const editor = url.origin === "https://editor.invalid" && url.pathname.includes("/admin/leadgen/");
      const live = url.origin === "https://visitor.example" && (url.pathname === "/lg" || url.pathname.startsWith("/lg/runtime/"));
      if (!editor && !live) return route.abort();
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const response = editor
        ? await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings, ctx)
        : await leadgenPublicRouter.request(req.url(), { headers: { Cookie: "ko_sid=test" } }, visitor, ctx);
      await Promise.all(promises);
      if (response.status >= 400) refused.push(`${req.method()} ${url.pathname}${url.search}: ${response.status} ${(await response.clone().text()).slice(0, 300)}`);
      await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain", body: Buffer.from(await response.arrayBuffer()) });
    });
    return context;
  }
  const headline = `[data-lg-section-id="${SEC.a}"] .lg-headline`;
  /** The document as it is drawn now, without its scripts. */
  const drawnHtml = (root: any) => {
    const copy = root.cloneNode(true);
    copy.querySelectorAll("script").forEach((s: any) => s.remove());
    return "<!doctype html>" + copy.outerHTML;
  };
  async function picture(html: string, size: { width: number; height: number }) {
    const context = await browser.newContext({ viewport: size, javaScriptEnabled: false });
    try {
      await context.route("**/*", route => route.abort());
      const page = await context.newPage();
      await page.setContent(html);
      const at = async (selector: string) => { if (!await page.locator(selector).count()) return null; const b = await page.locator(selector).first().boundingBox(); return b && [b.x, b.y, b.width, b.height].map(Math.round); };
      return { places: { slot: await at('[data-frame-region="section_slot"]'), card: await at(`[data-lg-section-id="${SEC.a}"] .lg-question-card`), headline: await at(headline) },
        // For the message only: every box, so a difference has a name.
        boxes: await page.evaluate(() => [...(globalThis as any).document.querySelectorAll("html, body, body *")].filter((el: any) => el.getClientRects().length).map((el: any) => {
          const r = el.getBoundingClientRect(), s = (globalThis as any).getComputedStyle(el);
          return `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${String(el.getAttribute("class")).slice(0, 50)} top ${Math.round(r.top)} height ${Math.round(r.height)} ${s.backgroundColor}`;
        })).catch(error => [String(error)]),
        png: (await page.screenshot({ animations: "disabled" })).toString("base64") };
    } finally { await context.close(); }
  }
  /** How many points of two pictures differ in colour by more than 2 of 255. */
  const different = (page: Page, one: string, two: string) => page.evaluate(async pngs => {
    const w = globalThis as any;
    const [a, b] = await Promise.all(pngs.map(async png => {
      const image = await w.createImageBitmap(await (await w.fetch("data:image/png;base64," + png)).blob());
      const canvas = new w.OffscreenCanvas(image.width, image.height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      return canvas.getImageData(0, 0, image.width, image.height).data;
    }));
    if (a.length !== b.length) return "another size";
    const width = pngs.length && (await w.createImageBitmap(await (await w.fetch("data:image/png;base64," + pngs[0])).blob())).width, at: number[] = [];
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some(c => Math.abs(a[i + c] - b[i + c]) > 2)) at.push(i);
    if (!at.length) return "the same";
    const xs = at.map(i => i / 4 % width), ys = at.map(i => Math.floor(i / 4 / width)), first = at[0]!;
    const least = (all: number[]) => all.reduce((m, v) => Math.min(m, v)), most = (all: number[]) => all.reduce((m, v) => Math.max(m, v));
    return `${at.length} points, x ${least(xs)} to ${most(xs)}, y ${least(ys)} to ${most(ys)}, first: ${a.slice(first, first + 3).join()} against ${b.slice(first, first + 3).join()}`;
  }, [one, two]);

  it.each(kinds)("%s", async kind => {
    const context = await open(kind);
    const editor = await context.newPage(), blank = await context.newPage();
    // The way from the quote's board carries the funnel, the way from the quote alone doesn't.
    expect((await editor.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61${kind === "own frame, Card" ? "&funnel=" + FUNNEL : ""}`))?.status()).toBe(200);
    await editor.locator("[data-preview-show]").click();
    for (const key of ["phone", "desktop"] as const) {
      const size = sizes[key], label = `${kind} at ${size.width}`;
      const shown = editor.frameLocator(`[data-overlay-page="${key}"] iframe:visible`);
      await shown.locator(headline).first().waitFor({ state: "visible" }).catch(async error => {
        const says = await editor.locator("[data-overlay-note], [data-overlay-theme]").allInnerTexts(), frames = editor.locator(`[data-overlay-page="${key}"] iframe`);
        const inside = await frames.count() ? await shown.locator("body").evaluate((b: any) => b.innerHTML.slice(0, 1500)).catch(String) : "no page";
        throw new Error(`${label}: ${error}\n${says.join(" | ")}\n${inside}\nrefused: ${refused.join("\n")}`);
      });
      const visitor = await context.newPage();
      await visitor.setViewportSize(size);
      expect((await visitor.goto(VISITOR))?.status()).toBe(200);
      await visitor.locator(headline).first().waitFor({ state: "visible" });
      const page = await picture(await visitor.locator("html").evaluate(drawnHtml), size);
      const preview = await picture(await shown.locator("html").evaluate(drawnHtml), size);
      expect(page.places.card, label + ": the question is drawn").toBeTruthy();
      expect.soft(preview.places, label + ": the same places").toEqual(page.places);
      expect.soft(await different(blank, page.png, preview.png), `${label}: points that differ. Only on the page: ${page.boxes.filter(b => !preview.boxes.includes(b)).slice(0, 12).join(" | ")}. Only in the Preview: ${preview.boxes.filter(b => !page.boxes.includes(b)).slice(0, 12).join(" | ")}`).toBe("the same");
      if (key === "phone" && kind === "own frame, Card") {
        // Planted: a card a person would see on one side only is found.
        const html = (await visitor.locator("html").evaluate(drawnHtml)).replace("</body>", "<style>.lg-question-card{border:2px solid #c00!important}</style></body>");
        expect(await different(blank, page.png, (await picture(html, size)).png), "planted border").toMatch(/^\d{3,} points/);
      }
      await visitor.close();
    }
  });
});
