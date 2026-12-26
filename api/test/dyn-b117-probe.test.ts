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
for (const width of [390, 1280]) it("walk " + width, async () => {
  const p = await kit.open(width, width === 390 ? 844 : 900); p.on("pageerror", (e: Error) => note("PAGE ERROR " + e.message));
  await p.goto(url()); await wait(p, 1500);
  note(`${width} open ${await state(p)}`);
  const bar = () => p.evaluate(`JSON.stringify([...document.querySelector('.lg-editor-head').querySelectorAll(':scope>*, .lg-build-checklist>button')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().width>0).map(e=>{const r=e.getBoundingClientRect();return [e.innerText.slice(0,14),Math.round(r.left),Math.round(r.right),Math.round(r.top),Math.round(r.height)]}))`);
  note(`${width} bar ${await bar()}`); note(`${width} colours ` + await p.evaluate(`[...document.querySelectorAll(".lg-editor-head>:is(a,button),.lg-editor-head>*>:is(summary,button)")].filter(e=>e.checkVisibility()).map(e=>e.innerText.trim()+" "+getComputedStyle(e).backgroundColor+getComputedStyle(e).color).join(" | ")`));
  for (const t of ["Screens", "Look", "Logic", "Data", "Launch"]) await attempt("tab " + t, async () => {
    await p.locator(`.lg-qgroup[data-qgroup=${t}]`).click(); await wait(p); note(`${width} ${t} ${await state(p)}`);
    await look(p, t, ".lg-editor-head"); await look(p, t, ".lg-qtabs", { tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: ".lg-qgroup" });
    if (t === "Screens") await look(p, t, "[data-insp-entry=fn-board]>.studio-tabs");
    await picture(p, "top-" + t.toLowerCase());
    if (t !== "Screens" && t !== "Data") { const l = p.locator(".lg-qrow .lg-qtab:visible"); await l.last().click(); await wait(p); const a = await state(p); await p.reload(); await wait(p, 1200); note(`${width} later ${a} reloaded ${await state(p)}`); if (t === "Look") await picture(p, "templates"); await p.locator(`.lg-qgroup[data-qgroup=${t}]`).click(); await wait(p); note(`${width} again ${await state(p)}`); }
    // Preview on every tab
    const [r] = await Promise.all([p.waitForRequest((r: any) => /\/preview$/.test(r.url()) && r.method() === "POST" && !JSON.parse(r.postData()).draft_theme), p.locator("#lg-preview-show").click()]);
    await p.locator("[data-preview-stage] iframe").waitFor(); await wait(p, 400);
    note(`${width} preview ${t} ${r.url().slice(-40)} ${r.postData()} ${(await p.frameLocator("[data-preview-stage] iframe").locator("body").innerText()).replace(/\s+/g, " ").slice(0, 60)} site=${await p.locator("#lg-site-select option:checked").innerText()}`);
    if (t === "Screens") { await look(p, "preview", "#lg-preview", { fits: true }); await picture(p, "top-preview"); }
    await p.keyboard.press("Escape");
  });
  await attempt("menu", async () => { await p.locator(".builder-context>summary").click(); await wait(p, 200); await look(p, "menu", ".builder-context>.builder-pop", { fits: true }); await picture(p, "top-settings"); note(`${width} menu ${(await p.locator(".builder-context>.builder-pop").innerText()).replace(/\n+/g, " | ")}`);
    await p.locator("[data-name-field=activity]").click(); await wait(p); note(`${width} activity focus ${await p.evaluate("document.activeElement.outerHTML.slice(0,80)")} ${await state(p)}`);
    await p.locator(".builder-context>summary").click(); await p.locator("#lg-quote-rename").click(); await wait(p); note(`${width} rename focus ${await p.evaluate("document.activeElement.outerHTML.slice(0,80)")}`);
    await look(p, "name", "[data-insp-entry=fn-board] [data-insp-tab=Name]", { fits: true }); await picture(p, "screens-name"); });
  await attempt("checks", async () => { if (width === 390) { await p.locator(".builder-context>summary").click(); await p.locator("[data-top-checks]").click(); } else await p.locator(".lg-editor-head [data-checklist-show]").click(); await wait(p, 1200);
    await look(p, "checks", ".lg-editor-head [data-checklist-body]", { fits: true }); await picture(p, "top-checks"); note(`${width} checks ${(await p.locator(".lg-editor-head [data-checklist-body]").innerText()).replace(/\n+/g, " | ").slice(0, 700)}`);
    await p.locator('.lg-editor-head [data-checklist-open="8"]').click(); await wait(p); note(`${width} step 8 ${await state(p)}`); });
  await p.reload(); await wait(p, 1200);
  await attempt("publish", async () => { await p.locator(".lg-qgroup[data-qgroup=Look]").click(); const n = kit.sent.filter((s: any) => !/preview/.test(s.path)).length; await p.locator("#lg-publish-goto").click(); await wait(p); note(`${width} publish ${await state(p)} writes ${kit.sent.filter((s: any) => !/preview/.test(s.path)).length - n}`); });
  await attempt("sites", async () => {
    let free: any; const held = new Promise(r => { free = r; });
    await p.locator("#lg-preview-show").click(); await p.locator("[data-preview-stage] iframe").waitFor();
    await p.locator("#lg-site-select").selectOption("east"); await p.locator("[data-preview-stage] iframe").waitFor(); await p.keyboard.press("Escape"); await p.locator("#lg-preview-show").click(); note(`${width} east kept ${await p.locator("#lg-site-select").inputValue()}`); await p.locator("[data-preview-stage] iframe").waitFor();
    await p.route("**/preview", async (route: any) => { if (JSON.parse(route.request().postData()).site_id === "east") await held; await route.fallback(); });
    await p.locator("#lg-site-select").selectOption(""); await p.locator("#lg-site-select").selectOption("east"); await p.locator("#lg-site-select").selectOption("west"); await p.locator("[data-preview-stage] iframe").waitFor(); free(); await wait(p); note(`${width} late east: ${await p.locator("#lg-site-select").inputValue()} frames ${await p.locator("[data-preview-stage] iframe").count()}`);
    await p.unroute("**/preview"); await p.route("**/preview", (r: any) => r.abort()); await p.locator("#lg-site-select").selectOption("east"); await wait(p); note(`${width} no preview: ${await p.locator("#lg-preview [role=status]").innerText()}`); await look(p, "preview failed", "#lg-preview", { fits: true }); await p.unroute("**/preview"); await p.keyboard.press("Escape"); });
  if (second) await attempt("second", async () => { for (const tab of ["themes", "templates", "ab"]) { await p.goto("about:blank"); await p.goto(url(`${tab === "ab" ? "?variant=" + second.variant : ""}#tab=${tab}&funnel=${second.funnel}`)); await wait(p, 1200); note(`${width} second ${await state(p)}`); await p.reload(); await wait(p, 1000);
    const [r] = await Promise.all([p.waitForRequest((r: any) => /\/preview$/.test(r.url())), p.locator("#lg-preview-show").click()]); note(`${width} second preview own=${r.url().includes(second.variant)} ${await state(p)}`); } });
  await attempt("bookmarks", async () => { for (const tab of ["builder", "templates", "themes", "ab", "activation", "analytics", "dyn-variables", "dyn-popups", "dyn-connectors", "dyn-flow"]) { await p.goto("about:blank"); await p.goto(url("#tab=" + tab)); await wait(p, 900); note(`${width} ${tab} ${await state(p)}`); await look(p, tab, ".lg-editor-head"); await look(p, tab, ".lg-qtabs"); } });
  await attempt("history", async () => { await p.goto(`${EDITOR}/admin/leadgen/quotes`); await p.goto(url()); await wait(p, 900); await p.locator(".lg-qgroup[data-qgroup=Logic]").click(); await p.locator('[data-tab=dyn-flow]').click(); await p.locator("#lg-preview-show").click(); await wait(p); await p.keyboard.press("Escape"); await p.goBack(); note(`${width} back ${p.url()}`); });
}, 240_000);
for (const width of [390, 1280]) it("save " + width, async () => {
  const p = await kit.open(width), name = () => p.locator('[data-insp-control="fn-board/name/name"] input'); let stay = false; const asked: string[] = [];
  p.removeAllListeners("dialog"); p.on("dialog", (d: any) => { asked.push(d.type()); (stay ? d.dismiss() : d.accept()).catch(() => {}); });
  const edit = async (v: string) => { await p.goto("about:blank"); await p.goto(url()); await wait(p, 900); await p.locator('[data-insp-tab-btn="Name"]:visible').click(); await name().click(); await name().fill(v); };
  const stored = () => kit.database.prepare("SELECT quote_name FROM leadgen_quotes WHERE public_id=?").get(q.id).quote_name;
  const said = async () => `${await p.locator("#lg-quote-ok").innerText().catch(() => "")}/${await p.locator("#lg-quote-error").innerText().catch(() => "")}`;
  await edit("Summer"); stay = true; await p.locator(".lg-top-back").click({ noWaitAfter: true }); await wait(p); note(`${width} stay asked=${asked} ${await name().inputValue()} ${p.url().slice(-5)}`); stay = false;
  await name().fill(""); await p.locator("#lg-variant-save").click(); await wait(p); note(`${width} empty: ${await said()} stored=${stored()}`); await look(p, "error", "#lg-quote-error"); await picture(p, "refused");
  await edit("Summer"); let n = 0; await p.route("**/header", async (r: any) => { if (r.request().method() === "PATCH") { n++; await new Promise(x => setTimeout(x, 3000)); } await r.fallback(); });
  await p.locator("#lg-variant-save").click(); await wait(p, 300); const off = await p.locator("#lg-variant-save").isDisabled(); await p.locator("#lg-variant-save").click({ force: true }).catch(() => {}); await p.locator(".lg-qgroup[data-qgroup=Launch]").click(); await wait(p, 3500);
  note(`${width} twice off=${off} writes=${n} ${await said()} title=${await p.locator("#lg-quote-title").innerText()} ${await state(p)}`); await p.unroute("**/header"); await p.reload(); note(`${width} reload ${await p.locator("#lg-quote-title").innerText()}`);
  await edit("A much longer name for this funnel, summer cover of members"); await p.route("**/header", (r: any) => r.request().method() === "PATCH" ? undefined : r.fallback()); await p.locator("#lg-variant-save").click(); await wait(p, 16_500); note(`${width} silent: ${await said()} value=${(await name().inputValue()).slice(0, 12)} off=${await p.locator("#lg-variant-save").isDisabled()} stored=${stored()}`);
  await p.unroute("**/header"); await p.locator("#lg-variant-save").click(); await wait(p, 1000); note(`${width} again: ${await said()} ${stored()}`); await look(p, "long", ".lg-editor-head"); await p.locator(".builder-context>summary").click(); await look(p, "long menu", ".builder-context>.builder-pop", { fits: true }); await picture(p, "long");
  await p.goto(`${EDITOR}/admin/leadgen/quotes`).catch(() => {}); await kit.send("PATCH", `/quotes/${q.id}`, { quote_name: "Member cover" });
}, 120_000);

for (const width of [390, 1280]) it("activity " + width, async () => {
  const p = await kit.open(width); await p.goto(url()); await wait(p, 1200);
  const board = () => p.evaluate(`JSON.stringify([JSON.parse(document.getElementById('lg-board-data').textContent).activity, document.querySelector('.lg-board-shell').hasAttribute('inert'), document.querySelector('.lg-board-shell').checkVisibility(), document.querySelectorAll('[data-panel=builder]').length])`);
  const pick = async (v: string) => { await p.locator('[data-insp-tab-btn="Name"]:visible').click(); await wait(p, 400); await p.locator('[data-insp-control="fn-board/name/activity"] select').selectOption(v); };
  await pick("outdoor_walks"); await p.locator("#lg-variant-save").click(); await wait(p, 2500);
  note(`${width} activity saved ${await board()} ${await p.locator("#lg-quote-ok").innerText()} ${await state(p)}`);
  await p.locator('[data-insp-tab-btn="Pages"]:visible').click(); await wait(p, 300); note(`${width} pages ${await board()} library ${(await p.locator("[data-lib-section], .lg-lib-card, [data-library-list]").allInnerTexts()).join(",").replace(/\s+/g, " ").slice(0, 120)}`); await picture(p, "pages-after-activity");
  await p.goto("about:blank"); await p.goto(url()); await wait(p, 1200);
  await pick("quote_funnel"); await p.route("**/header", async (r: any) => { if (r.request().method() === "PATCH") await wait(p, 1000); await r.fallback(); });
  await p.locator("#lg-variant-save").click(); await p.locator(".lg-qgroup[data-qgroup=Launch]").click(); await wait(p, 2500); note(`${width} away ${await state(p)} ${await board()}`);
  await p.locator(".lg-qgroup[data-qgroup=Screens]").click(); await wait(p, 2000); note(`${width} return ${await state(p)} ${await board()}`);
  await p.unroute("**/header"); await p.route("**/header", (r: any) => r.request().method() === "PATCH" ? r.fulfill({ status: 409, json: { error: "Changed elsewhere." } }) : r.fallback()); await pick("outdoor_walks"); await p.locator("#lg-variant-save").click(); await wait(p, 800); note(`${width} refused ${await p.locator("#lg-quote-error").innerText()} ${await board()}`);
  await p.unroute("**/header"); await p.goto("about:blank"); await p.goto(url()); await wait(p, 1000);
  const list = () => p.locator(".lg-editor-head [data-checklist-body]").isVisible();
  const openList = async () => { if (width === 390) { await p.locator(".builder-context>summary").click(); await p.locator("[data-top-checks]").click(); } else await p.locator(".lg-editor-head [data-checklist-show]").click(); await wait(p, 200); };
  const seen: string[] = []; for (const b of ["#lg-publish-goto", ".lg-qgroup[data-qgroup=Look]", ".lg-qtab[data-tab=templates]", "#lg-preview-show", ".builder-context>summary"]) { await openList(); const was = await list(); await p.evaluate(`document.querySelector(${JSON.stringify(b)}).click()`); await wait(p, 200); seen.push(`${b} ${was}>${await list()}`); await p.keyboard.press("Escape"); await p.evaluate("document.querySelector('.builder-context').open=false"); await wait(p, 100); }
  for (const how of ["Escape", "hide"]) { await openList(); how === "Escape" ? await p.keyboard.press("Escape") : await p.locator(".lg-editor-head [data-checklist-hide]").click(); await wait(p, 100); seen.push(`${how} ${await list()} focus ${await p.evaluate("document.activeElement.innerText")}`); }
  note(`${width} list ${seen.join(" | ")}`);
}, 90_000);
