import { describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { startWorld } from "./helpers/dyn-t121-world";
import { fold, openThemes } from "./helpers/dyn-t121-themes";
import { go, inWorld, openFolds } from "./helpers/dyn-t127-page";
import { settle } from "./helpers/dyn-t229-pieces";
import { close, menu, redirect, Rows, widths } from "./helpers/dyn-t367-rows";

const themes = ["Button background", "Text colour", "Card background", "Card border"];
const colours = ["Background", "Border", "Badge text", "Badge fill", "Headline", "Text", "Colour", "Track"];
const at = async (box: Locator) => ({
  box: await box.boundingBox(),
  scroll: await box.evaluate((e: any) => {
    const a = [];
    for (; e; e = e.parentElement) a.push([e.scrollLeft, e.scrollTop]);
    return a;
  }),
});

async function check(page: Page, rows: Rows, tpl: boolean, closing: boolean) {
  const { width, height } = page.viewportSize()!;
  for (const name of tpl ? colours : themes) {
    const row = page.locator(tpl ? ".form-group:visible" : ".lg-theme-rail .lg-set:visible")
      .filter({ has: page.locator(".lg-pick") })
      .filter({ has: page.locator(".form-label").filter({ hasText: new RegExp("^" + name + "$") }) });
    const box = row.locator(".lg-pick-box"), popup = row.locator(".lg-pick-menu");
    for (const how of closing ? ["Escape", "beside"] : ["open"]) {
      const press = (tpl ? "Redirect " : "") + name + " at " + height + "px " + how;
      await rows.try(press, closing ? "closed without moving" : "a whole or scrollable menu clear of its label and box", async () => {
        if (!tpl) await fold(page, name.startsWith("Card") ? "cards" : "buttons");
        if (await box.count() !== 1) throw Error("found " + await box.count() + " visible boxes");
        // Like T210 bring the box to the middle, with too little room on either side.
        await box.evaluate((b: any) => b.scrollIntoView({ block: "center" }));
        await settle(page);
        await box.click({ timeout: 2000 });
        await popup.waitFor({ state: "visible", timeout: 1500 });
        await settle(page);
        const before = await at(box), b = before.box!, m = (await popup.boundingBox())!;
        const l = (await row.locator(".form-label").first().boundingBox())!;
        if (!closing) {
          const clear = (r: typeof b) => m.y + m.height <= r.y + 1 || m.y >= r.y + r.height - 1 ||
            m.x + m.width <= r.x + 1 || m.x >= r.x + r.width - 1;
          rows.check(press, { m, b, l }, "box and name in sight outside menu", clear(b) && clear(l) &&
            [b,l,m].every(r => r.y >= -1 && r.x >= -1 && r.y + r.height <= height + 1 && r.x + r.width <= width + 1));
          if (!tpl && width === 390) rows.check(press, m, "above or below", m.y >= b.y+b.height-1 || m.y+m.height <= b.y+1);
          if (!tpl && width === 1280) {
            const rail = (await page.locator(".lg-theme-rail:visible").boundingBox())!;
            rows.check(press, { m, b }, "4px below box or 4px left of rail",
              Math.abs(m.y-b.y-b.height-4)<1 || Math.abs(rail.x-m.x-m.width-4)<1);
          }
          const end = await popup.evaluate((p: any) => {
            p.scrollTop = p.scrollHeight;
            return [p.clientHeight, p.scrollHeight - p.clientHeight - p.scrollTop];
          });
          rows.check(press, end, "last choice reachable inside menu", end[0]! > 0 && end[1]! <= 1);
        } else {
          if (how === "Escape") await page.keyboard.press("Escape");
          else await page.mouse.click(2, height - 3);
          await settle(page);
          const after = await at(box);
          rows.check(press, { before, after, open: await popup.isVisible() }, "closed with box, column and page still",
            !await popup.isVisible() && JSON.stringify(before) === JSON.stringify(after));
        }
      });
      if (await popup.first().isVisible()) await page.keyboard.press("Escape");
    }
  }
}
for (const width of widths) for (const tpl of [false,true]) describe("piece " + (tpl ? 2 : 1) + " " + width, () => {
  for (const closing of [false,true]) it((closing ? close : tpl ? redirect : menu) + " " + width + (tpl ? " Redirect" : " Themes"), async () => {
    const rows = new Rows();
    if (tpl) await inWorld(width, {}, async (w, page) => {
      await go(w, "Layout Redirect");
      await openFolds(page);
      await check(page, rows, true, closing);
    });
    else {
      const w = await startWorld(width);
      try {
        await openThemes(w);
        for (const height of width === 390 ? [480,600,844] : [900]) {
          await w.page.setViewportSize({ width, height });
          await check(w.page, rows, false, closing);
        }
      } finally { await w.close(); }
    }
    rows.finish();
  }, 120_000);
});
