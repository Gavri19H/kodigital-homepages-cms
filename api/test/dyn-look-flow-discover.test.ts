import { it } from "vitest";
import { startWorld, type World, type Win } from "./helpers/dyn-look-flow-world";
const buttons = (win: Win) => win.page.evaluate(`[...document.querySelectorAll('button,[role=button],[role=menuitem],input,select,textarea,summary')].filter(e => e.checkVisibility()).map(e => e.tagName[0] + ' ' + (e.id ? '#' + e.id + ' ' : '') + [...e.attributes].filter(a => (a.name.startsWith('data-') || a.name === 'aria-label' || a.name === 'name') && a.name !== 'data-pin').map(a => '[' + a.name + '=' + a.value.slice(0, 40) + ']').slice(0,4).join('') + ' «' + (e.innerText || e.value || '').trim().slice(0, 40).replace(/\\n/g, '/') + '»' + (e.disabled ? ' off' : '')).join('\\n')`);
const text = (win: Win) => win.page.evaluate(`document.body.innerText.replace(/\\n+/g, ' / ').slice(0, 900)`);
async function look(w: World, name: string, address: string, before?: (win: Win) => Promise<void>) {
  const win = await w.open(address);
  try {
    await win.page.waitForTimeout(1500);
    if (before) await before(win).catch(e => console.log("BEFORE failed", String(e).slice(0, 500)));
    await win.page.waitForTimeout(500);
    console.log(`### ${name} asked=${JSON.stringify(win.asked)} writes=${JSON.stringify(w.writes.filter(x => !/preview|plan$/.test(x.path)).map(x => [x.method, x.path, x.status, x.body.slice(0, 300)]))}\n${await buttons(win)}\n--- ${await text(win)}`);
  } finally { await win.page.close(); w.writes.length = 0; }
}
it("discover", async () => {
  const w = await startWorld(), q = `/admin/leadgen/quotes/${w.ids.quote}/edit`, s = (e: string) => `/admin/leadgen/sections/${w.ids.sections[e]}/edit?quote_id=${w.ids.quote}`;
  await look(w, "add", s("part-text"), async win => { await win.page.locator('[data-rail-tab="add"]').click(); });
  await look(w, "outline menu", s("part-choice"), async win => { await win.page.locator('[data-outline-row="part"]').nth(1).hover(); await win.page.locator('[data-outline-qid="q_allparts_3"] summary').first().click(); });
  await look(w, "choice more", s("part-choice"), async win => { await win.page.locator('[data-choice-row] summary, summary:has-text("More")').first().click(); });
  await look(w, "style", s("part-choice"), async win => { await win.page.locator('[data-insp-tab-btn="Style"]').first().click(); });
  await look(w, "style button", s("part-button"), async win => { await win.page.locator('[data-outline-row="part"]').nth(1).click(); await win.page.locator('[data-insp-tab-btn="Style"]:visible').first().click(); });
  await look(w, "more menu", s("part-choice"), async win => { await win.page.locator('summary:has-text("⋯")').first().click(); });
  await look(w, "themes library", "/admin/leadgen/themes?tab=library");
  await look(w, "themes used", "/admin/leadgen/themes", async win => { await win.page.locator('summary').first().click(); });
  await look(w, "product new", "/admin/leadgen/dyn/l8/offers/new");
  await look(w, "products", "/admin/leadgen/dyn/l8/offers");
  await look(w, "product", `/admin/leadgen/dyn/l8/offers/${w.ids.offers.plans}/edit`);
  await look(w, "names", `${q}#tab=ab`, async win => { await win.page.locator('[data-insp-tab-btn="Names"]').click(); });
  await look(w, "settings", `${q}#tab=templates`, async win => { await win.page.locator('[data-template-view="settings"]').click(); });
  await look(w, "name", `${q}#tab=builder`, async win => { await win.page.locator('[data-insp-tab-btn="Funnel settings"]').click(); });
  await look(w, "header", `${q}#tab=builder`, async win => { await win.page.locator('summary').first().click(); });
  await w.stop();
}, 600000);
