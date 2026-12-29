import { describe, expect, it } from "vitest";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { enter, openMenu, startWorld } from "./helpers/dyn-t128-page";
import { notWhole, openAt, settle } from "./helpers/dyn-t238-pieces";
import { openPlace, tabOver } from "./helpers/quote-tabs";
import { EDITOR, openStage, type Obj } from "./helpers/t39-stage";

const leads = [["theme-header", "Header and logo ›", "logo"], ["theme-progress", "Progress ›", "progress"], ["theme-frame", "Page frame ›", "background"]] as const;

it.each([
  ["routing menu grows the column", ".lg-qr-card .builder-pop", ["position:static", "margin-top:4px"]],
  ["Screens foot bar follows the board inset", ".lg-insp-buttons:has(>[data-insp-action=p15-board-navigation])", ["padding-inline:12px"]],
  ["page cards match the rule cards", ".lg-page-card", ["border-radius:9px"]],
  ["Flow condition matches the Funnels labels", ".lg-flow-when", ["padding:2px 8px", "border-radius:999px", "font:600 10.5px/1.45 var(--a-font)"]],
  ["Settings destinations match Theme ›", ".lg-insp-screens>button[data-insp-lead]", ["color:#2A5D93", "font-weight:600"]],
] as const)("T348.2 %s", (_, selector, declarations) => {
  const rules = builderStyles.split("}").filter(r => r.includes(selector + "{"));
  const rule = rules.find(r => selector !== ".lg-page-card" || r.includes("display:block")) ?? "";
  for (const value of declarations) expect(rule, selector).toContain(value);
});

describe.runIf(process.env.T348_BROWSER === "1")("T348.2 browser", () => {
  for (const width of [390, 1280]) {
    it.each([false, true])("Screens at " + width + ", many rules = %s", async many => {
      const w = await startWorld(width, { many }), p = w.page;
      try {
        await enter(w);
        const foot = p.getByText("Open in the editor", { exact: true }).filter({ visible: true });
        const column = p.locator(".lg-col-shared:visible").first();
        await foot.waitFor();
        expect((await foot.boundingBox())!.x).toBeCloseTo((await column.boundingBox())!.x, 0);
        const corners = await p.locator(".lg-page-card:visible, [data-qr-open]:visible").evaluateAll(es =>
          es.map((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).borderRadius));
        expect(await p.locator(".lg-page-card:visible").count()).toBeGreaterThan(0);
        expect(new Set(corners)).toEqual(new Set(["9px"]));
        const names = w.names();
        for (const name of new Set([names[0]!, names.at(-1)!])) {
          await openMenu(w, name);
          await settle(p);
          const menu = p.locator("#lg-qr-rail .builder-pop:visible");
          for (const part of [p.locator(".lg-qr-title:visible"), p.locator("[data-qr-open][aria-expanded=true]"), menu]) {
            expect(await notWhole(part), name).toBe("");
          }
          expect(await menu.locator(".lg-qr-act").allTextContents()).toEqual(["Edit", "Duplicate", "Enabled", "Delete"]);
          await p.keyboard.press("Escape");
          await menu.waitFor({ state: "hidden" });
        }
      } finally { await w.close(); }
    }, 90_000);

    it.each(["templates", "dyn-flow"] as const)("%s at " + width, async place => {
      const s = await openStage({ runtimeAssets: true });
      try {
        const { quote, funnel } = s.db.prepare("SELECT q.public_id quote, f.public_id funnel FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id WHERE q.id=16 ORDER BY f.id").get() as Obj;
        const p = await openAt(s, EDITOR + "/admin/leadgen/quotes/" + quote + "/edit?funnel=" + funnel, width, tabOver(place));
        await openPlace(p, place);
        if (place === "dyn-flow") {
          const row = p.locator("[data-l12-screen]:visible").nth(1);
          await row.locator("summary").first().click();
          await row.locator("[data-l12-show-add]").click();
          await row.locator("summary").first().click();
          const when = row.locator(".lg-flow-when:visible");
          await when.waitFor();
          expect(await when.evaluate((e: any) => {
            const css = e.ownerDocument.defaultView.getComputedStyle(e);
            return [css.padding, css.borderRadius, css.fontSize, css.fontWeight, css.color];
          })).toEqual(["2px 8px", "999px", "10.5px", "600", "rgb(91, 63, 214)"]);
          return;
        }
        for (const [id, word, dest] of leads) {
          await p.locator("[data-template-view=settings]").click();
          const nav = p.locator("[data-template-mode=settings] .lg-insp-screens:visible");
          const link = nav.locator('[data-insp-lead="' + id + '"]');
          await link.waitFor();
          expect(await nav.locator("[data-insp-lead]:visible").allTextContents()).toEqual(leads.map(item => item[1]));
          expect(await link.textContent()).toBe(word);
          const style = (e: any) => {
            const css = e.ownerDocument.defaultView.getComputedStyle(e);
            return [css.color, css.fontWeight, css.fontSize];
          };
          expect(await link.evaluate(style)).toEqual(await p.locator("#lg-tpl-theme-create").evaluate(style));
          expect(await nav.locator("[data-insp-screen][aria-pressed=true]").count()).toBe(1);
          expect(await nav.locator("[data-insp-screen][aria-pressed=false]:visible").first().evaluate(style)).toEqual(["rgb(26, 31, 54)", "400", "11.5px"]);
          await link.click();
          await p.locator('[data-tplbox-pick="' + dest + '"].selected:visible').waitFor();
        }
      } finally { await s.close(); }
    }, 90_000);
  }
});
