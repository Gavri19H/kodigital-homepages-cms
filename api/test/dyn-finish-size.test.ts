import { expect, it } from "vitest";
import { phone, world } from "./helpers/dyn-t308-page";
import { png } from "./helpers/media-browser";
import { editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, WIDTHS } from "./helpers/t41-stage";

for (const width of WIDTHS) {
  it(`bar tick ${width}`, async () => {
    const w = await world(["part-bars-chart"]);
    try {
      const page = await w.s.open(width, 900);
      const one = w.parts.get("part-bars-chart")!;
      // Stop the real chart before its first animation frame. This fixture
      // has one 300 ms bar, no number and a Continue immediately below it.
      await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
      await page.goto("https://one.test/lg/" + one.slug, { waitUntil: "domcontentloaded" });
      const tick = page.locator("[data-lg-section]:not([hidden]) [data-lg-dyn-bar-tick]").first();
      const read = () => tick.evaluate(async (el: any) => {
        const doc = el.ownerDocument;
        await doc.fonts.ready;
        const chart = el.closest("[data-lg-dyn-bars]").getBoundingClientRect();
        const next = el.closest("[data-lg-section]").querySelector("[data-lg-continue]");
        return {
          visible: el.checkVisibility({ checkVisibilityCSS: true }),
          height: chart.height, below: next.getBoundingClientRect().top - chart.top,
          tickWidth: el.getBoundingClientRect().width,
        };
      });
      const before = await read();
      await page.clock.runFor(320);
      const after = await read();
      expect(before.visible).toBe(false);
      expect(after.visible).toBe(true);
      expect(after.tickWidth).toBeGreaterThan(0);
      expect(before).toEqual({ ...after, visible: false });
    } finally { await w.close(); }
  });

  for (const place of ["canvas"]) it(`uploaded picture ${place} ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true, ordinaryBrowser: true });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    try {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(png(640, 2560))], { type: "image/png" }), "sun.png");
      const upload = await stage.ask("/api/admin/media/upload", { method: "POST", body: form });
      expect(upload.status).toBe(201);
      const { item } = await upload.json() as { item: { storage_key: string } };
      const quote = await stage.quote("Tall picture", [{ headline: "Sun", parts: [
        { type: "ImageBlock", question_id: "sun", props: { source: "media", logoMediaId: item.storage_key, alt: "Sun" } },
        text("below", "Next part"), go_on(),
      ] }]);
      stage.link("one", quote.id, "sun");
      const page = await editor(stage, width);
      await page.route(url => url.pathname.endsWith("/" + item.storage_key), async route => {
        await held;
        await route.fallback();
      });
      const canvas = place === "canvas";
      const root = canvas ? page.frameLocator(phone) : page;
      const img = root.locator('img[alt="Sun"]').first();
      const read = () => img.evaluate((el: any) => {
        const rect = el.getBoundingClientRect();
        const next = el.ownerDocument.querySelector('[data-question-id="below"]');
        return { loaded: el.naturalWidth > 0, width: rect.width, height: rect.height,
          below: next.getBoundingClientRect().top - rect.top };
      });
      if (canvas) {
        await page.addInitScript(device => {
          (globalThis as any).localStorage.setItem("lg-studio-preview-pick", JSON.stringify({ device }));
        }, width === 390 ? "mobile" : "desktop");
        await page.goto(editSection(quote.sections[0]!, quote.id), { waitUntil: "domcontentloaded" });
        await page.waitForFunction(`document.querySelector("${phone}")?.contentWindow.innerWidth === ${width} &&
          window.__LG_INSPECTOR__?.studio && document.querySelector("${phone}").contentDocument.querySelector('[data-question-id="below"]')`);
      } else {
        await page.goto("https://one.test/lg/sun", { waitUntil: "domcontentloaded" });
        await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      }
      const opening = await read();
      if (canvas) {
        // Force another server drawing while the original file is still in flight.
        const part = await root.locator('[data-question-id="below"]').first().elementHandle();
        await page.evaluate(`document.querySelector('#lg-preview-theme').dispatchEvent(new Event('change'));
          window.__LG_INSPECTOR__.studio.flushCanvas()`);
        if (!part) throw new Error("Missing part below Sun");
        await part.waitForElementState("hidden");
      }
      const pending = await read();
      release();
      await img.evaluate((el: any) => el.decode());
      const done = await read();
      expect(done.loaded).toBe(true);
      expect(done.width).toBeGreaterThan(0);
      expect(done.height).toBeCloseTo(done.width * 4, 1);
      expect(pending).toEqual({ ...done, loaded: false });
      expect(opening).toEqual({ ...done, loaded: false });
    } finally { release(); await stage.close(); }
  });
}
