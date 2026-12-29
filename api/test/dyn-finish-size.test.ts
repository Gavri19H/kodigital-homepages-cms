import { expect, it } from "vitest";
import { world } from "./helpers/dyn-t308-page";
import { ready } from "./helpers/page-ready";
import { go_on, openStage, text, visitor, WIDTHS, type Page } from "./helpers/t41-stage";

const readBars = (page: Page) => page.locator("[data-lg-section]:not([hidden]) [data-lg-dyn-bars]").evaluateAll(async (charts: any[]) => {
  await charts[0].ownerDocument.fonts.ready;
  const next = charts[0].closest("[data-lg-section]").querySelector("[data-lg-continue]").getBoundingClientRect();
  const visible = (el: any) => el.checkVisibility({ checkVisibilityCSS: true });
  return charts.map(chart => {
    const box = chart.getBoundingClientRect();
    return {
      ticks: Array.from(chart.querySelectorAll("[data-lg-dyn-bar-tick]"), visible),
      values: Array.from(chart.querySelectorAll('[data-lg-dyn-bar-position="above_bar"]'), visible),
      layout: {
        height: box.height, below: next.top - box.top,
        labels: Array.from(chart.querySelectorAll("[data-lg-dyn-bar-tick]"), (tick: any) => {
          const label = tick.parentElement.getBoundingClientRect();
          return [label.top - box.top, label.height];
        }),
      },
    };
  });
});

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

  it(`above-bar numbers give way to ticks without moving Continue ${width}`, async () => {
    const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
    try {
      const charts = ["up", "across", "behind_label"].map(direction => ({
        type: "Visual", question_id: "bars_" + direction,
        props: {
          kind: "bars", fill: { mode: "value", seconds: 1, show: direction === "behind_label" ? "percent" : "number" },
          bars: { direction, shares: false, tick: true, value_position: "above_bar", items: [
            { label: "Time spent walking with family and friends this weekend", value: { num: 80 } },
            { label: "Rest", value: { num: 35 } },
          ] },
        },
      }));
      const quote = await s.quote("Bar ticks", [
        { headline: "Progress", parts: [...charts, go_on()] },
        { headline: "Done", parts: [text("done", "Done"), go_on("finish")] },
      ]);
      s.link("one", quote.id, "ticks");
      const page = await s.open(width, 900);
      await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
      await page.goto("https://one.test/lg/ticks");
      await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      const before = await readBars(page);
      // The first of two staggered fills finishes at 2/3 of the animation.
      await page.clock.runFor(750);
      const middle = await readBars(page);
      await page.clock.runFor(270);
      const after = await readBars(page);
      expect(after).toHaveLength(charts.length);
      for (const [i, { layout }] of after.entries()) {
        expect(before[i]).toEqual({ ticks: [false, false], values: [true, true], layout });
        expect(middle[i]).toEqual({ ticks: [true, false], values: [false, true], layout });
        expect(after[i]).toEqual({ ticks: [true, true], values: [false, false], layout });
      }
      const still = await visitor(s, "ticks", width, { still: true, height: 900 });
      expect(await ready(still)).toBe(true);
      expect(await readBars(still)).toEqual(after);
    } finally { await s.close(); }
  });
}
