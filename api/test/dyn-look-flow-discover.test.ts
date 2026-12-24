import { it } from "vitest";
import { startWorld, type World, type Win } from "./helpers/dyn-look-flow-world";
const buttons = (win: Win) => win.page.evaluate(`[...document.querySelectorAll('button,[role=button],[role=menuitem],input[type=submit],summary')].filter(e => e.checkVisibility()).map(e => (e.id ? '#' + e.id + ' ' : '') + [...e.attributes].filter(a => a.name.startsWith('data-') && a.name !== 'data-pin').map(a => '[' + a.name + '=' + a.value.slice(0, 30) + ']').slice(0,3).join('') + ' «' + (e.innerText || e.value || '').trim().slice(0, 40).replace(/\\n/g, '/') + '»' + (e.disabled ? ' off' : '')).join('\\n')`);
const text = (win: Win) => win.page.evaluate(`document.body.innerText.replace(/\\n+/g, ' / ').slice(0, 1800)`);
async function look(w: World, name: string, address: string, before?: (win: Win) => Promise<void>) {
  const t = Date.now(), win = await w.open(address);
  try {
    await win.page.waitForTimeout(1500);
    if (before) await before(win).catch(e => console.log("BEFORE failed", String(e).slice(0, 300)));
    console.log(`### ${name} ${Date.now() - t}ms asked=${JSON.stringify(win.asked)} writes=${JSON.stringify(w.writes.map(x => [x.method, x.path, x.status, x.body.slice(0, 120)]))}\n${await buttons(win)}\n--- ${await text(win)}`);
  } finally { await win.page.close(); w.writes.length = 0; }
}
it("discover", async () => {
  const w = await startWorld(), q = `/admin/leadgen/quotes/${w.ids.quote}/edit`;
  for (const tab of ["builder", "templates", "themes", "ab", "activation", "dyn-variables", "dyn-popups", "dyn-flow", "dyn-connectors"]) {
    await look(w, tab, `${q}?tab=${tab}#tab=${tab}`);
  }
  await look(w, "builder kebab", `${q}#tab=builder`, async win => { await win.page.locator("[data-funnel-kebab]").nth(1).click(); });
  await look(w, "templates ab", `${q}#tab=templates`, async win => { await win.page.locator("#lg-tpl-ab-btn").click(); });
  await look(w, "quotes", "/admin/leadgen/quotes", async win => { await win.page.locator(".lg-kebab,[data-kebab],[aria-haspopup]").first().click(); });
  await look(w, "sections", "/admin/leadgen/sections", async win => { await win.page.locator(".lg-kebab,[data-kebab],[aria-haspopup]").first().click(); });
  await look(w, "section", `/admin/leadgen/sections/${w.ids.sections["part-choice"]}/edit?quote_id=${w.ids.quote}`);
  await look(w, "themes page", "/admin/leadgen/themes");
  await look(w, "theme manager", "/admin/leadgen/theme-manager");
  await w.stop();
}, 600000);
