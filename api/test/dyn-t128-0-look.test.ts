import { it } from "vitest";
import { picture } from "./helpers/cms-design";
import { cards, form, inWorld, item, openEdit, openMenu, js, says, typeNew, action } from "./helpers/dyn-t128-page";
const say = (n: string, x: unknown) => process.stdout.write(`\nSAY ${n}: ${JSON.stringify(x).slice(0, 3500)}\n`);
for (const width of [1280, 390]) it(`set-up ${width}`, { timeout: 120_000 }, async () => {
  await inWorld(width, { many: true }, async (w, page) => {
    await js(page, `T128.rail().scrollIntoView()`); await picture(page, "base-board"); say("cards", await cards(w)); say("rail", await js(page, "T128.pageSays(T128.rail())"));
    await openMenu(w); say("menu", await js(page, `[T128.text(document.querySelector("[data-t128=menu]")), T128.menus()]`));
    await openEdit(w); await picture(page, "base-edit"); say("edit", await form(page)); say("mains", await js(page, "T128.mains()"));
  });
  await inWorld(width, { twins: true, stored: "percent" }, async (w, page) => { say("twins", (await cards(w)).map(c => [c.says, c.amber])); await typeNew(w); await action(page, "only"); await action(page, "target", "West"); await picture(page, "base-new"); say("new", await form(page)); say("window", await js(page, "T128.pageSays(T128.dialog())"));
    say("what", await js(page, "[...T128.conditions()[0].what.options].map(o => o.text)")); w.answer = { as: "lost", times: 1 }; await js(page, "T128.hit(T128.press(/^Save rule$/)[0])"); await page.locator("[data-t128-hit]").click(); await page.waitForTimeout(1500); await picture(page, "base-lost"); say("lost", [await says(page), w.writes, w.rules().length]); });
  await inWorld(width, {}, async (w, page) => { w.accept = false; await item(w, "Delete"); say("delete", [w.asked, await isIt(page)]); await item(w, "Enabled"); await page.waitForTimeout(800); say("off", [w.writes, w.rules().map(r => r.status)]); w.blind.on = true; await page.reload(); await page.waitForTimeout(2500); say("blind", (await says(page)).slice(0, 60)); await picture(page, "base-blind").catch(e => say("blind picture", String(e))); });
});
const isIt = (page: any) => js(page, "T128.dialog() ? T128.text(T128.dialog()) : ''");
