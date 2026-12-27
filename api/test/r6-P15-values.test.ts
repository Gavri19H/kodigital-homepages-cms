import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setImmediate as nextTurn } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderScreenHost, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const quoteId = 17;
const source = "answer:q_q_mxeqr39n_5jqu"; // WF 02 weight_goal
const link = "ready:link_referral_code";
const wordId = "c4";
const wordsTree = {
  op: "answer_words" as const, args: [{ var: source }],
  lookup: { words: { lose_1_10: "a little", lose_20_plus: "much more" }, when_empty: "your goal" },
};
const controls = ["calculation/calculations-and-timers", "calculation/kind",
  ...["from", "answer-words-shown", "when-empty"].map(id => "calculation/words-for-each-answer-when-chosen/" + id),
  "timer/at-zero-also"].map(id => "fn-values/" + id);

it("binds all six Values rows and removes each pending reason", () => {
  const bound = Object.entries(spec.bindings).flatMap(([id, b]) => b.kind === "widget" ? b.covers : [id]);
  for (const id of controls) {
    expect(bound, id).toContain(id);
    expect(spec.pending).not.toContain(id);
    expect(PENDING_CONTROLS[id]).toBeUndefined();
  }
});

type ExportRow = Record<string, string | number | null>;
function rows(table: string): ExportRow[] {
  return JSON.parse(readFileSync(new URL(table + ".json", snapshot), "utf8"));
}
function button(root: MiniNode, label: string) {
  const found = root.querySelectorAll("button").find(el => el.textContent === label);
  expect(found, label).toBeDefined();
  return found!;
}
// The browser measures these choices and promotes a fitting list to a bar.
// The miniature document has no layout, so address the native options too.
function choose(root: MiniNode, label: string, verifyOnly = false) {
  // Look up the current control again after change. Switching kind can
  // replace the buttons, and the native script also keeps hidden buttons.
  const list = () => root.querySelectorAll("select").find(e => e.querySelectorAll("option").some(o => o.textContent === label));
  const select = list();
  if (select) {
    const value = select.querySelectorAll("option").find(o => o.textContent === label)!.value;
    if (!verifyOnly) {
      select.value = value;
      select.fire("change");
    }
    expect(list()?.value, label).toBe(value);
    return;
  }
  if (!verifyOnly) button(root, label).click();
  expect(button(root, label).getAttribute("aria-pressed"), label).toBe("true");
}
function input(root: MiniNode, selector: string, value: string) {
  const el = root.querySelector(selector);
  expect(el, selector).toBeTruthy();
  el!.value = value;
  el!.fire("input");
  el!.fire("change");
}
type Opening = "loaded" | "catalogue first" | "native tab first";
async function drive(run: (ui: Awaited<ReturnType<typeof boot>>) => Promise<void>, alter?: (s: L1Settings) => void, opening: Opening = "loaded") {
  const db = createDb();
  try {
    const q = rows("leadgen_quotes").find(row => row.id === quoteId)!;
    db.prepare("INSERT INTO leadgen_quotes (id,public_id,quote_name,activity,verticals_json) VALUES (?,?,?,?,?)")
      .run(q.id, q.public_id, q.quote_name, q.activity, q.verticals_json);
    const screenIds = [...new Set(rows("leadgen_funnel_variant_sections")
      .filter(row => row.quote_id === quoteId || row.variant_id === 45).map(row => row.section_id))];
    const sections = rows("leadgen_sections").filter(row => screenIds.includes(row.id));
    for (const [index, row] of sections.entries()) {
      db.prepare("INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json) VALUES (?,?,?,?,?,?,?)")
        .run(row.id, row.public_id, row.section_name, row.activity, row.vertical, row.headline_text, row.content_json);
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position) VALUES (?,?,?)").run(quoteId, row.id, index);
    }
    const base: L1Settings = JSON.parse(String(rows("leadgen_dyn_quote_settings").find(row => row.quote_id === quoteId && row.area === "variables")!.json));
    alter?.(base);
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?,?,?)").run(quoteId, "variables", JSON.stringify(base));
    const ui = await boot(db, base, opening);
    try { await run(ui); } finally { ui.stop(); }
  } finally { db.close(); }
}

async function boot(db: ReturnType<typeof createDb>, base: L1Settings, opening: Opening) {
  const bindings = env(db);
  const tab = dynQuoteTabs().find(item => item.key === "variables")!;
  const variables = await tab.render({ db: bindings.DB, quoteId });
  const host = opening !== "loaded" && renderScreenHost({ quoteId, sectionPublicId: null, live: false }, ["fn-values"]);
  const document = miniDocument(!host ? variables : '<button data-tab="templates" class="lg-qtab active">Templates</button>'
    + '<button data-tab="dyn-variables" class="lg-qtab">Variables</button><div class="lg-qpanel active" data-panel="templates">' + host
    + '</div><div class="lg-qpanel" data-panel="dyn-variables">' + variables + '</div>');
  const root = document.querySelector("[data-l1-vars]")!;
  function browserElement(element: MiniNode) {
    return Object.assign(element, {
      dispatchEvent: (event: Event) => element.fire(event.type),
      before: (child: MiniNode) => (element.parentNode as any).insertBefore(child, element),
      after: (child: MiniNode) => {
        const parent = element.parentNode!;
        const next = parent.childNodes[parent.childNodes.indexOf(element) + 1];
        if (next) (parent as any).insertBefore(child, next);
        else parent.appendChild(child);
      },
      insertBefore(child: MiniNode, following: MiniNode) {
        child.parentNode?.removeChild(child);
        child.parentNode = element;
        element.childNodes.splice(element.childNodes.indexOf(following), 0, child);
        return child;
      },
    });
  }
  document.root.all().forEach(browserElement);
  document.createElement = tag => browserElement(new MiniNode(tag));
  const writes: string[] = [];
  const submitted: Promise<Response>[] = [];
  let firstRead: Promise<Response> | undefined;
  const fetch = (url: string, options: RequestInit = {}) => {
    if (opening === "catalogue first" && (options.method ?? "GET") === "GET") {
      if (url === "/api/admin/leadgen/dyn/l7/settings?quote=" + quoteId) return Promise.resolve(Response.json({
        rules: [{ popup: "sale", trigger: { kind: "timer_end", timer: "timer:t1" } },
          { popup: "other", trigger: { kind: "timer_end", timer: "timer:t2" } }],
        popups: [{ section_public_id: "sale", name: "Selected promotion" }],
      }));
      if (url === "/api/admin/leadgen/dyn/r6-p12/timer-prices?quote=" + quoteId + "&timer=t1") {
        return Promise.resolve(Response.json({ prices: [{ offer_name: "Monthly", list_name: "Half price" }] }));
      }
    }
    const response = Promise.resolve(admin.request(url, options, bindings));
    if (options.method === "PUT") {
      writes.push(String(options.body));
      submitted.push(response);
    } else if ((options.method ?? "GET") === "GET" && url.startsWith("/api/admin/leadgen/dyn/l1/variables?")) {
      firstRead = response;
    }
    return response;
  };
  const window: Record<string, any> = { __LG_INSPECTOR__: { widget() {}, records() {} }, confirm: () => true,
    location: { search: "?inspector=2&screen=fn-values", hash: "#tab=templates" }, addEventListener() {} };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const schedule = (fn: () => void, delay: number) => {
    const timer = setTimeout(fn, delay); timers.add(timer); return timer;
  };
  const script = inspectorWidgets().find(widget => widget.id === "r6-p15-3")?.source;
  const observers = new Set<() => void>();
  const dom = { document, window, fetch, Event, URLSearchParams, setTimeout: schedule, clearTimeout, MutationObserver: class {
    constructor(private readonly callback: () => void) {}
    observe() { observers.add(this.callback); }
    disconnect() { observers.delete(this.callback); }
  } };
  let starts = 0;
  function nativeStart() { starts++; runInNewContext(tab.script!, dom); }
  if (opening === "loaded") {
    nativeStart();
    runInNewContext(";(function () {\n" + (script?.kind === "script" ? script.script : "") + "\n}());", dom);
  } else {
    // ui-quotes.ts starts the tab scripts once, on the MutationObserver turn after
    // a dynamic panel becomes active. The app supplies the actual Variables island
    // and quote owner through the real inspector and screen host in this test.
    for (const button of document.querySelectorAll("[data-tab]")) button.addEventListener("click", () => {
      const tab = button.getAttribute("data-tab");
      window.location.hash = "#tab=" + tab;
      for (const item of document.querySelectorAll("[data-tab]")) item.className = "lg-qtab" + (item === button ? " active" : "");
      for (const panel of document.querySelectorAll("[data-panel]")) panel.className = "lg-qpanel" + (panel.getAttribute("data-panel") === tab ? " active" : "");
      queueMicrotask(() => {
        if (!starts && window.location.hash === "#tab=dyn-variables") nativeStart();
        observers.forEach(callback => callback());
      });
    });
    runInNewContext(inspectorClientScript(), dom);
    if (opening === "native tab first") {
      document.querySelector('[data-tab="dyn-variables"]')!.click();
      await nextTurn();
    }
    runInNewContext(screenHostScript(false), dom);
  }
  // Let the real handler finish its lazy imports and snapshot query before polling
  // the DOM. The absence of a GET still fails the native-start regression below.
  await nextTurn();
  if (firstRead) expect((await firstRead).status).toBe(200);
  await nextTurn();
  await vi.waitFor(() => {
    const context = { starts, screen: window.__LG_INSPECTOR__.screens?.current(), status: root.querySelector("[data-l1-status]")?.textContent,
      quote: root.getAttribute("data-quote-id"), vars: !!window.__L1_VARS__?.data, host: window.location.hash };
    expect(!!root.querySelector('[data-l1-row="timer:t1"]'), JSON.stringify(context)).toBe(true);
  }, { timeout: 5000 });
  const row = (ref: string) => root.querySelector('[data-l1-row="' + ref + '"]')!;
  const read = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='variables'").get(quoteId) as { json: string }).json;
  const rejects = async (settings: unknown) => {
    const before = read();
    const response = await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=" + quoteId, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
    }, bindings);
    expect(response.status).toBe(400);
    expect(read()).toBe(before);
  };
  const save = async () => {
    const next = submitted.length;
    root.querySelector("[data-l1-save]")!.click();
    expect(submitted[next], "Changed draft issued its Variables PUT").toBeDefined();
    expect((await submitted[next]!).status).toBe(200);
    await vi.waitFor(() => expect(root.querySelector("[data-l1-status]")!.textContent).toBe("Saved."), { timeout: 5000 });
  };
  return { root, base, writes, read, save, rejects, row, document, window, starts: () => starts, edit: (ref: string) => {
    const head = row(ref).querySelector("[aria-expanded]")!;
    if(head.getAttribute("aria-expanded")!=="true") head.click();
  },
    data: window.__L1_VARS__.data as { screens: { public_id: string; name: string }[]; answers: { id: string }[] },
    stop: () => timers.forEach(clearTimeout) };
}

const withWords = (s: L1Settings) => { s.calcs.push({ id: wordId, label: "Goal words", tree: structuredClone(wordsTree) }); };
describe.skipIf(!hasSqlite || !existsSync(new URL("leadgen_dyn_quote_settings.json", snapshot)))("walk-fit Values on the real Variables route", () => {
  it("shows uses of only the selected timer and clears them on New timer without writing", () => drive(async ui => {
    ui.edit("timer:t1");
    const uses = () => ui.root.querySelectorAll("summary").find(el=>el.textContent.trim()==="Uses")!.parentNode!;
    const showUses=()=>{
      const fold=uses();
      fold.setAttribute("open","");
      Object.assign(fold,{open:true});
      fold.fire("toggle");
    };
    showUses();
    await vi.waitFor(() => expect(uses().textContent).toMatch(/Selected promotion.*Monthly.*Half price/));
    expect(uses().textContent).not.toContain("other");
    const newButton = ui.root.querySelectorAll("button").find(el => /^\+\s*New$/.test(el.textContent.trim()));
    if (newButton) newButton.click();
    (ui.root.querySelectorAll("button").find(el => el.textContent.trim()==="Timer") ?? ui.root.querySelector("[data-l1-new-timer]"))!.click();
    showUses();
    expect(uses().textContent).toContain("Save the new timer");
    expect(uses().textContent).not.toContain("Selected promotion");
    expect(ui.writes).toEqual([]);
    expect(ui.read()).toEqual(JSON.stringify(ui.base));
  }, undefined, "catalogue first"));

  it.each(["catalogue first", "native tab first"] as const)("starts the native island once with the %s, then reuses it across catalogue tabs", opening => drive(async ui => {
    const home = ui.document.querySelector('[data-panel="dyn-variables"]')!;
    const native = ui.document.querySelector('[data-tab="dyn-variables"]')!;
    const templates = ui.document.querySelector('[data-tab="templates"]')!;
    if (opening === "native tab first") {
      expect(ui.root.parentNode === home).toBe(true);
      templates.click();
    }
    await vi.waitFor(() => expect(ui.root.closest("[data-insp-entry]")?.getAttribute("data-insp-entry")).toBe("fn-values"));
    expect(ui.root.closest("[data-insp-entry]")!.querySelector('[data-insp-tab-btn="Timer"]')).toBeNull();
    expect(ui.window.location.hash).toBe("#tab=templates");
    ui.edit("calc:" + wordId);
    expect(ui.root.querySelector('[aria-label="When empty"]')?.value).toBe("your goal");
    ui.edit("timer:t1");
    expect(ui.root.closest("[data-insp-entry]")?.getAttribute("data-insp-entry")).toBe("fn-values");
    expect(ui.row("timer:t1").querySelector("[aria-expanded]")!.getAttribute("aria-expanded")).toBe("true");
    native.click();
    expect(ui.root.parentNode === home).toBe(true);
    templates.click();
    expect(ui.root.closest("[data-insp-entry]")?.getAttribute("data-insp-entry")).toBe("fn-values");
    expect(ui.row("timer:t1").querySelector("[aria-expanded]")!.getAttribute("aria-expanded")).toBe("true");
    expect(ui.starts()).toBe(1);
    expect(ui.writes).toEqual([]);
    expect(ui.read()).toBe(JSON.stringify(ui.base));
  }, withWords, opening));
  it("opening and confirming unchanged words or timer sends zero PUTs and preserves the exported D1 bytes", () => drive(async ui => {
    ui.edit("calc:" + wordId);
    choose(ui.root,"Words per answer",true);
    expect(ui.root.querySelector('[aria-label="From"]')?.value).toBe(source);
    expect(ui.root.querySelector('[aria-label="When empty"]')?.value).toBe("your goal");
    ui.root.querySelector("[data-l1-save-calc]")!.click();
    ui.edit("timer:t1");
    choose(ui.root,"Nothing else",true);
    ui.root.querySelector("[data-l1-save-timer]")!.click();
    ui.root.querySelector("[data-l1-save]")!.click();
    await nextTurn();
    expect(ui.writes).toEqual([]);
    expect(ui.read()).toBe(JSON.stringify(ui.base));
    expect(ui.base.timers[0]).not.toHaveProperty("at_zero");
    ui.stop();
  }, withWords));

  it.each(["source", "words", "fallback"] as const)("writes just the selected %s in K5b-39 and evaluates the resulting visitor text", field => drive(async ui => {
    ui.edit("calc:" + wordId);
    const expected = structuredClone(ui.base);
    const tree = expected.calcs.at(-1)!.tree as typeof wordsTree;
    if (field === "source") {
      input(ui.root, '[aria-label="From"]', link);
      tree.args[0]!.var = link;
    } else if (field === "words") {
      input(ui.root, '[data-p15-word="lose_1_10"]', "new words");
      tree.lookup.words.lose_1_10 = "new words";
    } else {
      input(ui.root, '[aria-label="When empty"]', "new fallback");
      tree.lookup.when_empty = "new fallback";
    }
    ui.root.querySelector("[data-l1-save-calc]")!.click();
    await ui.save();
    const actual = JSON.parse(ui.read()) as L1Settings;
    expect(actual).toEqual(expected);
    expect(ui.writes.map(body => JSON.parse(body))).toEqual([expected]);
    const stored = actual.calcs.at(-1)!.tree;
    expect(evaluateTree(stored, () => field === "fallback" ? "" : "lose_1_10", { now: 0 }))
      .toBe(field === "fallback" ? "new fallback" : field === "words" ? "new words" : "a little");
    const badTree = field === "source" ? { ...tree, args: [{ var: "timer:t1" }] }
      : { ...tree, lookup: field === "words" ? { ...tree.lookup, words: { lose_1_10: "a".repeat(61) } } : { ...tree.lookup, when_empty: 0 } };
    await ui.rejects({ ...actual, calcs: [...actual.calcs.slice(0, -1), { ...actual.calcs.at(-1), tree: badTree }] });
    ui.stop();
  }, withWords));

  it("picks the questions to total, saves their answer scores, and evaluates their stored choice values", () => drive(async ui => {
    ui.edit("calc:" + wordId);
    choose(ui.root, "Total of points");
    const check = ui.root.querySelector('[data-p15-points-question="' + source + '"]')!;
    check.checked = true; check.fire("change");
    input(ui.root, '[data-p15-point="lose_10_20"]', "3.5");
    ui.root.querySelector("[data-l1-save-calc]")!.click();
    await ui.save();
    const expected = structuredClone(ui.base);
    expected.calcs.at(-1)!.tree = { op: "points_total", args: [{ var: source }], lookup: { points: { [source]: { lose_10_20: 3.5 } } } };
    const stored = JSON.parse(ui.read()) as L1Settings;
    expect(stored).toEqual(expected);
    expect(evaluateTree(stored.calcs.at(-1)!.tree, () => "lose_10_20", { now: 0 })).toBe(3.5);
    await ui.rejects({ ...stored, calcs: [{ ...stored.calcs.at(-1), tree: { op: "points_total", args: [{ var: source }], lookup: { points: { [source]: { lose_10_20: "three" } } } } }] });
    ui.stop();
  }, withWords));

  it("converts the snapshot's rounded BMI into visitor words without nesting a number operation around text", () => drive(async ui => {
    ui.edit("calc:c1");
    const pickWords = () => choose(ui.root, "Words per answer");
    pickWords();
    choose(ui.root, "Arithmetic");
    expect(ui.root.querySelector('[aria-label="Round to"]')!.value).toBe("1");
    pickWords();
    input(ui.root, '[aria-label="From"]', source);
    input(ui.root, '[data-p15-word="lose_1_10"]', "a little");
    input(ui.root, '[aria-label="When empty"]', "your goal");
    await ui.save();
    const expected = structuredClone(ui.base);
    expected.calcs[0]!.tree = { op: "answer_words", args: [{ var: source }], lookup: { words: { lose_1_10: "a little" }, when_empty: "your goal" } };
    const stored = JSON.parse(ui.read()) as L1Settings;
    expect(stored).toEqual(expected);
    expect(evaluateTree(stored.calcs[0]!.tree, () => undefined, { now: 0 })).toBe("your goal");
  }));

  it.each(["calc:c1", "timer:t1"])("duplicates %s with a fresh ID and preserves every original entry", ref => drive(async ui => {
    ui.edit(ref);
    button(ui.row(ref), "Duplicate").click();
    await ui.save();
    const stored = JSON.parse(ui.read()) as L1Settings;
    const key = ref.startsWith("calc") ? "calcs" : "timers";
    const added = stored[key].pop()!;
    const original = ui.base[key][0]!;
    const { id, label, ...fields } = added;
    expect(id).toBe(key === "calcs" ? "c4" : "t2");
    expect(label).toContain(original.label);
    expect({ ...fields, id: original.id, label: original.label }).toEqual(original);
    expect(stored).toEqual(ui.base);
    await ui.rejects({ ...stored, [key]: [...stored[key], { ...added, id: original.id }] });
    ui.stop();
  }));

  it("sets the terminal destination from the quote's real screens and clears it when switching outcomes", () => drive(async ui => {
    const expected = structuredClone(ui.base);
    const target = ui.data.screens.find(screen => screen.public_id !== expected.timers[0]!.start)!;
    ui.edit("timer:t1");
    choose(ui.root, "Go to a screen");
    input(ui.root, '[aria-label="Destination screen"]', target.public_id);
    await ui.save(); // The top-level save includes the open row.
    Object.assign(expected.timers[0]!, { at_zero: "go_screen", at_zero_screen: target.public_id });
    expect(JSON.parse(ui.read())).toEqual(expected);
    ui.edit("timer:t1");
    expect(ui.root.querySelector('[aria-label="Destination screen"]')?.value).toBe(target.public_id);
    choose(ui.root, "Hide timer parts");
    ui.root.querySelector("[data-l1-save-timer]")!.click();
    await ui.save();
    delete expected.timers[0]!.at_zero_screen;
    expected.timers[0]!.at_zero = "hide_parts";
    expect(JSON.parse(ui.read())).toEqual(expected);
    ui.edit("timer:t1");
    choose(ui.root, "Nothing else");
    await ui.save();
    expect(JSON.parse(ui.read())).toEqual(ui.base);
    expect(variablesArea.validate({ ...ui.base, timers: [{ ...ui.base.timers[0], at_zero: "go_screen" }] })).not.toEqual([]);
    expect(variablesArea.validate({ ...ui.base, calcs: [{ id: "c1", label: "Bad lookup", tree: { ...wordsTree, args: [] } }] })).not.toEqual([]);
    await ui.rejects({ ...ui.base, timers: [{ ...ui.base.timers[0], at_zero: "go_screen" }] });
    ui.stop();
  }));
});
