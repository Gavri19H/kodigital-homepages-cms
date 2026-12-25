// Throwaway: what the browser has in the fields before the script runs, in real Chromium.
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

let browser: Browser;
beforeAll(async () => { ensureDynamicRegistered(); browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });
type Part = Record<string, any>;
const q = (type: string, field: string, props: Part = {}, more: Part = {}): Part =>
  ({ type, question_id: "q_" + field, internal_field: field, props: { label: field, ...props }, ...more });
const other = q("ButtonAnswerGroup", "pick", { other: { enabled: true, label: "Other", choices: [{ value: "maybe", label: "Maybe", analytics_id: "m" }] } },
  { answer_type: "enum", choices: [{ label: "Yes", value: "yes", analytics_id: "y" }], valid_values: ["yes", "maybe"] });
const zip = q("ZIPInputQuestion", "zip", { maps: { enabled: true, jobs: { validate: true }, fills: { city: "city" } } }, { answer_type: "string" });
const slider = q("NumberRangeQuestion", "budget", { min: 0, max: 100000, step: 5000, slider_type: "from_to" });

async function visit(dyn: boolean, screens: Part[][], before: string, mode = "button", storage?: Record<string, string>) {
  const resolved = makeResolved(screens.map((_, i) => ({ public_id: "lgs_screen_" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  screens.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components: [...components, { type: "ContinueButton", question_id: "next_" + i, props: { label: "Continue" } }] }),
    continue_mode: mode }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  if (dyn) Object.assign(config, { dyn: { ...(config as Part).dyn, prior_answers: true } });
  const packs = packsFor(config);
  const js = dyn ? [LG_DYN_ENGINE_JS, ...[...packs.first, ...packs.later].map(n => (LG_DYN_PACKS as Part)[n].js)] : [LEADGEN_RUNTIME_JS];
  const html = `<!doctype html><html lang="en"><body><main id="lg-funnel-root">${renderVariantSectionsHtml(resolved.sections, design, null)}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script>
    <script>window.__LG_ATTEMPT_P__={vid:${JSON.stringify(config.funnel_variant_id)},p:Promise.resolve({funnel_attempt_id:"att_visit"})};</script>
    ${js.map((_, i) => `<script src="/js/${i}" defer></script>`).join("")}</body></html>`;
  const page = await (await browser.newContext()).newPage();
  let release!: () => void;
  let held = new Promise<void>(r => { release = r; });
  const events: Part[] = [], posts: string[] = [], zips: string[] = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/js/")) { await held; return route.fulfill({ contentType: "text/javascript", body: js[+url.pathname.slice(4)]! }); }
    if (url.pathname.endsWith("zip-town")) { zips.push(url.search); return route.fulfill({ json: { city: "New York", state: "NY" } }); }
    if (route.request().method() === "POST") {
      posts.push(url.pathname);
      const text = route.request().postData() ?? "";
      try { const body = JSON.parse(text); for (const e of body.events ?? [body]) events.push(e); } catch { /* not ours */ }
      return route.fulfill({ json: { unfilled: true } });
    }
    return url.pathname === "/lg/t" ? route.fulfill({ contentType: "text/html", body: html }) : route.fulfill({ status: 404, body: "" });
  });
  const run = async (js: string) => {
    await page.waitForSelector("#lg-config", { state: "attached" });
    await page.evaluate(js);
    release();
    await page.waitForSelector("[data-lg-ready]");
    await page.waitForTimeout(1500);
  };
  const nav = page.goto("https://example.test/lg/t", { waitUntil: "commit" });
  await nav;
  await run(before);
  return {
    page, zips, posts,
    changes: () => events.filter(e => JSON.stringify(e).includes('"answer_change"')).map(e => [e.internal_field, e.answer_value_normalized]),
    answers: () => page.evaluate("window.__LG_ENGINE__.getAnswers()") as Promise<Part>,
    at: () => page.evaluate("window.__LG_ENGINE__.getState().section_index"),
    async again(js: string) {
      held = new Promise<void>(r => { release = r; });
      await page.reload({ waitUntil: "commit" });
      await page.waitForTimeout(500); // the old page's last beacons
      events.length = 0; zips.length = 0;
      await run(js);
    },
  };
}
const set = (css: string, value: string) => `document.querySelectorAll(${JSON.stringify(css)})[0].value=${JSON.stringify(value)};`;

describe.each([["older", false], ["newer", true]] as const)("%s engine", (_name, dyn) => {
  it("a restored Other list is no pick and nothing goes on", async () => {
    const v = await visit(dyn, [[other], [q("FreeTextQuestion", "b")]], set("[data-lg-other-panel]", "maybe"), "auto");
    expect([await v.at(), await v.answers(), v.changes()]).toEqual([0, {}, []]);
  });
  it("a restored field of a later screen is no answer", async () => {
    const v = await visit(dyn, [[q("FreeTextQuestion", "a")], [q("FreeTextQuestion", "b")]], set('[data-question-id="q_b"]', "old"));
    expect([await v.answers(), v.changes()]).toEqual([{}, []]);
  });
  it("From/To: the typed 42000 stays beside a rail on 40000", async () => {
    const v = await visit(dyn, [[slider]], set(".lg-range-input-dual", "40000") + set(".lg-range-from", "42000"));
    expect(await v.page.locator(".lg-range-from").inputValue()).toBe("42000");
    expect(Object.values(await v.answers()).map(String)).toContain("42000");
    expect(v.changes().map(c => String(c[1]))).toEqual(["42000"]);
  });
  it("the same answer after a reload is not sent again", async () => {
    const typed = set('[data-component-type="ZIPInputQuestion"]', "10001");
    const v = await visit(dyn, [[zip], [q("FreeTextQuestion", "city")]], typed);
    expect(v.changes().filter(c => c[0] === "zip")).toEqual([["zip", "10001"]]);
    if (dyn) { expect(v.zips).toHaveLength(1); expect((await v.answers()).city).toBe("New York"); }
    await v.page.evaluate(`(()=>{const b=document.querySelector('[data-question-id="q_city"]');b.value="Albany";b.dispatchEvent(new Event("change",{bubbles:true}))})()`);
    await v.page.waitForTimeout(800);
    await v.again(typed);
    expect(v.changes()).toEqual([]);
    expect(v.zips).toEqual([]);
    expect(await v.answers()).toMatchObject({ zip: "10001", city: "Albany" });
  });
  it("ZIP and town typed together: the typed town stays", async () => {
    const v = await visit(dyn, [[zip, q("FreeTextQuestion", "city")]], set('[data-component-type="ZIPInputQuestion"]', "10001") + set('[data-question-id="q_city"]', "Albany"));
    expect(await v.answers()).toMatchObject({ zip: "10001", city: "Albany" });
  });
});

describe("newer engine, packs", () => {
  const shown = (v: Awaited<ReturnType<typeof visit>>) => v.page.evaluate(`[...document.querySelectorAll("input:not([aria-hidden=true]),textarea")].filter(e=>e.offsetParent).map(e=>e.value)`);
  it.each([
    ["amount with a default", q("CurrencyInputQuestion", "amt", { dyn: { input_look: { format: "thousands" } } }, { default_answer: { value: "5000" } }), set("[data-lg-input]", "42000"), ["42,000"], { amt: "42000" }],
    ["full name", { type: "NameFieldsGroup", question_id: "q_n", props: { dyn: { input_look: { name_full: true } } } }, set('[data-name-field=first]', "Ann") + set('[data-name-field=last]', "Lee"), ["Ann Lee"], { first: "Ann", last: "Lee" }],
    ["date in three boxes", q("DateQuestion", "d", { dyn: { date_look: { look: "day_month_year_boxes" } } }), set("[data-lg-input]", "2026-03-04"), ["04", "03", "2026"], { d: "2026-03-04" }],
    ["several lines", q("FreeTextQuestion", "t", { dyn: { input_look: { box_size: "several_lines" } } }), set("[data-lg-input]", "hello"), ["hello"], { t: "hello" }],
  ] as [string, Part, string, string[], Part][])("%s: shown = stored, one event each", async (_n, part, before, boxes, answers) => {
    const v = await visit(true, [[part]], before);
    expect(await v.answers()).toMatchObject(answers);
    expect(await shown(v)).toEqual(boxes);
    expect(v.changes().map(c => c[1]).sort()).toEqual(Object.values(answers).sort());
  });
});
