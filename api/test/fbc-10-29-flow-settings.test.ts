import { setImmediate as tick } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { progressWriteBody, studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets/flow-settings";
import { mintPublicId } from "../src/leadgen/ids";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { flowArea, type L12Screen, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const routes = { flow: api + "/dyn/l12/flow?quote_id=1", progress: api + "/dyn/l6/progress?quote=1" };
const funnel = mintPublicId("funnel");
const intro = mintPublicId("section"), details = mintPublicId("section"), summary = mintPublicId("section");
const savedScreen = { section: details, logo: "hide", back: intro, report_name: "Details", address: "details",
  background: "role", background_role: "accent", keep_on_top: "timer_bar", quiz_end: true } as const;
const flow = { v: 1, remember: { days: 5 }, screens: [savedScreen], links: [{ id: "overview", section: summary, who: "anyone" }] };
const progress = {
  sections: { segments: [{ label: "Getting started", screens: [intro, details] }, { label: "Results", screens: [summary] }],
    hide_on: [intro], hide_unmapped: true, count_current: false },
  counter: { hide_on: [details, summary], place: "header", format: "step_words", side: "left" },
  fill: { fills: "steps_passed" },
};
const entry = CATALOGUE.find(item => item.id === "screen-settings")!;
const labels = {
  back_button: "Back button",
  logo_align: "Logo alignment", counter_number: "Counter number",
  header: "Header", logo: "Logo", background: "Background", back: "Back",
  keep_on_top: 'Keep on top while scrolling (this screen overrides the funnel’s "Stays on top")',
  report_name: "Name in reports", address: "Address name", quiz_end: "The quiz ends after this screen",
  show_when: "Show this screen only when", counter_hidden: "Counter", progress_hidden: "Progress",
  in_steps: "Count this screen in the progress (same as this screen being in a progress step)",
};
type Field = keyof typeof labels;
type Area = keyof typeof routes;
const owns = { flow: ["screens"], progress: ["sections.segments", "counter.hide_on", "counter.bar_hide_on", "sections.hide_on"] };
const controlId = (label: string) => entry.controls.find(control => control.label === label)!.id;
const fields = Object.keys(labels) as Field[];
// The consuming lanes supply these per-use bindings. Everything from rendering
// and widget events through saveOwners, the router and D1 runs as shipped.
const bindings: Record<string, WidgetBinding> = Object.fromEntries(fields.map(field => {
  const progressField = ["counter_hidden", "progress_hidden", "in_steps"].includes(field);
  const id = controlId(labels[field]);
  return [id, {
    kind: "widget", widget: progressField ? "progress-steps" : "flow-screen", config: { field },
    owner: progressField ? "quote-area:progress" : "quote-area:flow", owns: progressField ? owns.progress : owns.flow,
    covers: field === "back" ? [id, controlId("Chosen screen")] : [id],
  } satisfies WidgetBinding];
}));
type Exchange = { url: string; method: string; ifMatch: string | null; etag: string | null; status: number; body: unknown };
type Client = {
  studio: { state(): { public_id: string | null }; openMediaPicker(target: { input: MiniNode; onpick(): void }): void };
  populate(entryId: string, section: { public_id: string | null }, context: { owner: "section" }): void;
  collectOwners(): unknown[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
};

function change(node: MiniNode, value: string | boolean) {
  if (typeof value === "boolean") node.checked = value;
  else node.value = value;
  node.fire("change");
}

function tabStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
}

describe("per-screen settings through the Studio and the real quote areas", () => {
  let db: SqliteDb, environment: ReturnType<typeof env>;
  async function put(area: Area, settings: unknown) {
    const response = await admin.request(routes[area], {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
    }, environment);
    expect(response.status, await response.text()).toBe(200);
  }
  function stored(area: Area) {
    return (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = ?").get(area) as { json: string }).json;
  }
  const writesInDb = () => db.prepare("SELECT total_changes() AS n").get();

  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });
  beforeEach(async () => {
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "10", entries: [entry.id], bindings, pending: [] }]);
    db = createDb();
    environment = env(db);
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Screen settings', 'quote_funnel', '[]')")
      .run(mintPublicId("quote"));
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Walk', 'active')")
      .run(funnel);
    await markNewerEngine(db); // CR-S2-8: the Flow and progress areas (quote settings) are newer-engine features
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(mintPublicId("funnel_variant"));
    const sections = [[intro, "Intro"], [details, "Details"], [summary, "Summary"]] as const;
    for (const [index, [publicId, name]] of sections.entries()) {
      const field = ["goal", "pace", "later"][index]!;
      const question = { type: "ButtonAnswerGroup", question_id: "q_" + field, question_key: field, internal_field: field,
        answer_type: "enum", props: { label: name + " question" },
        choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] };
      db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
        VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(index + 1, publicId, name, name, JSON.stringify({ components: [question] }));
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)").run(index + 1, index);
    }
    await put("flow", flow);
    await put("progress", progress);
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  /** `during`: runs as this window's PUT leaves. `lose`: stored, but no answer. */
  type Window2 = { during: (() => Promise<unknown>) | null; lose: boolean };
  async function open(sectionId: string | null = details, quoteId: number | null = 1, search = "", sessionStorage = tabStorage(),
    two: Window2 = { during: null, lose: false }) {
    const document = miniDocument(renderInspectorV2({ quoteId, sectionPublicId: sectionId, live: false }, { entries: [entry.id] }));
    const location = { search };
    const window = { location, sessionStorage } as { location: typeof location; sessionStorage: typeof sessionStorage; __LG_INSPECTOR__: Client };
    const calls: Exchange[] = [];
    let inFlight = 0;
    async function fetch(url: string, init: RequestInit = {}) {
      inFlight++;
      try {
        if (init.method === "PUT" && two.during) { const act = two.during; two.during = null; await act(); }
        const response = await admin.request(url, init, environment);
        if (init.method === "PUT" && two.lose) { two.lose = false; throw new TypeError("Failed to fetch"); }
        calls.push({ url, method: init.method ?? "GET", ifMatch: new Headers(init.headers).get("If-Match"),
          etag: response.headers.get("ETag"), status: response.status, body: await response.clone().json() });
        return response;
      } finally {
        inFlight--;
      }
    }
    async function settled() {
      do { await tick(); } while (inFlight);
    }
    const picker = vi.fn((target: { input: MiniNode; onpick(): void }) => {
      target.input.value = "2026/12/walk.webp";
      target.onpick();
    });
    const context = createContext({ document, window, location, sessionStorage, URLSearchParams, fetch });
    new Script(inspectorClientScript()).runInContext(context);
    const client = window.__LG_INSPECTOR__;
    // ui-section-studio.ts provides this public id and the page's picker.
    const section = { public_id: sectionId };
    client.studio = { state: () => section, openMediaPicker: picker };
    new Script(studioRecordsScript()).runInContext(context);
    client.populate(entry.id, section, { owner: "section" });
    await settled();
    const field = (key: Field) => document.querySelector(`[data-insp-control="${controlId(labels[key])}"]`)!;
    const option = (key: Field, label: string) => field(key).querySelectorAll("[data-insp-option]")
      .find(button => button.getAttribute("data-insp-option") === label)!;
    const input = (key: Field) => field(key).querySelector("[data-insp-input]")!;
    async function save(area: Area) {
      expect(await client.saveOwners()).toEqual({ saved: ["quote-area:" + area], failed: [] });
      await settled();
      expect(calls.filter(call => call.method === "PUT").at(-1)).toMatchObject({ url: routes[area], status: 200 });
    }
    return { client, document, calls, picker, field, option, input, save, two };
  }

  it("registers both widgets with their declared containers", () => {
    for (const [id, area] of [["flow-screen", "flow"], ["progress-steps", "progress"]] as const) {
      expect(inspectorWidgets().find(widget => widget.id === id)).toMatchObject({ id, lane: "10", owns: owns[area] });
    }
  });

  it("X4 A19 saves an arrow for just this screen and can restore Theme", async () => {
    const ui = await open();
    expect(ui.client.collectOwners()).toEqual([]);
    ui.option("back_button", "Arrow only").click();
    await ui.save("flow");
    expect(JSON.parse(stored("flow")).screens).toEqual([{ ...savedScreen, back_button: "arrow_only" }]);
    const again = await open();
    expect(again.option("back_button", "Arrow only").getAttribute("aria-pressed")).toBe("true");
    expect(again.client.collectOwners()).toEqual([]);
    again.option("back_button", "Theme").click();
    await again.save("flow");
    expect(JSON.parse(stored("flow"))).toEqual(flow);
  });

  it("K5 saves a screen's logo alignment and number, reloads, and restores the exact inherited row", async () => {
    const ui = await open();
    ui.option("logo_align", "Centre").click();
    change(ui.input("counter_number"), "21");
    await ui.save("flow");
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [{ ...savedScreen, logo_align: "center", counter_number: 21 }] });
    const reloaded = await open();
    expect(reloaded.option("logo_align", "Centre").getAttribute("aria-pressed")).toBe("true");
    expect(reloaded.input("counter_number").value).toBe("21");
    expect(reloaded.client.collectOwners()).toEqual([]);
    reloaded.option("logo_align", "Theme").click();
    change(reloaded.input("counter_number"), "");
    await reloaded.save("flow");
    expect(JSON.parse(stored("flow"))).toEqual(flow);
  });

  it("loads Back and rule choices from the selected funnel when the Studio has no quote id", async () => {
    const ui = await open(details, null, "?funnel=" + funnel);
    expect(ui.calls.some(call => call.url === api + "/funnels/" + funnel && call.status === 200)).toBe(true);
    expect(ui.calls.some(call => call.url === routes.flow && call.status === 200)).toBe(true);
    expect(ui.calls.map(call => call.url).some(url => url.includes("quote_id=null"))).toBe(false);
    const chosen = ui.document.querySelector('[name="back"]')!;
    expect(chosen.value).toBe(intro);
    expect(chosen.querySelectorAll("option").map(option => option.value)).toContain(summary);
    const editor = ui.field("show_when");
    editor.querySelector("[data-l12-show-add]")!.click();
    const question = editor.querySelector('[name="rule_field"]')!;
    expect(question.querySelectorAll("option").map(option => option.value)).toContain("goal");
    change(question, "goal");
    change(editor.querySelector('[name="rule_value"]')!, "0");
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify({ ...flow, screens: [{ ...savedScreen,
      show_when: { match: "all", conditions: [{ when: "goal", op: "eq", value: "yes" }] } }] }));
  });

  it("shows each stored choice and sends zero requests on an untouched save", async () => {
    const before = { flow: stored("flow"), progress: stored("progress"), writes: writesInDb() };
    const ui = await open();
    for (const [key, label] of [
      ["header", "Theme"], ["logo", "Hide on this screen"], ["background", "A theme colour"], ["keep_on_top", "Timer bar"],
      ["back", "Back to a chosen screen"], ["counter_hidden", "Hide on this screen"], ["progress_hidden", "Theme"],
    ] as const) expect(ui.option(key, label).getAttribute("aria-pressed"), key).toBe("true");
    expect(ui.input("in_steps").checked).toBe(true);
    expect(ui.input("quiz_end").checked).toBe(true);
    expect(ui.input("address").value).toBe("details");
    expect(ui.input("report_name").value).toBe("Details");
    expect(ui.document.querySelector('[name="back"]')!.value).toBe(intro);
    const role = ui.field("background").querySelector('[name="background_role"]')!;
    expect(role.value).toBe("accent");
    expect(role.querySelectorAll("option").map(item => item.value).filter(Boolean).sort()).toEqual([...FUNNEL_TOKEN_ROLES].sort());
    expect(ui.field("show_when").querySelectorAll("[data-l12-rule]")).toHaveLength(0);
    expect(ui.calls.some(call => call.url === routes.flow && call.method === "GET")).toBe(true);
    expect(ui.calls.some(call => call.url === routes.progress && call.method === "GET")).toBe(true);
    const opened = ui.calls.length;
    expect(ui.client.collectOwners()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.calls).toHaveLength(opened);
    expect({ flow: stored("flow"), progress: stored("progress"), writes: writesInDb() }).toEqual(before);
  });

  it("writes only Header on this screen and removes the optional field when Theme is picked", async () => {
    const ui = await open();
    const before = stored("progress");
    ui.option("header", "Hide on this screen").click();
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify({ ...flow, screens: [{ ...savedScreen, header: "hide" }] }));
    expect(ui.calls.filter(call => call.method === "PUT")).toHaveLength(1);
    ui.option("header", "Theme").click();
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify(flow));
    expect(stored("progress")).toBe(before);
  });

  it("preserves edits another operator saved to the same screen and other screens before the Header PUT", async () => {
    const ui = await open();
    const newerScreen = { ...savedScreen, report_name: "New report name" };
    const another = { section: summary, address: "summary" };
    const newer = { ...flow, codes: true, screens: [another, newerScreen] };
    await put("flow", newer);
    ui.option("header", "Hide on this screen").click();
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify({ ...newer, screens: [another, { ...newerScreen, header: "hide" }] }));
    ui.option("logo", "Theme").click();
    await ui.save("flow");
    const next: L12Screen = { ...newerScreen, header: "hide" };
    delete next.logo;
    expect(stored("flow")).toBe(JSON.stringify({ ...newer, screens: [another, next] }));
  });

  it.each([
    ["absent", { v: 1, codes: true }],
    ["empty", { v: 1, codes: true, screens: [] }],
  ] as const)("skips the PUT when another editor already cleared the override and left screens %s", async (_, fresh) => {
    const ui = await open();
    ui.option("logo", "Theme").click();
    await put("flow", fresh);
    const before = writesInDb();
    const opened = ui.calls.length;
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
    expect(ui.calls.slice(opened).map(({ url, method }) => [url, method])).toEqual([[routes.flow, "GET"]]);
    expect(stored("flow")).toBe(JSON.stringify(fresh));
    expect(writesInDb()).toEqual(before);
  });

  it("round-trips Back, its chosen screen, report name, address, quiz end and sticky override", async () => {
    const ui = await open();
    ui.document.querySelector('[data-insp-tab-btn="Flow"]')!.click();
    const chosenScreen = ui.document.querySelector(`[data-insp-control="${controlId("Chosen screen")}"]`)!;
    ui.option("back", "No back from this screen").click();
    change(ui.input("report_name"), "Plan summary");
    change(ui.input("address"), "plan-summary");
    change(ui.input("quiz_end"), false);
    ui.option("keep_on_top", "Funnel setting").click();
    await ui.save("flow");
    const row: L12Screen = { ...savedScreen, stay: true, report_name: "Plan summary", address: "plan-summary" };
    delete row.back;
    delete row.quiz_end;
    delete row.keep_on_top;
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
    ui.option("back", "Back to a chosen screen").click();
    expect(chosenScreen.hidden).toBe(false);
    expect(chosenScreen.querySelector("select")!.disabled).toBe(false);
    change(chosenScreen.querySelector("select")!, summary);
    change(ui.input("quiz_end"), true);
    ui.option("keep_on_top", "Nothing").click();
    await ui.save("flow");
    delete row.stay;
    Object.assign(row, { back: summary, quiz_end: true, keep_on_top: "none" });
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
    ui.option("back", "Back allowed: previous screen shown").click();
    await ui.save("flow");
    delete row.back;
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
    const inactive = chosenScreen.querySelector("select")!;
    expect(chosenScreen.hidden).toBe(false);
    expect(inactive.disabled).toBe(true);
    expect(inactive.value).toBe("");
    expect(inactive.querySelectorAll("option").find(option => option.value === "")!.textContent).toBe("—");
  });

  it("changes the background between a picked media key, a theme role and Theme", async () => {
    const ui = await open();
    ui.option("background", "An image").click();
    ui.field("background").querySelector("[data-flow-pick]")!.click();
    expect(ui.picker).toHaveBeenCalledTimes(1);
    await ui.save("flow");
    const row: L12Screen = { ...savedScreen, background: "image", background_media: "2026/12/walk.webp" };
    delete row.background_role;
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
    ui.option("background", "A theme colour").click();
    change(ui.field("background").querySelector('[name="background_role"]')!, "surface_wash");
    await ui.save("flow");
    row.background = "role";
    row.background_role = "surface_wash";
    delete row.background_media;
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
    ui.option("background", "Theme").click();
    await ui.save("flow");
    delete row.background;
    delete row.background_role;
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [row] });
  });

  it("removes a screen row when its last override is cleared and can add it again", async () => {
    const otherSettings = { v: 1, remember: flow.remember, links: flow.links };
    await put("flow", { ...otherSettings, screens: [{ section: details, logo: "hide" }] });
    const ui = await open();
    ui.option("logo", "Theme").click();
    await ui.save("flow");
    const saved = JSON.parse(stored("flow")) as L12Settings;
    expect(saved.screens ?? []).toEqual([]);
    delete saved.screens;
    expect(saved).toEqual(otherSettings);
    ui.option("logo", "Hide on this screen").click();
    await ui.save("flow");
    expect(JSON.parse(stored("flow"))).toEqual({ ...otherSettings, screens: [{ section: details, logo: "hide" }] });
  });

  it("uses the flow GET's field and answer pickers for a rule, Match any, and removing every condition", async () => {
    const ui = await open();
    const editor = () => ui.field("show_when");
    const rows = () => editor().querySelectorAll("[data-l12-rule]");
    function add() {
      editor().querySelector("[data-l12-show-add]")!.click();
      return rows().at(-1)!;
    }
    const byName = (node: MiniNode, name: string) => node.querySelector(`[name="${name}"]`)!;
    const first = add();
    const fieldSelect = byName(first, "rule_field");
    const offered = fieldSelect.querySelectorAll("option").map(option => option.value);
    expect(offered).toContain("goal");
    expect(offered).not.toContain("pace");
    expect(offered).not.toContain("later");
    expect(byName(first, "rule_op").querySelectorAll("option").map(option => option.textContent)).toEqual(
      ["is", "is not", "greater than", "less than", "at least", "at most", "between", "one of", "not one of"]);
    change(fieldSelect, "goal");
    expect(byName(first, "rule_value").querySelectorAll("option").map(option => option.textContent)).toEqual(["Yes", "No"]);
    change(byName(first, "rule_value"), "1");
    const condition = { when: "goal", op: "eq", value: "no" };
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify({ ...flow, screens: [{ ...savedScreen, show_when: { match: "all", conditions: [condition] } }] }));
    expect(byName(rows()[0]!, "rule_value").value).toBe("1");
    const second = add();
    change(byName(second, "rule_field"), "dyn:l12:opened_with_back");
    change(byName(second, "rule_value"), "0");
    change(byName(editor(), "show_match"), "any");
    await ui.save("flow");
    const rule = { match: "any", conditions: [condition, { when: "dyn:l12:opened_with_back", op: "eq", value: "yes" }] };
    expect(stored("flow")).toBe(JSON.stringify({ ...flow, screens: [{ ...savedScreen, show_when: rule }] }));
    expect(flowArea.validate(JSON.parse(stored("flow")))).toEqual([]);
    for (const row of rows()) row.querySelector("[data-l12-rule-remove]")!.click();
    await ui.save("flow");
    expect(stored("flow")).toBe(JSON.stringify(flow));
  });

  it.each([
    ["gone", "was deleted", "Custom (kept)"], ["later", "is not asked before this screen now", "Summary question"],
  ])("a stored rule on a question that is %s says so, keeps its row, and goes with one press", async (when, why, name) => {
    const rule = { match: "all", conditions: [{ when, op: "eq", value: "yes" }] };
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = 1 AND area = 'flow'")
      .run(JSON.stringify({ ...flow, screens: [{ ...savedScreen, show_when: rule }] }));
    const ui = await open(), row = () => ui.field("show_when").querySelector("[data-l12-rule]");
    const note = row()!.querySelector("[data-l12-rule-stale]")!, select = row()!.querySelector('[name="rule_field"]')!;
    expect(note.textContent).toBe(`This condition can\u2019t be met any more: its question ${why}. Until you choose another field or remove it, this screen can stay hidden from visitors.`);
    expect(select.querySelectorAll("option").find(option => option.value === when)!.textContent).toBe(name);
    change(select, "goal");
    expect(note.hidden).toBe(true);
    change(select, when);
    expect(note.hidden).toBe(false);
    row()!.querySelector("[data-l12-rule-remove]")!.click();
    await ui.save("flow");
    expect(stored("flow")).not.toContain("show_when");
  });

  it("uses each progress GET tag and restores a counted screen to its original segment", async () => {
    const ui = await open();
    const before = stored("progress");
    const without = structuredClone(progress);
    without.sections.segments[0]!.screens = [intro];
    change(ui.input("in_steps"), false);
    await ui.save("progress");
    expect(stored("progress")).toBe(JSON.stringify(without));
    change(ui.input("in_steps"), true);
    await ui.save("progress");
    expect(stored("progress")).toBe(before);
    const puts = ui.calls.filter(call => call.method === "PUT");
    expect(puts).toHaveLength(2);
    for (const put of puts) {
      const read = ui.calls.slice(0, ui.calls.indexOf(put)).filter(call => call.method === "GET" && call.url === routes.progress).at(-1)!;
      expect(read.etag).toBeTruthy();
      expect(put.ifMatch).toBe(read.etag);
    }
    expect(puts[0]!.ifMatch).not.toBe(puts[1]!.ifMatch);
    expect(stored("flow")).toBe(JSON.stringify(flow));
  });

  it("edits just one screen's membership on a valid legacy progress row, preserving the stored bytes of every sibling", async () => {
    const legacy = {
      fill: { fills: "steps_passed" },
      counter: { side: "left", format: "step_words", place: "header", hide_on: [summary, summary] },
      sections: { hide_unmapped: true, hide_on: [intro], segments: [
        { screens: [details, intro], label: "  Getting started  " }, { screens: [summary], label: "Results" },
      ] },
    };
    expect(progressArea.validate(legacy)).toEqual([]);
    // A present-day full progress PUT projects this historical shape, including
    // its missing count_current default. Seed the original bytes directly.
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = 1 AND area = 'progress'").run(JSON.stringify(legacy));
    const ui = await open();
    expect(ui.input("in_steps").checked).toBe(true);
    change(ui.input("in_steps"), false);
    await ui.save("progress");
    const expected = structuredClone(legacy);
    expected.sections.segments[0]!.screens = [intro];
    expect(stored("progress")).toBe(JSON.stringify(expected));
    ui.option("counter_hidden", "Hide on this screen").click();
    await ui.save("progress");
    expected.counter.hide_on.push(details);
    expect(stored("progress")).toBe(JSON.stringify(expected));
  });

  it("P4.09 saves each hide switch independently without requiring a named step", async () => {
    const counter = { hide_on: [intro], place: "header", format: "number", total: 52 };
    await put("progress", { counter });
    const ui = await open();
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.option("progress_hidden", "Hide on this screen").disabled).toBe(false);
    ui.option("progress_hidden", "Hide on this screen").click();
    await ui.save("progress");
    expect(JSON.parse(stored("progress"))).toEqual({ counter: { ...counter, bar_hide_on: [intro, details] } });
    const again = await open();
    expect(again.client.collectOwners()).toEqual([]);
    expect(again.option("progress_hidden", "Hide on this screen").getAttribute("aria-pressed")).toBe("true");
    again.option("progress_hidden", "Theme").click();
    again.option("counter_hidden", "Hide on this screen").click();
    await again.save("progress");
    expect(JSON.parse(stored("progress"))).toEqual({ counter: { ...counter, hide_on: [intro, details], bar_hide_on: [intro] } });
    expect((await open()).client.collectOwners()).toEqual([]);
  });

  it("a refused value says its reason: the server names it per field, as for a pop-up that is too wide", async () => {
    const refusal = await admin.request(api + "/themes", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Wide pop-up", dyn: { popups: { width_desktop: 900 } } }) }, environment);
    expect(refusal.status).toBe(400);
    expect(await refusal.clone().json()).toMatchObject({ error: "Validation failed" });
    const ui = await open();
    ui.option("back_button", "Arrow only").click();
    vi.spyOn(admin, "request").mockResolvedValueOnce(refusal);
    const { failed } = await ui.client.saveOwners();
    expect(failed).toHaveLength(1);
    expect(failed[0]!.message).toContain("Enter a whole number between 280 and 720 pixels for the desktop width.");
    expect(failed[0]!.message).not.toContain("Validation failed");
  });

  it("keeps the screens that hide the progress when the first named step comes and when the last one goes", async () => {
    const counter = { hide_on: [intro], bar_hide_on: [details] }, segments = [{ label: "Goals", screens: [intro] }];
    const pressed = async () => {
      const ui = await open();
      expect(ui.client.collectOwners()).toEqual([]);
      return ui.option("progress_hidden", "Hide on this screen").getAttribute("aria-pressed");
    };
    await put("progress", progressWriteBody({ counter, sections: { segments } }));
    expect(JSON.parse(stored("progress")).sections.hide_on).toEqual([details]);
    expect(await pressed()).toBe("true");
    // Changed while the steps are there, then the last step goes: the newer list stays.
    await put("progress", progressWriteBody({ counter, sections: { segments: [], hide_on: [details, summary], hide_unmapped: false } }));
    expect(JSON.parse(stored("progress"))).toEqual({ counter: { hide_on: [intro], bar_hide_on: [details, summary] } });
    expect(await pressed()).toBe("true");
    expect(progressWriteBody({ sections: { segments: [], hide_on: [], hide_unmapped: false } })).toEqual({});
    expect(progressWriteBody({ sections: { segments: [], hide_on: [details] } })).toEqual({ counter: { hide_on: [], bar_hide_on: [details] } });
  });

  it("uses the existing hide lists for both counter and progress", async () => {
    const ui = await open();
    ui.option("counter_hidden", "Theme").click();
    ui.option("progress_hidden", "Hide on this screen").click();
    await ui.save("progress");
    const expected = structuredClone(progress);
    expected.counter.hide_on = [summary];
    expected.sections.hide_on = [intro, details];
    expect(stored("progress")).toBe(JSON.stringify(expected));
  });

  it("adds a previously uncounted screen to the last segment", async () => {
    const without = structuredClone(progress);
    without.sections.segments[0]!.screens = [intro];
    await put("progress", without);
    const ui = await open();
    expect(ui.input("in_steps").checked).toBe(false);
    change(ui.input("in_steps"), true);
    await ui.save("progress");
    without.sections.segments[1]!.screens.push(details);
    expect(stored("progress")).toBe(JSON.stringify(without));
  });

  it("restores the screen's original position after Studio Save reloads the same tab", async () => {
    const initial = structuredClone(progress);
    initial.sections.segments[0]!.screens = [details, intro];
    await put("progress", initial);
    const sameTab = tabStorage();
    const search = "?funnel=" + funnel;
    const first = await open(details, null, search, sameTab);
    change(first.input("in_steps"), false);
    await first.save("progress");
    const without = structuredClone(initial);
    without.sections.segments[0]!.screens = [intro];
    expect(stored("progress")).toBe(JSON.stringify(without));

    // A separate tab has no record of removing this screen.
    const anotherTab = await open(details, null, search);
    change(anotherTab.input("in_steps"), true);
    const fallback = structuredClone(without);
    fallback.sections.segments[1]!.screens.push(details);
    expect(anotherTab.client.collectOwners()).toEqual([{
      owner: "quote-area:progress", changed: true, paths: ["sections.segments"], record: fallback,
    }]);
    expect(stored("progress")).toBe(JSON.stringify(without));

    // The normal Studio save reloads the page. Only the database and this
    // tab's sessionStorage survive into the fresh VM (ui-section-studio.ts:21029–21043).
    const reopened = await open(details, null, search, sameTab);
    expect(reopened.input("in_steps").checked).toBe(false);
    change(reopened.input("in_steps"), true);
    await reopened.save("progress");
    expect(stored("progress")).toBe(JSON.stringify(initial));
  });

  it("keeps another screen's hidden counter across successive saves in this Studio", async () => {
    const expected = structuredClone(progress);
    expected.counter.hide_on = [];
    await put("progress", expected);
    const ui = await open();
    change(ui.input("in_steps"), false);
    await ui.save("progress");
    expected.sections.segments[0]!.screens = [intro];
    expect(stored("progress")).toBe(JSON.stringify(expected));
    expected.counter.hide_on = [summary];
    await put("progress", expected);
    ui.option("progress_hidden", "Hide on this screen").click();
    await ui.save("progress");
    expected.sections.hide_on = [intro, details];
    expect(stored("progress")).toBe(JSON.stringify(expected));

    const writesBefore = writesInDb();
    const firstTwoWrites = ui.calls.filter(call => call.method === "PUT").length;
    ui.option("counter_hidden", "Hide on this screen").click();
    const report = await ui.client.saveOwners();
    const puts = ui.calls.filter(call => call.method === "PUT").slice(firstTwoWrites);
    if (report.failed.length) {
      expect(report).toEqual({ saved: [], failed: [{ owner: "quote-area:progress", message: expect.stringMatching(/changed in another tab or by someone else/i) }] });
      expect(puts).toHaveLength(0);
      expect(writesInDb()).toEqual(writesBefore);
    } else {
      expect(report.saved).toEqual(["quote-area:progress"]);
      expect(puts).toHaveLength(1);
      expect(puts[0]).toMatchObject({ url: routes.progress, status: 200, ifMatch: expect.any(String) });
      expected.counter.hide_on.push(details);
    }
    expect(stored("progress")).toBe(JSON.stringify(expected));
  });

  it("surfaces the real 412 message and leaves the newer progress bytes intact", async () => {
    const ui = await open();
    const newer = { ...progress, counter: { ...progress.counter, side: "right" } };
    await put("progress", newer);
    const before = { settings: stored("progress"), writes: writesInDb() };
    change(ui.input("in_steps"), false);
    const report = await ui.client.saveOwners();
    const puts = ui.calls.filter(call => call.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ url: routes.progress, status: 412, ifMatch: expect.any(String),
      body: { error: "The progress settings or screens changed. Try saving again." } });
    expect(report).toEqual({ saved: [], failed: [{ owner: "quote-area:progress", message: (puts[0]!.body as { error: string }).error }] });
    expect({ settings: stored("progress"), writes: writesInDb() }).toEqual(before);
  });

  it("whichever read of the Flow request fails, settings and version come together or not at all", async () => {
    const whole = environment, good = await admin.request(routes.flow, {}, whole);
    for (let nth = 1; nth <= 4; nth++) {
      let reads = 0;
      const broken = { ...whole, DB: { ...whole.DB, prepare(sql: string) {
        if (/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql) && ++reads === nth) throw new Error("D1_ERROR: Network connection lost.");
        return whole.DB.prepare(sql);
      } } as D1Database };
      const reply = await admin.request(routes.flow, {}, broken);
      if (reply.status === 200) expect([(await reply.json() as any).settings, reply.headers.get("ETag")]).toEqual([flow, good.headers.get("ETag")]);
      else expect(reply.headers.get("ETag")).toBe(null);
    }
  });

  // R7-341: the panel reads the Flow settings again just before it writes. The Studio's top Save and the panel's own both end in saveOwners.
  it.each([["the database gives no answer", "D1_ERROR: Network connection lost."], ["the row can't be understood", ""]])("the read before the save fails (%s): nothing is written, it is said, and the choice can be saved later", async (_, message) => {
    const ui = await open(), whole = environment, before = message ? stored("flow") : '{"v":1,"screens":[{"section"';
    ui.option("header", "Hide on this screen").click();
    let fails = 1; // just this one read: the write after it would go through
    if (message) environment = { ...whole, DB: { ...whole.DB, prepare(sql: string) {
      if (/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql) && fails-- > 0) throw new Error(message);
      return whole.DB.prepare(sql);
    } } as D1Database };
    else db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = 1 AND area = 'flow'").run(before);
    const report = await ui.client.saveOwners();
    environment = whole;
    expect(report).toEqual({ saved: [], failed: [{ owner: "quote-area:flow", message: message
      ? "The Flow settings of this funnel could not be read just now. Nothing was changed. Try again."
      : "The stored Flow settings of this funnel can't be read. They stay as they are, and nothing can be saved over them here." }] });
    expect(ui.calls.filter(call => call.method === "PUT")).toEqual([]);
    expect(stored("flow")).toBe(before);
    if (!message) return;
    await ui.save("flow");
    expect(JSON.parse(stored("flow"))).toEqual({ ...flow, screens: [{ ...savedScreen, header: "hide" }] });
  });

  it("leaves an unsaved section read-only and never writes either area", async () => {
    const ui = await open(null);
    for (const key of fields) expect(ui.field(key).textContent).toContain("Save the section first.");
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.calls.filter(call => call.method !== "GET")).toEqual([]);
  });

  it("shows the save-first reason for an unsaved section opened without a quote or funnel", async () => {
    const ui = await open(null, null);
    for (const key of fields) expect(ui.field(key).textContent).toContain("Save the section first.");
    expect(ui.client.collectOwners()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.calls).toEqual([]);
  });

  // o32 and T-TWO: two windows on one screen. The first one's choice is never replaced without a word.
  describe("two windows", () => {
    type Ui = Awaited<ReturnType<typeof open>>;
    const row = () => (JSON.parse(stored("flow")) as L12Settings).screens!.find(screen => screen.section === details)!;
    const puts = (ui: Ui) => ui.calls.filter(call => call.method === "PUT").length;
    const told = (names: string) => ({ saved: [], failed: [{ owner: "quote-area:flow", message: `Someone else changed ${names}. Save again to use yours.` }] });
    const TOLD = told('Logo alignment on "Details"');
    const both = async () => {
      const [a, b] = [await open(), await open()];
      a.option("logo_align", "Left").click();
      await a.save("flow");
      b.option("logo_align", "Right").click();
      return { a, b };
    };

    it("the same setting: said once, nothing is written and the own choice stays on the screen; the next Save uses it", async () => {
      const { a, b } = await both(), before = stored("flow");
      expect(await b.client.saveOwners()).toEqual(TOLD);
      expect([puts(b), stored("flow")]).toEqual([0, before]);
      expect(b.option("logo_align", "Right").getAttribute("aria-pressed")).toBe("true");
      await b.save("flow");
      expect(row().logo_align).toBe("right");
      // Now it is the first window that is behind: the same rule for it.
      a.option("logo_align", "Centre").click();
      expect(await a.client.saveOwners()).toEqual(TOLD);
      expect(row().logo_align).toBe("right");
    });

    it("told, and the other window saves yet another choice before the next Save: told again", async () => {
      const { a, b } = await both();
      expect(await b.client.saveOwners()).toEqual(TOLD);
      a.option("logo_align", "Centre").click();
      await a.save("flow");
      expect(await b.client.saveOwners()).toEqual(TOLD);
      expect(row().logo_align).toBe("center");
      await b.save("flow");
      expect(row().logo_align).toBe("right");
    });

    it("several settings: said once for all, and the rest of that press isn't saved alone", async () => {
      const [a, b] = [await open(), await open()];
      a.option("logo_align", "Left").click();
      a.option("header", "Hide on this screen").click();
      change(a.input("report_name"), "First name");
      await a.save("flow");
      const before = stored("flow");
      b.option("logo_align", "Right").click();
      change(b.input("report_name"), "Second name");
      change(b.input("counter_number"), "7");
      expect(await b.client.saveOwners()).toEqual(told('Name in reports on "Details" and Logo alignment on "Details"'));
      expect(stored("flow")).toBe(before);
      await b.save("flow");
      expect(row()).toMatchObject({ logo_align: "right", report_name: "Second name", counter_number: 7, header: "hide" });
    });

    it("two different settings, and the same value twice: nothing is said, both stay", async () => {
      const [a, b] = [await open(), await open()];
      a.option("logo_align", "Left").click();
      a.option("header", "Hide on this screen").click();
      await a.save("flow");
      b.option("header", "Hide on this screen").click();
      change(b.input("counter_number"), "7");
      await b.save("flow");
      expect(row()).toMatchObject({ logo_align: "left", header: "hide", counter_number: 7 });
    });

    it("one choice kept in two fields: a picture there, the theme's own here, is the same setting", async () => {
      const [a, b] = [await open(), await open()];
      a.option("background", "An image").click();
      a.field("background").querySelector("[data-flow-pick]")!.click();
      await a.save("flow");
      const before = stored("flow");
      b.option("background", "Theme").click();
      expect(await b.client.saveOwners()).toEqual(told('Background on "Details"'));
      expect(stored("flow")).toBe(before);
    });

    it("a third window saves the same setting between this one's read and write: told about that one", async () => {
      const { b } = await both(), third = await open();
      expect(await b.client.saveOwners()).toEqual(TOLD);
      b.two.during = async () => { third.option("logo_align", "Centre").click(); await third.save("flow"); };
      expect(await b.client.saveOwners()).toEqual(TOLD);
      expect(row().logo_align).toBe("center");
    });

    it("a third window saves something else between this one's read and write: both stay, without a word", async () => {
      const ui = await open(), third = await open();
      ui.option("logo_align", "Right").click();
      ui.two.during = async () => { change(third.input("counter_number"), "9"); await third.save("flow"); };
      await ui.save("flow");
      expect(row()).toMatchObject({ logo_align: "right", counter_number: 9 });
    });

    it.each([["another choice", "Right", "right"], ["put back to what it was", "Theme", undefined]])("the own save was stored but its answer lost, then %s: nothing is said about oneself", async (_, label, value) => {
      const ui = await open();
      ui.option("logo_align", "Left").click();
      ui.two.lose = true;
      expect((await ui.client.saveOwners()).failed).toHaveLength(1);
      expect(row().logo_align).toBe("left");
      ui.option("logo_align", label).click();
      expect(await ui.client.saveOwners()).toMatchObject({ failed: [] });
      expect(row().logo_align).toEqual(value);
    });

    it("the answer lost, and somebody else chose since: told", async () => {
      const ui = await open();
      ui.option("logo_align", "Left").click();
      ui.two.lose = true;
      await ui.client.saveOwners();
      const other = await open();
      other.option("logo_align", "Right").click();
      await other.save("flow");
      expect(await ui.client.saveOwners()).toEqual(TOLD);
      expect(row().logo_align).toBe("right");
    });

    it("nothing changed: nothing is sent", async () => {
      const { a } = await both(), sent = a.calls.length;
      expect(await a.client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(a.calls).toHaveLength(sent);
    });

    it("the route: a write against an older version is refused with the reason, one without a version is taken as before", async () => {
      const get = await admin.request(routes.flow, {}, environment), tag = get.headers.get("ETag")!;
      const send = (settings: unknown, headers: Record<string, string>) => admin.request(routes.flow, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(settings) }, environment);
      const first = await send({ ...flow, codes: true }, { "If-Match": "W/" + tag });
      expect([first.status, first.headers.get("ETag") === tag]).toEqual([200, false]);
      const before = stored("flow"), late = await send({ ...flow, remember: { days: 9 } }, { "If-Match": tag });
      expect([late.status, stored("flow")]).toEqual([412, before]);
      expect(await late.json()).toEqual({ error: "Someone else saved these Flow settings in between, so nothing was saved. Press Save again." });
      expect((await send({ ...flow, remember: { days: 9 } }, {})).status).toBe(200);
    });
  });
});
