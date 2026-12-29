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

}
