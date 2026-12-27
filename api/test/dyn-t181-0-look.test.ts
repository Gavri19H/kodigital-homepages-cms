import { it } from "vitest";
import { frame, keep, openAt, PANEL, place, shoot, stageAt, visible, standing } from "./helpers/dyn-t181-page";
for (const width of [390, 1280]) it("look " + width, async () => {
  const s = await stageAt(width), log: string[] = [];
  const step = async (name: string, f: () => Promise<unknown>) => { try { const r = await f(); log.push(`== ${name}: ${typeof r === "string" ? r : "ok"}`); } catch (e) { log.push(`== ${name}: FAILED ${String(e).slice(0, 600)}`); } keep(`LOG-${width}.txt`, log.join("\n")); };
  const clean = (h: string) => h.replace(/<svg.*?<\/svg>/gs, "<svg/>").replace(/ style="[^"]*"/g, "").replace(/<option.*?<\/option>/gs, "");
  const html = async (css: string) => clean(await visible(p, css).first().evaluate((e: any) => e.outerHTML)).slice(0, 14000);
  const at = await place(s), p = await openAt(s, at, width);
  const c = p.frameLocator("#lg-studio-canvas-frame");
  try {
    await step("panel", () => html(PANEL));
    await step("bar", () => html("[data-studio-topbar]"));
    await step("summaries", async () => JSON.stringify(await visible(p, `${PANEL} summary`).allInnerTexts()));
    await step("open last More", async () => { const m = visible(p, `${PANEL} summary`).filter({ hasText: /^\s*More\s*$/ }); await m.last().click(); await p.waitForTimeout(1500); await visible(p, `${PANEL} fieldset`).first().scrollIntoViewIfNeeded(); });
    await step("sets", () => html(`${PANEL} [data-l2=sets-rows]`));
    await step("p1", () => shoot(p, "look-picked").then(String));
    await step("summaries 2", async () => JSON.stringify(await visible(p, `${PANEL} summary`).allInnerTexts()));
    await step("buttons", async () => JSON.stringify(await visible(p, `${PANEL} button`).allInnerTexts()));
    await step("table", async () => { await visible(p, `${PANEL} button, ${PANEL} a`).filter({ hasText: /Full answers table/ }).first().click(); await p.waitForTimeout(1200); await shoot(p, "look-table"); return clean(await visible(p, "[data-insp-entry]").first().evaluate((e: any) => e.outerHTML)).slice(0, 12000); });
    await step("back", async () => { await visible(p, "button, a").filter({ hasText: /Back/ }).last().click(); await p.waitForTimeout(800); return JSON.stringify(await visible(p, "[data-insp-entry]").evaluateAll((l: any[]) => l.map(e => e.getAttribute("data-insp-entry")))); });
    await step("canvas", async () => clean(await c.locator("[data-lg-choice]").nth(1).evaluate((e: any) => e.parentElement.outerHTML)).slice(0, 5000));
    await step("click Green", async () => { const g = c.getByText("Green one", { exact: true }).filter({ visible: true }).first(); await g.scrollIntoViewIfNeeded(); await (width === 390 ? g.tap() : g.click()); await p.waitForTimeout(700); await shoot(p, "look-canvas-1"); return clean(await c.locator("[data-lg-choice]").nth(1).evaluate((e: any) => e.parentElement.outerHTML)).slice(0, 5000); });
    await step("click Green 2", async () => { const g = c.getByText("Green one", { exact: true }).filter({ visible: true }).first(); await (width === 390 ? g.tap() : g.click()); await p.waitForTimeout(700); await shoot(p, "look-canvas-2"); return JSON.stringify(await c.locator("body").evaluate((b: any) => { const a = b.ownerDocument.activeElement; return [a?.tagName, a?.outerHTML.slice(0, 300), [...b.querySelectorAll("[class*=selected],[data-choice-x]")].map((e: any) => e.outerHTML.slice(0, 260))]; })); });
    await step("toolbar", () => html("[data-studio-selection-toolbar]"));
    await step("Delete", async () => { await p.keyboard.press("Delete"); await p.waitForTimeout(900); await shoot(p, "look-deleted"); return JSON.stringify([await c.locator("[data-lg-choice]").allInnerTexts(), await p.getByText(/deleted/).evaluateAll((l: any[]) => l.map(e => [e.checkVisibility(), e.parentElement.outerHTML.slice(0, 500)]))]); });
    await step("Undo", async () => { await p.getByRole("button", { name: /Undo/ }).filter({ visible: true }).first().click(); await p.waitForTimeout(900); await shoot(p, "look-undone"); return JSON.stringify(await c.locator("[data-lg-choice]").allInnerTexts()); });
    await step("Remove", async () => { const v = visible(p, `${PANEL} summary`).filter({ hasText: /^\s*More\s*$/ }); await v.nth(1).click(); await p.waitForTimeout(300); const t = JSON.stringify(await visible(p, `${PANEL} button`).allInnerTexts()); await visible(p, `${PANEL} [data-choice-remove]`).first().click(); await p.waitForTimeout(700); await frame(p); await shoot(p, "look-removed"); return t + (await visible(p, `${PANEL} [data-choice-field=label]`).evaluateAll((l: any[]) => l.map(e => e.value))).join(); });
    await step("Save", async () => { await visible(p, "#lg-section-save").first().click(); await p.waitForTimeout(3000); await shoot(p, "look-saved"); return JSON.stringify(p.sent.slice(-3).map(x => [x.path, x.status])) + await standing(p) + await html("[data-studio-topbar]"); });
  } finally { await s.close(); }
}, 170_000);
