// Throwaway probe: prints what each press does.
import { afterAll, beforeAll, it, vi } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, openShop, type Shop } from "./helpers/t28-shop";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
type Obj = Record<string, any>; // eslint-disable-line
beforeAll(() => { vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false"); });
afterAll(async () => { vi.unstubAllEnvs(); await closeBrowser(); }, 30_000);
const go = (id = "go", label = "Continue", action?: Obj) => ({ type: "ContinueButton", question_id: id, props: { label, ...(action && { dyn: { button_action: action } }) } });
const text = (key: string) => ({ type: "FreeTextQuestion", question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "string", required: true, props: { label: key } });
const yes = (key: string) => ({ type: "ButtonAnswerGroup", question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "enum", required: true,
  props: { label: key + "?" }, choices: ["Yes", "No"].map(l => ({ label: l, value: l === "Yes" ? "true" : "false", analytics_id: key + l })) });
type Screen = { name: string; parts?: Obj[]; auto?: boolean; popup?: boolean };
const plain: Screen[] = ["Welcome", "Red", "Blue"].map(name => ({ name, parts: [go()] })).concat([{ name: "End", parts: [] }]);
type Tools = { page: Page; shop: Shop; at(sel: string, fx?: number): Promise<[number, number]>; tap(p: [number, number]): Promise<void>; gap(ms?: number): Promise<void>; now(): Promise<string>; press(sel: string): Promise<void> };
const CONT = "[data-lg-continue]:visible";
function state(name: string, o: { screens?: Screen[]; width?: number; mouse?: boolean; older?: boolean; before?(page: Page): Promise<unknown>; noWait?: boolean; inside?: boolean }, run: (t: Tools) => Promise<unknown>) {
  it(name, async () => {
    const ids: Obj = {}, seen = new Map<string, string>(); let scripts = "";
    const shop = await openShop({ width: o.width ?? 390, moments: {},
      async buildQuote(sqlite, api) {
        const made: Obj[] = [];
        for (const s of o.screens ?? plain) {
          const one = await api("POST", "/sections", { section_name: s.name, activity: "quote_funnel", vertical: "life", headline_text: s.name, status: "active",
            continue_mode: s.auto ? "auto_advance" : "button", ...(s.popup && { display_mode: "popup" }),
            content_json: { components: [{ type: "TextBlock", question_id: "line", props: { role: "body", text: "PAGE-" + s.name } },
              ...JSON.parse(JSON.stringify(s.parts ?? []).replaceAll("POPUP", String(made.find(m => m.popup)?.public_id)))] } });
          ids[one.public_id] = s.name; made.push({ ...one, popup: s.popup });
        }
        const pages = made.filter(m => !m.popup).concat(made.filter(m => m.popup));
        const quote = await api("POST", "/quotes", { quote_name: "P", activity: "quote_funnel", verticals: ["life"] }), funnel = quote.funnels[0];
        await api("PUT", "/variants/" + funnel.variants[0].public_id, { sections: pages.slice(1).map((m, position) => ({ section_id: m.id, position })) });
        await api("PUT", "/quotes/" + quote.public_id + "/shared-page", { name: "First", sections: [{ section_id: pages[0]!.id, position: 0 }] });
        await api("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: o.inside ? "inside_unit" : "below_unit", transition: "none" }, back: { style: "text", position: "below_card", label: "Back" } } });
        if (o.older) await markOlderEngine(sqlite, funnel.public_id);
        return quote.public_id;
      },
      async beforeVisit(page) {
        page.on("request", r => {
          const p = new URL(r.url()).pathname; if (p.includes("f-history")) scripts = "f-history";
          if (p !== "/lg/track") return;
          try { for (const e of JSON.parse(r.postData()!).events) if (/^(continue_click|answer_click)$/.test(e.event_type)) seen.set(e.event_id, e.event_type.split("_")[0] + ":" + ids[e.section_id ?? e.section_public_id]); } catch { /* kept by the browser */ }
        });
        await page.addInitScript(`window.__p=[];addEventListener("click",e=>{if(e.isTrusted)window.__p.push([Math.round(e.timeStamp),Math.round(e.clientX)+","+Math.round(e.clientY),(e.target.closest("button,a")||e.target).innerText?.trim().slice(0,14),e.detail])},true)`);
        await o.before?.(page);
      } });
    const { page } = shop;
    const t: Tools = { page, shop,
      async at(sel, fx = .5) { const b = (await page.locator(sel).first().boundingBox())!; return [b.x + b.width * fx, b.y + b.height / 2]; },
      tap: ([x, y]) => o.mouse || (o.width ?? 390) > 768 ? page.mouse.click(x, y) : page.touchscreen.tap(x, y),
      gap: (ms = 60) => page.waitForTimeout(ms),
      async press(sel) { await t.tap(await t.at(sel)); },
      now: () => page.evaluate(`(document.querySelector("[data-lg-dyn-popup-open]")?"popup+":"")+([...document.querySelectorAll("section[data-lg-section]")].filter(s=>!s.closest(".lg-dyn-popup-host")&&s.checkVisibility()).map(s=>(s.innerText.match(/PAGE-(\\w+)/)||[])[1]).join("+")||"none")`) as Promise<string>,
    };
    let out: unknown;
    try {
      if (!o.noWait) { await page.waitForFunction(`document.getElementById("lg-funnel-root")?.dataset.lgReady==="1"`); await page.waitForTimeout(400); }
      out = await run(t); await page.waitForTimeout(500);
      const end = await t.now(), clicks = await page.evaluate("window.__p");
      await page.evaluate(`dispatchEvent(new Event("pagehide"))`); await page.waitForTimeout(700);
      out = JSON.stringify({ out, end, scripts, seen: [...seen.values()].sort(), clicks, errors: shop.errors });
    } catch (e) { out = "BROKE " + String(e).slice(0, 300); } finally { await shop.close().catch(() => {}); }
    process.stdout.write(`\nPROBE ${name} => ${out}\n`);
  }, 90_000);
}
const twice = async (t: Tools, sel = CONT, n = 2, fx = .5) => { const p = await t.at(sel, fx); for (let i = 0; i < n; i++) { if (i) await t.gap(); await t.tap(p); } };

const ch = (key: string) => ["Yes", "No", "Maybe"].map(l => ({ label: l, value: l === "Yes" ? "true" : l, analytics_id: key + l, icon: "home", imageMediaId: "made-up/walk.png" }));
const base = (type: string, key: string, more: Obj = {}) => ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "enum", required: true, props: { label: key + "?" }, ...more });
const KINDS: [string, Obj, string][] = [
  ["buttons", yes("tea"), "[data-lg-choice]"],
  ["yes/no", base("TwoButtonYesNo", "tea", { answer_type: "boolean" }), "[data-lg-choice]"],
  ["icon cards", base("IconCardAnswerGrid", "tea", { choices: ch("tea") }), "[data-lg-choice]"],
  ["picture cards", base("ImageCardAnswerGrid", "tea", { choices: ch("tea") }), "[data-lg-choice]"],
  ["several answers", base("MultiChoiceCardGroup", "tea", { answer_type: "array", choices: ch("tea") }), "[data-lg-choice]"],
  ["tick box, its words", base("TwoButtonYesNo", "tea", { answer_type: "boolean", props: { label: "tea", yesLabel: "I agree to it", dyn: { tick_box: { must_tick: false } } }, dyn: { tick_box: { must_tick: false } } }), ".l2-tick-label"],
  ["tick box, the box", base("TwoButtonYesNo", "tea", { answer_type: "boolean", props: { label: "tea", yesLabel: "I agree to it" }, dyn: { tick_box: { must_tick: false } } }), "[data-l2-tick]"],
  ["dropdown", base("DropdownQuestion", "tea", { choices: ch("tea") }), "select"],
];
const PICKED = `JSON.stringify([...document.querySelectorAll("section[data-lg-section]")].filter(s=>s.checkVisibility()).flatMap(s=>[...s.querySelectorAll("[data-lg-choice][aria-checked=true],input:checked")].map(e=>e.getAttribute("data-lg-choice")||"ticked")))+" stored "+JSON.stringify(Object.keys(sessionStorage).flatMap(k=>{try{return Object.entries(JSON.parse(sessionStorage[k]).answers||{}).map(([n,a])=>n+"="+a.value)}catch{return[]}}))+" focus "+document.activeElement?.tagName`;
for (const [kind, part, sel] of KINDS.filter(k => /cards/.test(k[0]))) for (const width of [390, 1280]) {
  const auto = !/several|tick|dropdown/.test(kind);
  const screens: Screen[] = [plain[2]!, { name: "Tea", parts: auto ? [part] : [part, go()], auto }, { name: "Cake", parts: [yes("cake")], auto: true }, { name: "End" }];
  // The answer lies where Continue was.
  const under = async (t: Tools) => { const [x, y] = await t.at(CONT); await t.page.addStyleTag({ content: `section[data-lg-section]:nth-of-type(2) ${sel}:first-of-type{position:fixed!important;left:${x - 20}px!important;top:${y - 20}px!important;width:180px!important;height:44px!important;margin:0!important;z-index:99!important}` }); return [x, y] as [number, number]; };
  state(`answer: ${kind} ${width}`, { width, screens }, async t => {
    const p = await under(t); await t.tap(p); await t.gap(); await t.tap(p); await t.gap(600);
    const first = await t.now() + " " + await t.page.evaluate(PICKED);
    if (kind === "buttons") { await t.page.reload(); await t.gap(1200); }
    const reloaded = kind === "buttons" ? await t.now() + " " + await t.page.evaluate(PICKED) : undefined;
    if (kind !== "dropdown") await t.tap(await t.at(`section:nth-of-type(2) ${sel}`)); await t.gap(500);
    return { first, reloaded, later: await t.now() + " " + await t.page.evaluate(PICKED) };
  });
  if (kind === "buttons") {
    state(`answer: three taps ${width}`, { width, screens }, async t => { const p = await under(t); for (let i = 0; i < 3; i++) { await t.tap(p); await t.gap(); } });
    state(`answer: one second later ${width}`, { width, screens }, async t => { const p = await under(t); await t.tap(p); await t.gap(1000); await t.tap(p); });
    state(`answer: yes twice ${width}`, { width, screens: screens.slice(1) }, t => twice(t, "[data-lg-choice]:visible"));
  }
}
state("row1 touch", {}, t => twice(t));
state("three quick taps", {}, t => twice(t, CONT, 3));

state("preview", { noWait: true, before: page => page.addInitScript(`document.addEventListener("readystatechange",()=>document.body.setAttribute("data-lg-preview","1"),{once:true})`) }, async t => { await t.page.waitForSelector(CONT); await t.gap(2500); await twice(t); });
for (const inside of [false, true]) state("two continues, inside " + inside, { inside, screens: [{ name: "Welcome", parts: [go("a", "One"), go("b", "Two")] }, ...plain.slice(1)] }, async t => {
  const all = await t.page.evaluate(`[...document.querySelectorAll("section:first-of-type [data-lg-continue]")].map(b=>[b.innerText,b.checkVisibility(),Math.round(b.getBoundingClientRect().y)])`) as Array<[string, boolean, number]>;
  const seen = t.page.locator(CONT), n = await seen.count(), spots: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) { const b = (await seen.nth(i).boundingBox())!; spots.push([b.x + b.width / 2, b.y + b.height / 2]); }
  for (const p of spots) { await t.tap(p); await t.gap(); }
  return { all, spots };
});
