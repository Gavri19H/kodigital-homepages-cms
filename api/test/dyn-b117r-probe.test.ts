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
for (const width of [390, 1280]) it("states " + width, async () => {
  const p = await kit.open(width, width === 390 ? 844 : 900); await fontsOf(p); await p.goto(url()); await wait(p, 1500); await nameTab(p); const box = p.locator('[aria-label="New activity"]');
  const shot = async (n: string) => { await wait(p, 300); await picture(p, "n-" + n); await look(p, n, "[data-insp-entry=fn-board] [data-insp-tab=Name]");
    note(`${width} ${n} ` + await p.evaluate(`JSON.stringify([...document.querySelectorAll('[data-insp-control="fn-board/name/activity"] :is(select,input,p),[data-insp-control="fn-board/name/verticals"]')].map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [e.tagName, r.left, r.top, r.bottom, s.fontSize, s.fontWeight, s.paddingLeft, s.backgroundColor]; }))`)); };
  await shot("old"); await act(p).selectOption("__p15_new__"); await shot("empty"); await p.locator("#lg-variant-save").click(); await wait(p, 1200); await shot("refused"); await box.fill("Garden walks"); await shot("typed"); await act(p).selectOption("quote_funnel"); await shot("back"); await p.close();
}, 60_000);
it("reports", () => expect(1).toBe(1));
