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
function state(name: string, o: { screens?: Screen[]; width?: number; mouse?: boolean; older?: boolean; before?(page: Page): Promise<void>; noWait?: boolean; inside?: boolean }, run: (t: Tools) => Promise<unknown>) {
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
state("row1 touch", {}, t => twice(t));
state("row1 mouse 390", { mouse: true }, t => twice(t));
state("row1 mouse 1280", { width: 1280 }, t => twice(t));
state("row2 frame continue", { screens: plain.map(s => s.name === "Red" ? { name: "Red" } : s) }, t => twice(t));
state("row3+4 back, then twice", {}, async t => { await t.press(CONT); await t.gap(700); await t.press("[data-lg-back]:visible"); await t.gap(700); const a = await t.now(); await twice(t); return a; });
state("row5 reload", {}, async t => { await t.press(CONT); await t.gap(700); await t.page.reload(); await t.gap(1200); return t.now(); });
state("row6 after 1s", {}, async t => { await t.press(CONT); await t.gap(1000); await t.press(CONT); });
state("row7 yes twice", { screens: [{ name: "Tea", parts: [yes("tea")], auto: true }, { name: "Cake", parts: [yes("cake")], auto: true }, { name: "End" }] }, t => twice(t, "[data-lg-choice]:visible"));
for (const taps of [1, 2]) state(`row8 attempt held, ${taps} tap(s)`, { noWait: true, before: page => page.route("**/lg/attempt*", async r => { await new Promise(d => { (page as Obj).free = d; }); await r.fallback(); }) },
  async t => { await t.page.waitForSelector(CONT); await t.gap(1500); await twice(t, CONT, taps); await t.gap(700); const held = await t.now(); (t.page as Obj).free(); await t.gap(1500); return held; });
state("row9 far left, far right", {}, async t => { const l = await t.at(CONT, .06), r = await t.at(CONT, .94); await t.tap(l); await t.gap(); await t.tap(r); });
state("three quick taps", {}, t => twice(t, CONT, 3));
const need: Screen[] = [{ name: "Welcome", parts: [text("nick"), go()] }, ...plain.slice(1)];
state("refused twice, filled, once", { screens: need }, async t => { await twice(t); await t.gap(300); const a = await t.now(); await t.page.locator("input:visible").first().fill("x"); await t.press(CONT); return a; });
state("refused, filled at once by script, pressed again at once", { screens: need }, async t => { const p = await t.at(CONT); await t.tap(p); await t.gap(100); await t.page.locator("input:visible").first().fill("x"); await t.tap(await t.at(CONT)); });
state("continue then answer under the finger", { screens: [{ name: "Welcome", parts: [go()] }, { name: "Tea", parts: [yes("tea")], auto: true }, { name: "End" }] },
  async t => { const p = await t.at(CONT); await t.tap(p); await t.gap(30); await t.tap(await t.at("[data-lg-choice]:visible")); });
state("continue then a Skip button under the finger", { screens: [plain[0]!, { name: "Red", parts: [go("s", "Continue", { do: "skip" })] }, ...plain.slice(2)] }, t => twice(t));
const pop: Screen[] = [{ name: "Wait", popup: true, parts: [go()] }, { name: "Welcome", parts: [go("o", "Open", { do: "popup_open", popup: "POPUP" })] }, ...plain.slice(1)];
state("popup: continue twice", { screens: pop }, async t => { await t.page.getByText("Open").first().tap(); await t.gap(900); const a = await t.now(); await twice(t, "[data-lg-dyn-popup-open] button.lg-continue:visible"); return a; });
state("back then continue at once", {}, async t => { await t.press(CONT); await t.page.locator("[data-lg-back]:visible").first().tap(); const a = await t.now(); await t.press(CONT); return a; });
state("browser back then continue at once", {}, async t => { const p = await t.at(CONT); await t.tap(p); await t.gap(40); await t.page.evaluate("history.back()"); await t.gap(40); const a = await t.now(); await t.tap(p); return a; });
for (const taps of [1, 2]) state(`scripts held, ${taps} tap(s) before them`, { noWait: true, before: page => page.route("**/lg/runtime/**", async r => { await ((page as Obj).gate ??= new Promise(d => { (page as Obj).free = d; })); await r.fallback(); }) },
  async t => { await t.page.waitForSelector(CONT); await t.gap(500); await twice(t, CONT, taps); await t.gap(300); (t.page as Obj).free(); await t.gap(1500); });
state("page busy 700ms between the taps", {}, async t => { const p = await t.at(CONT); await t.page.evaluate(`addEventListener("click",()=>{const e=performance.now()+700;while(performance.now()<e);},{once:true})`); await Promise.all([t.tap(p), t.gap(80).then(() => t.tap(p))]); });
state("two continues on one screen", { inside: true, screens: [{ name: "Welcome", parts: [go("a", "One"), go("b", "Two")] }, ...plain.slice(1)] }, async t => { const a = await t.at("button:visible:has-text('One')"), b = await t.at("button:visible:has-text('Two')"); await t.tap(a); await t.gap(); await t.tap(b); return [a, b]; });
state("keyboard enter twice", { width: 1280 }, async t => { await t.page.locator(CONT).first().focus(); await t.page.keyboard.press("Enter"); await t.gap(); await t.page.locator(CONT).first().focus(); await t.page.keyboard.press("Enter"); });
state("mouse then keyboard", { width: 1280 }, async t => { await t.press(CONT); await t.gap(); await t.page.locator(CONT).first().focus(); await t.page.keyboard.press("Enter"); });
state("preview", { noWait: true, before: page => page.route(u => u.pathname === "/lg/plans", async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace("<body", '<body data-lg-preview="1"') }); }) }, async t => { await t.page.waitForSelector(CONT); await t.gap(2500); await twice(t); });
state("older engine", { older: true }, t => twice(t));
state("two continues, a required answer missing, both pressed", { inside: true, screens: [{ name: "Welcome", parts: [text("nick"), go("a", "One"), go("b", "Two")] }, ...plain.slice(1)] }, async t => { await t.press("button:visible:has-text('One')"); await t.gap(); await t.press("button:visible:has-text('Two')"); });
for (const how of ["pay at once", "continue twice"]) it(how, async () => {
  let out: unknown; const shop = await openShop({ moments: {} });
  try {
    const { page } = shop; await page.locator("input:visible").first().fill("buyer@example.com"); await page.waitForTimeout(500);
    await page.evaluate(`window.__p=[];addEventListener("click",e=>{if(e.isTrusted)__p.push([Math.round(e.timeStamp),e.target.closest("button")?.innerText.slice(0,30)])},true)`);
    const b = (await page.locator(CONT).first().boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.touchscreen.tap(x, y);
    if (how === "continue twice") { await page.waitForTimeout(60); await page.touchscreen.tap(x, y); }
    else await page.evaluate(`new Promise(d=>{const f=()=>{const b=document.querySelector("[data-lg-pay-confirm]");b&&b.checkVisibility()&&!b.disabled?d():requestAnimationFrame(f)};f()})`).then(() => page.locator("[data-lg-pay-confirm]").first().tap());
    await page.waitForTimeout(4000);
    const here = await page.evaluate(`[...document.querySelectorAll("[data-lg-pay-confirm],[data-lg-continue]")].filter(b=>b.checkVisibility()).map(b=>b.innerText+(b.hasAttribute("data-lg-continue")?" (continue)":" (pay)"))`);
    out = JSON.stringify({ clicks: await page.evaluate("__p"), here, body: (await page.locator("body").innerText()).slice(0, 120), errors: shop.errors });
  } catch (e) { out = "BROKE " + String(e).slice(0, 300); } finally { await shop.close().catch(() => {}); }
  process.stdout.write(`\nPROBE ${how} => ${out}\n`);
}, 60_000);
