// R7-034: "No specific date" can be read by a rule, as a field of its own beside the date. The tick stores nothing in the date answer.
// Here without a browser: the engine and packs of this checkout on a small page, and the lists and saves of the admin routes.
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime, buildRuntimeBundle } from "../scripts/build-leadgen-runtime";
import admin from "../src/admin/router";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { parseSnapshot } from "../src/public/leadgen/runtime/state";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { ctxCapture, makeKvStub, makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const FIELD = "dyn:l1:no_date_target";
const date = (field = "target", more: Obj = {}, look: Obj | null = { add_no_specific: true }): Obj => ({ type: "DateQuestion", question_id: "q_" + field, internal_field: field,
  props: { label: "Target date", ...(look && { dyn: { date_look: look } }) }, ...more });
const words = (id: string, value?: string, op = "eq", when = FIELD): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: id },
  ...(value && { conditional: { when, op, value } }) });
const next = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const back: Obj = { type: "BackButton", question_id: "back", props: { label: "Back" } };

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime();
});

async function visit(screens: Obj[][], { hideFirst = false } = {}) {
  const resolved = makeResolved(screens.map((_s, i) => ({ public_id: "s" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  screens.forEach((components, i) => Object.assign(resolved.sections[i]!.section, { content_json: JSON.stringify({ components }), continue_mode: "button" }));
  const design = getFunnelDesign(), config = buildPublicConfig(resolved, design);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + renderVariantSectionsHtml(resolved.sections, design, null) +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  const wire = (el: MiniNode) => Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
    contains: (child: MiniNode) => child === el || el.all().includes(child),
    dispatchEvent(event: Event) { el.fire(event.type); return true; },
    after(sibling: MiniNode) { const parent = el.parentNode!; parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling); sibling.parentNode = parent; },
    replaceChild(fresh: MiniNode, old: MiniNode) { const at = el.childNodes.indexOf(old); el.removeChild(old); el.childNodes.splice(at, 0, fresh); fresh.parentNode = el; return old; },
  });
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const window = Object.assign(new EventTarget(), { location: new URL("https://preview.invalid/"), __LG_ENGINE__: undefined as undefined | { getAnswers(): Obj; getState(): { section_index: number } }, __LG_DYN__: undefined as any });
  const sandbox = createContext({ document, window, location: new URL("https://preview.invalid/"), crypto, URLSearchParams, Event, CustomEvent,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console });
  runInContext(assets.engine.js, sandbox);
  const packs = packsFor(config);
  for (const name of [...packs.first, ...packs.later]) if (/^l1(-|$)/.test(name)) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  if (hideFirst) document.querySelector('[data-lg-section-id="s0"]')!.hidden = true; // as the engine does for a restored or linked screen, before anything else can run
  await tick();
  // The packs read and write the notes through the engine; a small pack of the test's own reads them here.
  let engine: any;
  window.__LG_DYN__.register("test", { boot(api: unknown) { engine = api; } });
  const sandboxNotes = () => JSON.parse(JSON.stringify(engine.notes())) as Obj;
  const section = (i: number) => document.querySelector(`[data-lg-section-id="s${i}"]`)!;
  return {
    notes: () => sandboxNotes(), register: (name: string, hooks: Obj) => window.__LG_DYN__.register(name, hooks),
    rule: (id = FIELD) => window.__LG_DYN__.c("ruleValue", id) as unknown,
    answers: () => window.__LG_ENGINE__!.getAnswers(), at: () => window.__LG_ENGINE__!.getState().section_index,
    next(i: number) { section(i).querySelector("[data-lg-continue]")!.click(); }, back(i: number) { section(i).querySelector("[data-lg-back]")!.click(); },
    tick(on: boolean, field = "target") {
      const box = document.querySelector(`[data-question-id="q_${field}"] input[type="checkbox"], [data-lg-question="q_${field}"] input[type="checkbox"]`)
        ?? document.querySelectorAll('input[type="checkbox"]')[field === "target" ? 0 : 1]!;
      box.checked = on; box.fire("change");
    },
    type(value: string, field = "target") {
      const input = document.querySelector(`input[data-lg-field="${field}"]`)!;
      input.value = value; input.fire("input"); input.fire("change");
    },
    choose(value: string) { document.querySelector(`[data-lg-choice="${value}"]`)!.click(); },
  };
}

describe("on the page", () => {
  const two = [[date(), next("n0")], [words("yes", "yes"), next("n1"), back], [words("end")]];

  it("tick = Yes with an empty date; a date after it = No; the tick again = Yes; taken away = neither, as before it", async () => {
    const page = await visit([[date(), next("n0")], [words("end")]]);
    expect(page.rule(), "open and untouched: neither").toBeUndefined();
    page.tick(true);
    expect([page.rule(), page.answers()]).toEqual(["yes", { target: "" }]);
    page.type("2027-07-01");
    expect([page.rule(), page.answers()]).toEqual(["no", { target: "2027-07-01" }]);
    page.tick(true);
    expect([page.rule(), page.answers()]).toEqual(["yes", { target: "" }]);
    page.tick(false);
    expect([page.rule(), page.answers()]).toEqual([undefined, { target: "" }]);
    page.next(0);
    expect([page.at(), page.rule()], "left").toEqual([1, "no"]);
  });

  it("a screen for Yes only, forward and Back", async () => {
    const page = await visit(two.map((screen, i) => i === 1 ? screen.map(part => ({ ...part, conditional: { when: FIELD, op: "eq", value: "yes" } })) : screen));
    page.tick(true);
    page.next(0);
    expect(page.at()).toBe(1);
    page.back(1);
    expect([page.at(), page.rule()]).toEqual([0, "yes"]);
    page.type("2027-07-01");
    page.next(0);
    expect(page.at(), "a date: the screen is skipped").toBe(2);
  });

  it("not asked yet, or skipped: neither Yes nor No, whatever the rule asks", async () => {
    const ask = { type: "TwoButtonYesNo", question_id: "q_goal", internal_field: "goal", props: { label: "Goal?" } };
    const only = { conditional: { when: "goal", op: "eq", value: true } };
    const page = await visit([[words("a"), ask, next("n0")], [date("target", only), { ...next("n1"), ...only }], [words("end"), back]]);
    expect(page.rule(), "not asked yet").toBeUndefined();
    page.choose("false");
    if (page.at() === 0) page.next(0);
    expect([page.at(), page.rule()], "skipped").toEqual([2, undefined]);
    page.back(2);
    page.choose("true");
    if (page.at() === 0) page.next(0);
    expect([page.at(), page.rule()], "open and untouched").toEqual([1, undefined]);
    page.tick(true);
    expect(page.rule()).toBe("yes");
  });

  it("the server draws the first screen before a link shows a later one: its date was never asked", async () => {
    const page = await visit([[date(), next("n0")], [words("end")]], { hideFirst: true });
    expect(page.rule()).toBeUndefined();
  });

  it("the tick is a note of the visit's own record, beside the answers, and an unknown tick is not a tick", async () => {
    const page = await visit([[date(), next("n0")], [words("end")]]);
    page.tick(true);
    expect(page.notes()).toEqual({ no_date: { target: true } });
    expect(page.answers()).toEqual({ target: "" });
    const saved = { v: 1, tuple: { funnel_variant_id: "a", section_order_hash: "b", content_version: 1 }, section_index: 0, back_stack: [], answers: {}, saved_at: 5 };
    expect(parseSnapshot(JSON.stringify({ ...saved, notes: page.notes() }))).toEqual({ ...saved, notes: { no_date: { target: true } } });
    expect(parseSnapshot(JSON.stringify(saved)), "a record from before").toEqual(saved);
  });

  it("left without the tick and without a date (it may stay empty): No, on the next screen already", async () => {
    const page = await visit([[date(), next("n0")], [words("no"), next("n1")].map(part => ({ ...part, conditional: { when: FIELD, op: "eq", value: "no" } })), [words("end")]]);
    page.next(0);
    expect([page.at(), page.rule(), page.answers()]).toEqual([1, "no", {}]);
  });

  it("a date given, then taken away: neither; then left: No; back on the screen it stays No until the tick", async () => {
    const page = await visit([[date(), next("n0")], [words("mid"), next("n1"), back], [words("end")]]);
    page.type("2027-07-01");
    expect(page.rule(), "a date").toBe("no");
    page.type("");
    expect(page.rule(), "taken away").toBeUndefined();
    page.next(0);
    expect([page.at(), page.rule(), page.answers().target || ""]).toEqual([1, "no", ""]);
    page.back(1);
    expect([page.at(), page.rule()], "back: it was answered").toEqual([0, "no"]);
    page.tick(true);
    expect(page.rule()).toBe("yes");
  });

  it("Continue pressed and held back: the date is as open as before; let through: No", async () => {
    const page = await visit([[date(), next("n0")], [words("end")]]);
    let held = true;
    page.register("holds", { beforeNext() { if (held) return false; } });
    page.next(0);
    await tick();
    expect([page.at(), page.rule(), page.notes()]).toEqual([0, undefined, { no_date: {} }]);
    held = false;
    page.next(0);
    await tick();
    expect([page.at(), page.rule()]).toEqual([1, "no"]);
  });

  it("two date questions on one screen each have their own", async () => {
    const page = await visit([[date(), date("second"), next("n0")], [words("end")]]);
    page.tick(true, "second");
    expect([page.rule(), page.rule("dyn:l1:no_date_second")]).toEqual([undefined, "yes"]);
    page.type("2027-08-01");
    expect(page.rule()).toBe("no");
    page.tick(true);
    page.type("2027-07-01", "second");
    expect([page.rule(), page.rule("dyn:l1:no_date_second")]).toEqual(["yes", "no"]);
  });

  it("a date without the tick answers nothing, and the live funnels' classic script is the one in the code", async () => {
    const page = await visit([[date("target", {}, { look: "year_only" }), next("n0")], [words("end")]]);
    expect(page.rule()).toBeUndefined();
    expect((await buildRuntimeBundle()).js === LEADGEN_RUNTIME_JS).toBe(true);
  });
});

describe("in the editor", () => {
  let db: SqliteDb;
  const send = async (method: string, path: string, body?: unknown) => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
      { ...env(db), CACHE: makeKvStub().kv }, ctx);
    await Promise.all(promises);
    return { status: res.status, json: await res.json() as Obj };
  };
  const section = async (name: string, components: Obj[]) => (await send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "finance", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components } })).json;
  async function funnel(parts: Obj[]) {
    db = createDb(); addSite(db, "main", "Main", "finance");
    const screens = [await section("Intro", [words("a"), next("n")]), await section("When", [...parts, next("n")]), await section("Later", [words("b"), next("n")])];
    const quote = (await send("POST", "/quotes", { quote_name: "Q", funnel_name: "F", activity: "quote_funnel", verticals: ["finance"], status: "active" })).json;
    expect((await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: screens.map(s => ({ section_id: s.id })) })).status).toBe(200);
    const flow = `/dyn/l12/flow?quote_id=${quote.public_id}`;
    return { screens, quote, flow, fields: async () => ((await send("GET", flow)).json.rule_fields as Obj[]).filter(f => f.internal_field.startsWith("dyn:l1:no_date_")) };
  }

  it("Flow offers it with the question's name, on the screens after the date only, and takes the rule", async () => {
    const { screens, quote, flow, fields } = await funnel([date(), date("second", { props: { label: "Second date", dyn: { date_look: { add_no_specific: true, no_date_label: "I don't know yet" } } } }), date("plain", {}, null)]);
    const listed = await fields();
    expect(listed.map(f => [f.internal_field, f.label])).toEqual([[FIELD, "Target date: No specific date"], ["dyn:l1:no_date_second", "Second date: I don't know yet"]]);
    expect(listed[0]).toMatchObject({ screens: [screens[1]!.public_id], known_on: [screens[2]!.public_id], stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }] });
    const put = async (at: number) => send("PUT", flow, { v: 1, screens: [{ section: screens[at]!.public_id, show_when: { match: "all", conditions: [{ when: FIELD, op: "eq", value: "yes" }] } }] });
    const own = await put(1), early = await put(0), later = await put(2);
    expect(JSON.stringify(own.json)).toContain("Choose an answer from another screen");
    expect(JSON.stringify(early.json)).toContain("Choose an answer from an earlier screen");
    const eligibility = (await send("GET", `/variants/${quote.funnels[0].variants[0].public_id}/rule-fields`)).json.fields as Obj[];
    expect(eligibility.map(f => f.internal_field).filter(f => /target|second/.test(f)), "a rule the server judges never sees the tick").toEqual(["target", "second"]);
    expect([own.status, early.status, later.status], JSON.stringify(later.json)).toEqual([400, 400, 200]);
  });

  it("the tick switched off, or the question deleted: the field is gone from the list, and the rule can't be saved again as it is", async () => {
    const { screens, flow, fields } = await funnel([date()]);
    const rule = { v: 1, screens: [{ section: screens[2]!.public_id, show_when: { match: "all", conditions: [{ when: FIELD, op: "eq", value: "yes" }] } }] };
    expect((await send("PUT", flow, rule)).status).toBe(200);
    for (const parts of [[date("target", {}, null)], [words("gone")]]) {
      expect((await send("PATCH", "/sections/" + screens[1]!.public_id, { content_json: { components: [...parts, next("n")] } })).status).toBe(200);
      expect(await fields()).toEqual([]);
      const found = (await send("GET", `/dyn/check/section/${screens[2]!.public_id}?scope=quotes`)).json;
      expect(found.findings.length).toBeGreaterThan(0);
      expect(JSON.stringify(found.findings.map((f: Obj) => f.message)), "the publish check has no code in its words").not.toContain("dyn:l1:no_date_");
      expect((await send("GET", flow)).json.settings.screens[0].show_when.conditions[0].when, "the rule itself stays").toBe(FIELD);
      expect(JSON.stringify((await send("PUT", flow, { ...rule, codes: true })).json), "a save says which condition").toContain("Choose a field from the list for condition 1.");
    }
  });
});
