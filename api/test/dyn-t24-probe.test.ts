// @ts-nocheck
// Throwaway probe, never merged.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => { await browser.close(); });
const zip = { t: "ZipInputQuestion", html: '<input type="text" data-lg-input>', cv: {} };
const list = { t: "DropdownQuestion", html: '<select data-lg-input><option value="">Pick</option><option value="a">A</option><option value="b">B</option></select>', cv: {} };
const phone = { t: "PhoneInputQuestion", html: '<input type="tel" data-lg-input>', cv: { phone: { scaffold: "(___) ___-____", digit_count: 10, normalize: "digits", pattern: "^\\d{10}$" } } };
const slider = { t: "SliderQuestion", html: '<div class="lg-range"><input type="range" min="0" max="100" step="10" value="55" data-lg-input></div>', cv: {} };
type Part = typeof zip | typeof list | typeof phone | typeof slider;
const page = (parts: Part[], required: boolean) => {
  const components = parts.map((p, i) => ({ question_id: "q" + i, question_key: "k" + i, internal_field: "f" + i, type: p.t, required, props: {}, client_validation: p.cv }));
  const sec = (n: number, c: unknown[]) => ({ section_public_id: "lgs_" + n, section_index: n, headline: "H", continue_mode: "button", address_validation_enabled: false, section_mapping_version: 0, answer_mapping_version: "0", components: c });
  const config = { quote_id: "lgq_1", funnel_id: "lgf_1", funnel_variant_id: "lgn_1", funnel_name: "F", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "h", ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "", traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [sec(0, components), sec(1, [])] };
  const cont = '<button type="button" data-lg-continue>Continue</button>';
  return '<!doctype html><body><div id="lg-funnel-root"><main data-lg-mount><section data-lg-section data-lg-section-id="lgs_0" data-lg-index="0">' +
    parts.map((p, i) => `<div data-lg-question="q${i}" data-question-id="q${i}" data-lg-field="f${i}">${p.html}</div>`).join("") + cont +
    '</section><section hidden data-lg-section data-lg-section-id="lgs_1" data-lg-index="1"><button type="button" data-lg-back>Back</button>' + cont + '</section></main></div>' +
    `<script type="application/json" id="lg-config">${JSON.stringify(config)}</script><script>window.__LG_PREHYDRATE_QUEUE__=[];document.addEventListener("click",e=>{const x=e.target.closest("[data-lg-continue]");if(x&&document.getElementById("lg-funnel-root").getAttribute("data-lg-ready")!="1")__LG_PREHYDRATE_QUEUE__.push({el:x,t:1})},true)</script>`;
};
for (const [engine, js] of [["older", LEADGEN_RUNTIME_JS], ["newer", LG_DYN_ENGINE_JS]] as const) describe(engine, () => {
  const visit = async (parts: Part[], required: boolean, before: (p: Page) => Promise<void>, press: boolean) => {
    const p = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const sent: string[] = [], faults: string[] = [];
    p.on("pageerror", e => faults.push(String(e)));
    await p.route("**/*", async r => {
      const u = r.request().url();
      if (u.includes("/lg/attempt")) { await new Promise(d => setTimeout(d, 300)); return r.fulfill({ json: { funnel_attempt_id: "att_1", signed_config_token: "t", session_id: "s1" } }); }
      if (r.request().method() === "POST") { sent.push(r.request().postData() ?? ""); return r.fulfill({ status: 204 }); }
      return r.fulfill({ contentType: "text/html", body: page(parts, required) });
    });
    await p.goto("http://probe.test/x");
    await before(p);
    await p.addScriptTag({ content: js });
    await p.waitForSelector('[data-lg-ready="1"]');
    if (press) await p.locator('section:not([hidden]) [data-lg-continue]').click();
    await p.waitForTimeout(2500);
    const out = await p.evaluate(() => ({ screen: document.querySelector("section:not([hidden])")!.getAttribute("data-lg-index"), answers: (window as any).__LG_ENGINE__.getAnswers(), values: [...document.querySelectorAll("[data-lg-input]")].map((x: any) => x.value), text: document.querySelector("section")!.textContent }));
    await p.close();
    const all = sent.join("\n"); const n = (t: string) => all.split(`"${t}"`).length - 1;
    return { ...out, faults, clicks: n("continue_click"), changes: n("answer_change"), errors: n("validation_error") };
  };
  const type = (t: string) => async (p: Page) => { await p.locator("[data-lg-input]").first().click(); await p.keyboard.type(t); };
  it("1", async () => { const r = await visit([zip], true, type("10001"), true); console.log(engine, 1, JSON.stringify(r)); expect(r).toMatchObject({ screen: "1", answers: { f0: "10001" }, clicks: 1, changes: 1, errors: 0, faults: [] }); });
  it("2", async () => { const r = await visit([zip], true, async p => { await type("10001")(p); await p.locator("[data-lg-continue]").first().click(); }, false); console.log(engine, 2, JSON.stringify(r)); expect(r).toMatchObject({ screen: "1", answers: { f0: "10001" }, clicks: 1, changes: 1, errors: 0, faults: [] }); });
  it("3", async () => { const r = await visit([zip], true, type("123"), true); console.log(engine, 3, JSON.stringify(r)); expect(r).toMatchObject({ screen: "0", answers: { f0: "123" }, errors: 1 }); });
  it("4", async () => { const r = await visit([list], true, async p => { await p.selectOption("select", "b"); }, true); expect(r).toMatchObject({ screen: "1", answers: { f0: "b" } }); });
  it("5", async () => { const r = await visit([phone], true, type("2025550123"), true); expect(r).toMatchObject({ screen: "1", answers: { f0: "2025550123" }, values: ["(202) 555-0123"] }); });
  it("6", async () => { const r = await visit([zip], true, async p => { await p.locator("[data-lg-continue]").first().click(); }, false); console.log(engine, 6, JSON.stringify(r)); expect(r).toMatchObject({ screen: "0", answers: {}, errors: 1, changes: 0 }); });
  it("7", async () => { const r = await visit([zip, list, slider, phone], false, async () => {}, true); console.log(engine, 7, JSON.stringify(r)); expect(r).toMatchObject({ screen: "1", answers: {}, changes: 0 }); expect(Object.keys(r.answers)).toEqual([]); });
  it("8", async () => {
    let n = 0;
    const r = await visit([zip], true, async p => {
      await p.addScriptTag({ content: js }); await p.waitForSelector('[data-lg-ready="1"]'); await type("10001")(p);
      await p.locator("[data-lg-continue]").first().click(); await p.waitForSelector('[data-lg-index="1"]:not([hidden])'); await p.waitForTimeout(800);
      await p.locator("[data-lg-back]").click(); await p.waitForSelector('[data-lg-index="0"]:not([hidden])'); await p.waitForTimeout(300);
      await p.reload(); n = 1; console.log(engine, 8, "field after reload", JSON.stringify(await p.locator("[data-lg-input]").first().inputValue()));
    }, true);
    console.log(engine, 8, JSON.stringify(r)); expect(n).toBe(1); expect(r).toMatchObject({ screen: "1", answers: { f0: "10001" }, faults: [] });
  });
});
