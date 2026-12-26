import { afterAll, beforeAll, expect, it } from "vitest";
import { API, EDITOR, openKit } from "./helpers/t02-nothing-lost";
import { judge, picture } from "./helpers/cms-design";
import { addSite } from "./helpers/x06-a2-sqlite";
process.env.DESIGN_PICS ||= process.env.HAND_PICTURES;
let kit: any, q: any, second: any;
const log: string[] = [], note = (s: string) => { log.push(s); };
beforeAll(async () => {
  kit = await openKit({ seedOffers: false });
  for (const s of ["East", "West"]) addSite(kit.database, s.toLowerCase(), s, "finance");
  const sec = async (n: string) => String((await kit.send("POST", "/sections", { section_name: n, activity: "quote_funnel", vertical: "health", headline_text: n, status: "active", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "q_t", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_n", props: { label: "Continue" } }] } })).public_id);
  const [w, d, d2] = [await sec("Welcome"), await sec("Details"), await sec("Details two")];
  await kit.send("POST", "/sections", { section_name: "Walk", activity: "outdoor_walks", vertical: "health", headline_text: "Walk", status: "active", content_json: { components: [{ type: "QuestionHeadline", question_id: "q_t", bind: "section_headline" }] } });
  const m = await kit.send("POST", "/quotes", { quote_name: "Member cover", funnel_name: "Member cover", activity: "quote_funnel", verticals: ["health"], status: "draft" });
  const id = String(m.public_id ?? m.quote.public_id);
  q = { id, funnel: m.funnels[0].public_id, variant: m.funnels[0].variants[0].public_id };
  await kit.send("PUT", `/variants/${q.variant}`, { pages: [{ name: "P", slots: [{ kind: "fixed", section_id: d }] }] });
  await kit.send("POST", `/quotes/${id}/shared-page`, { name: "Entry", sections: [{ section_id: w }] }).catch((e: Error) => note("shared " + e.message));
  await kit.send("POST", `/quotes/${id}/funnels`, { funnel_name: "Second", name: "Second" }).then((f: any) => { second = f; }).catch((e: Error) => note("second " + e.message));
  const st = await kit.send("GET", `/quotes/${id}/structure`); const f2 = st.funnels.find((f: any) => f.public_id !== q.funnel);
  if (f2) { second = { funnel: f2.public_id, variant: f2.variants[0].public_id }; await kit.send("PUT", `/variants/${second.variant}`, { pages: [{ name: "P", slots: [{ kind: "fixed", section_id: d2 }] }] }); }
}, 60_000);
afterAll(async () => { console.log("PROBE\n" + log.join("\n")); await kit?.close(); });
const url = (h = "") => `${EDITOR}/admin/leadgen/quotes/${q.id}/edit${h}`;
const wait = (p: any, ms = 700) => p.waitForTimeout(ms);
const state = (p: any) => p.evaluate(`JSON.stringify({top:[...document.querySelectorAll('.lg-qgroup')].filter(e=>e.getAttribute('aria-selected')==='true').map(e=>e.textContent),row:[...document.querySelectorAll('.lg-qrow .lg-qtab, [data-insp-entry=fn-board]>.studio-tabs>.studio-tab')].filter(e=>e.checkVisibility()).map(e=>(e.getAttribute('aria-selected')==='true'?'*':'')+e.textContent),panel:[...document.querySelectorAll('.lg-qpanel.active')].map(e=>e.dataset.panel),hash:location.hash})`);
const look = async (p: any, name: string, root: string, more: any = {}) => { for (const f of await judge(p, { root, ...more })) note(`${p.viewportSize().width} ${name}: ${f.rule}: ${f.says}`); };
const attempt = async (what: string, run: () => Promise<any>) => { try { await run(); } catch (e: any) { note(`FAILED ${what}: ${String(e.message).slice(0, 300)}`); } };
import app from "../src/index";
const served: string[] = [];
const fontsOf = async (p: any) => { await p.route("**/lgfonts/**", async (r: any) => { const u = new URL(r.request().url()); const a = await (app as any).fetch(new Request(u.href), kit.env, { waitUntil() {}, passThroughOnException() {} }); served.push(`${u.origin} ${a.status} ${a.headers.get("content-type")}`);
  await r.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: Buffer.from(await a.arrayBuffer()) }); }); return p; };
const T5 = ["Screens", "Look", "Logic", "Data", "Launch"];
const lines = (p: any) => p.evaluate(`JSON.stringify((() => { const y = e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }; const g = document.querySelector('.lg-qgroups'), row = [...document.querySelectorAll('.lg-qrow,[data-insp-entry=fn-board]>.studio-tabs')].find(e => e.checkVisibility()); const s = getComputedStyle(g); return { tabs: y(g), line: s.borderBottomWidth + s.borderBottomColor, row: row && y(row), first: row && y(row.querySelector('button')), rowLine: row && getComputedStyle(row).borderBottom, nav: getComputedStyle(document.querySelector('.lg-qtabs')).borderBottomWidth }; })())`);
const sites = (p: any) => p.evaluate(`JSON.stringify([...document.querySelectorAll('select,label,.form-help,button,span,p')].filter(e => e.checkVisibility() && (e.matches('[data-site-select],[id*=site]') || /site/i.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ')))).map(e => e.tagName + '#' + e.id + ' ' + e.textContent.trim().slice(0, 50)))`);
const settings = (p: any) => p.locator('[data-insp-tab-btn="Settings"]:visible').click(), nameTab = (p: any) => p.locator('[data-insp-tab-btn="Name"]:visible').click();
const act = (p: any) => p.locator('[data-insp-control="fn-board/name/activity"] select');
const board = (p: any) => p.evaluate(`JSON.stringify({ activity: JSON.parse(document.getElementById('lg-board-data').textContent).activity, lib: [...document.querySelectorAll('.lg-lc-name')].map(e => e.textContent), inert: [...document.querySelectorAll('.lg-board-shell,.lg-board-shell>*')].map(e => +e.hasAttribute('inert')).join(''), held: document.querySelector('[data-board-held]')?.textContent, ok: document.getElementById('lg-quote-ok').innerText, err: document.getElementById('lg-quote-error').innerText, headline: document.getElementById('lg-lander-headline')?.value, dialog: !!document.querySelector('[data-funnel-settings]')?.checkVisibility() })`);
const back = () => kit.send("PATCH", `/quotes/${q.id}`, { activity: "quote_funnel" });
const stored = () => JSON.stringify(kit.database.prepare("SELECT q.activity, v.lander_headline FROM leadgen_quotes q, leadgen_funnel_variants v WHERE q.public_id=? AND v.public_id=?").get(q.id, q.variant));
for (const width of [390, 1280]) {
  it("rows " + width, async () => {
    const p = await kit.open(width, width === 390 ? 844 : 900); await fontsOf(p); p.on("pageerror", (e: Error) => /serviceWorker/.test(e.message) || note("PAGE ERROR " + e.message)); const fonts: string[] = [];
    p.on("response", (r: any) => { if (/lgfonts/.test(r.url())) fonts.push(r.status() + " " + new URL(r.url()).pathname.slice(-32)); });
    await p.goto(url()); await wait(p, 1500);
    for (const t of T5) await attempt("tab " + t, async () => {
      await p.locator(`.lg-qgroup[data-qgroup=${t}]`).click(); await wait(p); note(`${width} ${t} ${await lines(p)}`);
      await look(p, t, ".lg-editor-head"); await look(p, t, ".lg-qtabs", { tabs: T5, tabsAt: ".lg-qgroup" }); if (t === "Screens") await look(p, t, "[data-insp-entry=fn-board]>.studio-tabs");
      await picture(p, "r-" + t.toLowerCase());
      for (const k of await p.locator(".lg-qrow .lg-qtab:visible").all()) { await k.click(); await wait(p, 500); note(`${width} ${t}/${await k.innerText()} sites ${await sites(p)}`); }
    });
    note(`${width} fonts ${[...new Set(served)]}; odd families ` + await p.evaluate(`JSON.stringify([...new Set([...document.querySelectorAll('.lg-editor-head *,.lg-qtabs *,[data-insp-host] :is(button,input,select,textarea)')].filter(e => !/^"?Inter/.test(getComputedStyle(e).fontFamily)).map(e => e.tagName + '.' + e.className + ' ' + getComputedStyle(e).fontFamily.slice(0, 30)))].slice(0, 12))`));
    await attempt("hang", async () => { await p.locator(".builder-context>summary").click(); await wait(p, 200); await look(p, "menu", ".builder-context>.builder-pop", { fits: true }); note(`${width} chip ${await p.locator("#lg-publish-badge").innerText()}`); await picture(p, "r-menu");
      await p.locator(".builder-context>summary").click(); await p.locator("#lg-preview-show").click(); await p.locator("[data-preview-stage] iframe").waitFor(); await wait(p, 400); await look(p, "preview", "#lg-preview", { fits: true }); await picture(p, "r-preview"); await p.keyboard.press("Escape");
      if (width === 390) { await p.locator(".builder-context>summary").click(); await p.locator("[data-top-checks]").click(); } else await p.locator(".lg-editor-head [data-checklist-show]").click(); await wait(p, 1200); await look(p, "checks", ".lg-editor-head [data-checklist-body]", { fits: true }); await picture(p, "r-checks"); });
    await p.close();
  }, 120_000);
  it("typed " + width, async () => {
    await back(); const p = await kit.open(width, width === 390 ? 844 : 900); await fontsOf(p); p.on("pageerror", (e: Error) => /serviceWorker/.test(e.message) || note("PAGE ERROR " + e.message)); await p.goto(url()); await wait(p, 1500);
    await attempt("nameless", async () => { await nameTab(p); await act(p).selectOption("__p15_new__"); for (const v of ["", "   "]) { await p.locator('[aria-label="New activity"]').fill(v); await p.locator("#lg-variant-save").click(); await wait(p, 1200);
      note(`${width} nameless ${stored()} ${await board(p)} field=${await p.locator('[aria-label="New activity"]').isVisible()} says=${await p.locator('[data-insp-control="fn-board/name/activity"]').innerText()}`); } await picture(p, "r-nameless"); await act(p).selectOption("quote_funnel"); });
    await attempt("typed", async () => {
      await settings(p); await p.locator("#lg-lander-headline").fill("Typed " + width); await nameTab(p); await act(p).selectOption("outdoor_walks"); await p.locator("#lg-variant-save").click(); await wait(p, 2500);
      note(`${width} held ${await board(p)} ${stored()}`); await settings(p); await wait(p, 400); note(`${width} in settings ${await p.locator("#lg-lander-headline").inputValue()}`); await picture(p, "r-held"); await look(p, "held", "[data-board-held]");
      await p.locator(".lg-qgroup[data-qgroup=Look]").click(); await wait(p); await p.locator(".lg-qgroup[data-qgroup=Screens]").click(); await wait(p, 1500); await settings(p); note(`${width} away and back ${await board(p)}`);
      await p.locator("[data-funnel-settings-save]").click(); await wait(p, 2500); note(`${width} saved ${await board(p)} ${stored()}`); });
    await back(); await p.goto("about:blank"); await p.goto(url()); await wait(p, 1500);
    await attempt("typed while it renews, then Cancel", async () => {
      let free: any; const gate = new Promise(r => { free = r; }); await p.route("**/edit*", async (r: any) => { if (r.request().resourceType() === "fetch") await gate; await r.fallback(); });
      await nameTab(p); await act(p).selectOption("outdoor_walks"); await p.locator("#lg-variant-save").click(); await wait(p, 1500); await settings(p); await p.locator("#lg-lander-headline").fill("Late"); free(); await wait(p, 1200); note(`${width} late ${await board(p)}`);
      await p.unroute("**/edit*"); await p.locator("[data-funnel-settings-close]").click(); await wait(p, 2500); note(`${width} cancelled ${await board(p)}`); });
    await back(); await p.goto("about:blank"); await p.goto(url()); await wait(p, 1500);
    await attempt("no answer", async () => {
      const geo = () => p.evaluate(`JSON.stringify(['name','activity','verticals'].map(n => { const l = document.querySelector('[data-insp-control="fn-board/name/' + n + '"]').getBoundingClientRect(); return [l.top, l.bottom]; }))`);
      await nameTab(p); note(`${width} gaps ${await geo()}`); await act(p).selectOption("outdoor_walks"); let no = true, tries = 0;
      await p.route("**/edit*", async (r: any) => { if (r.request().resourceType() === "fetch") { tries++; if (no) return r.abort(); } await r.fallback(); });
      await p.evaluate("window.stays = 1"); await p.locator("#lg-variant-save").click(); await wait(p, 2500); note(`${width} no answer ${await board(p)} same page=${await p.evaluate("window.stays")} tries=${tries}`); await look(p, "no answer", "[data-board-held]"); await picture(p, "r-noanswer");
      no = false; await p.locator(".lg-qgroup[data-qgroup=Look]").click(); await wait(p, 500); note(`${width} on Look ${await board(p)}`); await p.locator(".lg-qgroup[data-qgroup=Screens]").click(); await wait(p, 2000); note(`${width} again ${await board(p)} tries=${tries}`); await p.unroute("**/edit*"); });
    await back(); await p.goto("about:blank"); await p.goto(url()); await wait(p, 1500);
    await attempt("fix", async () => {
      await nameTab(p); await act(p).selectOption("outdoor_walks"); await p.route("**/header", async (r: any) => { if (r.request().method() === "PATCH") await new Promise(x => setTimeout(x, 1500)); await r.fallback(); });
      await p.locator("#lg-variant-save").click(); await wait(p, 200); await p.locator(".lg-qgroup[data-qgroup=Launch]").click(); await wait(p, 3000); note(`${width} away ${await board(p)}`);
      await p.evaluate(`(() => { const b = document.createElement('button'); b.setAttribute('data-publish-fix-tab', 'builder'); b.setAttribute('data-publish-fix-sel', '[data-funnel-col]'); document.getElementById('lg-quote-editor').appendChild(b); b.click(); b.remove(); })()`);
      await wait(p, 2500); note(`${width} fixed ${await board(p)} flash=${await p.locator("[data-funnel-col][data-publish-fix-flash]").count()} ${await state(p)}`); });
    await p.close();
  }, 120_000);
}
it("fonts refused, section editor", async () => {
  const p = await kit.open(1280, 900); await p.route("**/lgfonts/**", (r: any) => r.abort()); await p.goto(url()); await wait(p, 1500); await nameTab(p); await p.locator('[data-insp-control="fn-board/name/name"] input').fill("No font"); await p.locator("#lg-variant-save").click(); await wait(p, 1500);
  note(`refused ${await board(p)} ${await p.locator("#lg-quote-title").innerText()}`); await p.unroute("**/lgfonts/**");
  await fontsOf(p); const s = kit.database.prepare("SELECT public_id FROM leadgen_sections LIMIT 1").get().public_id; await p.goto(`${EDITOR}/admin/leadgen/sections/${s}/edit`); await wait(p, 2500);
  note("section editor " + await p.evaluate(`JSON.stringify([...document.fonts].filter(f => /Inter/.test(f.family)).map(f => f.weight + f.status))`)); await picture(p, "r-section");
  await p.close();
}, 60_000);
it("reports", () => expect(1).toBe(1));
