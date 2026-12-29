import { miniWindow, studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { timerBarCss } from "../src/public/leadgen/dynamic/l3/timer-bar";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { call, createDb, env, page as adminPage } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const rows: { id: number; public_id: string; content_json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
const settings: { quote_id: number; area: string; json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json", import.meta.url), "utf8"));
const variables = JSON.parse(settings.find(row => row.quote_id === 16 && row.area === "variables")!.json);
function walk(id: number): Part[] {
  return JSON.parse(rows.find(r => r.id === id)!.content_json).components;
}
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
let client: Script;
beforeAll(async () => {
  ensureDynamicRegistered();
  packs = (await buildDynamicRuntime()).packs;
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
}, 120000);

function open(entry: string, part: Part) {
  const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
  const api = client.runInNewContext({ document, window: miniWindow(), selectedNode: () => part });
  api.select(part);
  const save = () => api.collect(part) as { changed: boolean; record: Part };
  expect(save()).toEqual({ changed: false, record: part });
  function field(path: string) {
    const row = document.querySelector(`[data-insp-control="${entry}/${path}"]`);
    expect(row, path).toBeTruthy();
    expect(row!.hidden, path).toBe(false);
    return row!;
  }
  function change(path: string, value: string | boolean) {
    const control = field(path);
    const choice = control.querySelectorAll("[data-insp-option]").find(c => c.getAttribute("data-insp-option") === value);
    if (choice) return choice.click();
    const input = control.querySelector("input, select, textarea")!;
    expect(input, "Missing choice " + value).toBeTruthy();
    if (typeof value === "boolean") input.checked = value;
    else input.value = value;
    input.fire(typeof value === "boolean" || input.tagName === "SELECT" ? "change" : "input");
  }
  return { save, field, change };
}

// Use the visitor packs, the public projection and the server's actual component markup.
function mount(part: Part, names: string[], answers: Record<string, unknown> = {}) {
  const markup = renderComponent(part, getFunnelDesign());
  const doc = miniDocument('<html><head></head><body><section data-lg-section>' + markup + '</section></body></html>');
  const screen = doc.querySelector("section")!, host = screen.children[0]!;
  const hooks: Record<string, any> = {};
  const window = Object.assign(new EventTarget(), { __LG_DYN__: {
    register(name: string, value: unknown) { hooks[name] = value; },
    vars: (key: string) => answers[key], emit() {},
  } });
  const style = (node: MiniNode) => Object.assign(node.style, {
    setProperty(k: string, v: string) { node.style[k] = v; },
    removeProperty(k: string) { delete node.style[k]; },
    getPropertyValue(k: string) { return node.style[k] || ""; },
  });
  doc.root.all().forEach(style);
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  Object.assign(host, { dispatchEvent: () => true });
  const element = (tag: string) => Object.assign(doc.createElement(tag), {
    getBoundingClientRect: () => ({ width: 348 }), getComputedTextLength: () => 24,
  });
  const frames: ((time: number) => void)[] = [];
  const ctx = createContext({
    window, document: { ...doc, createElement: element, createElementNS: (_ns: string, tag: string) => element(tag) },
    getComputedStyle: (el: MiniNode) => ({ direction: "ltr", display: el.hidden ? "none" : "block", ...style(el) }),
    performance: { now: () => 0 }, matchMedia: () => ({ matches: false }), CustomEvent, queueMicrotask,
    requestAnimationFrame: (cb: (time: number) => void) => frames.push(cb), cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {}, MutationObserver: class { observe() {} takeRecords() { return []; } },
  });
  for (const name of names) runInContext(packs[name]!.js, ctx);
  const comp = toPublicComponent(part);
  const section = { section_public_id: "walk", components: [comp] };
  const api = { config: { sections: [section] }, sectionEl: () => screen, current: () => 0, answers: () => answers };
  for (const [lane, h] of Object.entries(hooks)) {
    if (lane === "l1") continue; // Answers supplied directly by the test.
    h.boot?.(api);
    h.renderComponent?.(comp, host);
    h.decorateComponent?.(comp, host);
    h.screenEnter?.(0, section, screen);
  }
  return { doc, host, frame(time: number) { frames.splice(0).forEach(cb => cb(time)); } };
}
const charts = [...visualDef.packs, "r6-p10"];

it("Walk 18, 21, 24 and 40 save the edited parts through the section route and write nothing on untouched saves", async () => {
  const db = createDb();
  try {
    loadSellSnapshot(db);
    for (const [id, entry] of [[107, "part-line-chart"], [87, "part-cycle"], [114, "part-card"], [100, "part-in-page-progress"]] as const) {
      const row = rows.find(r => r.id === id)!;
      const path = "/api/admin/leadgen/sections/" + row.public_id;
      const changes = db.prepare("SELECT total_changes() AS writes");
      const before = changes.get();
      const html = await adminPage(db, "/admin/leadgen/sections/" + id + "/edit?inspector=2&quote_id=16");
      expect(html).toContain('data-insp-entry="' + entry + '"');
      const content = JSON.parse(row.content_json);
      const original = await call(db, "PATCH", path, { content_json: content });
      expect(original.status, JSON.stringify(original.json.fields)).toBe(200);
      expect(changes.get()).toEqual(before);
      const parts: Part[] = content.components;
      let part: Part;
      if (id === 100) {
        part = { type: "InPageProgress", question_id: "new_steps", props: { current_step_from: "fixed", current: 1 } };
        parts.push(part);
      } else if (id === 114) {
        part = parts.find(n => n.type === "CardPanel")!.children!.find(n => n.props?.dyn?.limit?.ranked)!;
      } else part = parts.find(n => n.props?.kind === (id === 107 ? "line" : "cycle"))!;
      const ui = open(entry, part);
      if (id === 107) ui.change("animation/running-value-label", true);
      if (id === 87) ui.change("style/line-thickness", "1.5");
      if (id === 114) ui.change("content/settings-for-the-chosen-way/ranked-list-bar-behind-each-label", true);
      if (id === 100) ui.change("style/look", "Filled circles");
      const edit = ui.save();
      expect(edit.changed).toBe(true);
      Object.assign(part, edit.record);
      const result = await call(db, "PATCH", path, { content_json: content });
      expect(result.status, id + " " + JSON.stringify(result.json.fields)).toBe(200);
      const saved = db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(id) as { content_json: string };
      if (id === 100) {
        expect(part.props.look).toBe("filled_circles");
        delete part.props.look;
        Object.assign(part, { look: { progress_track: { "place.variant": "filled_circles" } } });
      }
      expect(JSON.parse(saved.content_json)).toEqual(content);
      const reloaded = await call(db, "GET", path);
      expect(reloaded.status).toBe(200);
      expect(reloaded.json.content_json).toEqual(content);
      const after = changes.get();
      expect((await call(db, "PATCH", path, { content_json: content })).status).toBe(200);
      expect(changes.get()).toEqual(after);
    }
  } finally { db.close(); }
}, 30000);

it("A36 Walk 38 selects Timer bar in Screen settings, saves only Flow and reloads the selection", async () => {
  const db = createDb();
  try {
    loadSellSnapshot(db);
    const id = rows.find(row => row.id === 82)!.public_id;
    const environment = env(db);
    const openScreen = async () => {
      const document = miniDocument(renderInspectorV2({ live: false, sectionPublicId: id, quoteId: 16 }, { entries: ["screen-settings"] }));
      const location = { search: "?inspector=2&quote_id=16" };
      let requests = 0;
      async function fetch(url: string, init: RequestInit) {
        requests++;
        try { return await admin.request(url, init, environment); }
        finally { requests--; }
      }
      const context = createContext({ document, window: { ...miniWindow(), location }, fetch, location, URLSearchParams });
      const api = client.runInContext(context);
      const section = { public_id: id };
      api.studio = { ...studioEvents, state: () => section };
      runInContext(studioRecordsScript(), context);
      api.populate("screen-settings", section, { owner: "section" });
      do { await tick(); } while (requests);
      const button = document.querySelector('[data-insp-option="Timer bar"]')!;
      expect(button).toBeTruthy();
      return { api, button };
    };
    const changes = db.prepare("SELECT total_changes() AS writes");
    const before = changes.get();
    const { api, button } = await openScreen();
    expect(await api.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(changes.get()).toEqual(before);
    button.click();
    expect(await api.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
    const after = changes.get();
    const again = await openScreen();
    expect(again.button.getAttribute("aria-pressed")).toBe("true");
    expect(await again.api.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(changes.get()).toEqual(after);
  } finally { db.close(); }
}, 30000);

it("A27 Walk 18 has one moving value, hidden at rest, and the rider takes the saved end colour", () => {
  const part = walk(107).find(n => n.props?.kind === "line")!;
  const ui = open("part-line-chart", part);
  ui.change("animation/a-dot-travels-along-the-line", true);
  ui.change("animation/running-value-label", true);
  ui.change("content/labels-on-the-points", "None");
  ui.change("style/end-colour", "success");
  const saved = ui.save().record;
  expect(saved.props.dyn.chart.line_end_colour).toBe("success");
  open("part-line-chart", saved);
  const page = mount(saved, charts, { [part.props.start.var]: 80, [part.props.end.var]: 65 });
  page.frame(700);
  const dot = page.host.querySelector("[data-lg-dyn-line-dot]")!;
  const label = page.host.querySelector("[data-lg-dyn-line-running]")!;
  expect(page.host.querySelector("[data-lg-dyn-count]")?.hidden).toBe(true);
  expect(label.style.left).toContain(dot.getAttribute("cx"));
  expect(label.hidden).toBe(false);
  const previous = label.style.left;
  page.frame(1050);
  expect(label.style.left).not.toBe(previous);
  page.frame(2000);
  expect(label.hidden).toBe(true);
  expect(dot.getAttribute("fill")).toBe("var(--lg-dyn-role-success)");
});

it("A27 Walk-fit's unedited four-week line keeps its captions and has no rider, goal rule or running value", () => {
  const part = walk(126).find(n => n.type === "CardPanel")!.children!.find(n => n.props?.kind === "line")!;
  open("part-line-chart", part);
  const page = mount(part, charts, { [part.props.start.var]: 80, [part.props.end.var]: 65 });
  page.frame(1000);
  expect(page.host.querySelector("[data-lg-dyn-line-dot]")).toBeNull();
  expect(page.host.querySelector("[data-lg-dyn-line-running]")).toBeNull();
  expect(page.host.querySelector("line")).toBeNull();
  expect(page.host.textContent).toContain("After 4 weeks");
});

it("A28 Walk 21 keeps its five words and rules while saving joined, coloured pills", () => {
  const part = walk(87).find(n => n.props?.kind === "cycle")!;
  const ui = open("part-cycle", part);
  ui.change("style/shape", "Corners");
  ui.change("style/arrows", "None");
  ui.change("style/lines", "Solid");
  ui.change("style/pill-fill", "surface_wash");
  ui.change("style/pill-border", "border");
  ui.change("style/line-colour", "accent");
  ui.change("style/line-thickness", "1.5");
  const saved = ui.save().record;
  expect(saved.props.cycle.nodes).toEqual(part.props.cycle.nodes);
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  expect(toPublicComponent(saved).dyn?.chart).toMatchObject({
    pill_fill: "surface_wash", pill_border: "border", cycle_line_colour: "accent", cycle_line_px: 1.5,
  });
  open("part-cycle", saved);
  const page = mount(saved, charts);
  page.frame(1000);
  const words = page.host.querySelectorAll("span");
  expect(words.map(w => w.textContent)).toEqual(part.props.cycle.nodes.map((n: {label: string}) => n.label));
  expect(words[0]!.style).toMatchObject({ fontWeight: "600", minHeight: "44px", opacity: "1",
    backgroundColor: "var(--lg-dyn-role-surface_wash)", borderColor: "var(--lg-dyn-role-border)" });
  expect(words.every(w => w.style.overflowWrap !== "anywhere")).toBe(true);
  const paths = page.host.querySelectorAll("path");
  expect(paths).toHaveLength(5);
  for (const [i, p] of paths.entries()) {
    expect(p.getAttribute("stroke")).toBe("var(--lg-dyn-role-accent)");
    expect(p.getAttribute("stroke-width")).toBe("1.5");
    const next = paths[(i + 1) % paths.length]!;
    expect(p.getAttribute("d")!.split(" L")[1]).toBe(next.getAttribute("d")!.split(" L")[0]!.slice(1));
  }
});

const rankedCard = () => walk(114).find(n => n.type === "CardPanel")!.children!.find(n => n.props?.dyn?.limit?.ranked)!;
it("A29 Walk 24 saves the bar on the inner Card without losing any tap links", () => {
  const part = rankedCard();
  const ui = open("part-card", part);
  const id = "content/settings-for-the-chosen-way/ranked-list-bar-behind-each-label";
  ui.change(id, true);
  const saved = ui.save().record;
  expect(saved.props.dyn.limit).toEqual({ ...part.props.dyn.limit, bar_behind_label: true });
  expect(toPublicComponent(saved).dyn?.limit).toEqual(saved.props.dyn.limit);
  const again = open("part-card", saved);
  again.change(id, false);
  expect(again.save().record).toEqual(part);
});

it.each([["part-group", "Stack"], ["part-grid", "GridContainer"], ["part-columns", "Columns"]])(
  "A29 %s adds the same bar flag and clears it when returning to List", (entry, type) => {
    const part = { ...rankedCard(), type: type! };
    const ui = open(entry!, part);
    ui.change("content/settings-for-the-chosen-way/ranked-list-bar-behind-each-label", true);
    const saved = ui.save().record;
    expect(saved.props.dyn.limit).toEqual({ ...part.props.dyn.limit, bar_behind_label: true });
    const again = open(entry!, saved);
    again.change("content/show-the-parts-as", "List");
    expect(again.save().record.props.dyn.limit).toEqual({ max: 5, reveal: "one_by_one" });
  });

it("A29 Walk 24 sizes bars from the resolved percentages and reuses the position colours", () => {
  const part = rankedCard();
  const limit = part.props.dyn.limit;
  limit.bar_behind_label = true;
  const page = mount(part, ["l3-layout"], { [limit.tap_order]: Object.values(limit.tap_rows) });
  const rows = page.host.querySelectorAll('[data-component-type="Stack"]');
  expect(rows.length).toBeGreaterThan(5);
  const calc = variables.calcs.find((c: { id: string }) => c.id === "c40");
  rows.slice(0, 5).forEach((row, i) => {
    const value = evaluateTree(calc.tree, ref => ref === "ready:rank_position" ? i + 1 : 5, { now: 0 });
    const props = part.children![i]!.children![0]!.props;
    expect(props.dyn.vars.spans.s1.var).toBe("calc:" + calc.id);
    row.querySelector('[data-component-type="TextBlock"]')!.textContent = props.text.replace("{{v:s1}}", String(value));
  });
  page.frame(0);
  expect(rows.slice(0, 5).map(row => row.style["--lg-rank-bar"])).toEqual(["38%", "27%", "18%", "11%", "6%"]);
  expect(rows[5]!.style["--lg-rank-bar"]).toBeUndefined();
  expect(rows[0]!.style["--lg-rank-colour"]).not.toBe(rows[1]!.style["--lg-rank-colour"]);
  const undo = paintLayoutCanvas(page.doc as unknown as Parameters<typeof paintLayoutCanvas>[0], [part]);
  expect(page.doc.querySelector("[data-studio-layout-bars]")!.textContent).toContain("--lg-rank-bar:38%");
  undo();
});

it("A40 adds a local step list in the editor, selects the second step and reopens it without changing the funnel", () => {
  const part = { type: "InPageProgress", question_id: "steps", props: {} };
  const ui = open("part-in-page-progress", part);
  const list = ui.field("content/step-names-for-this-part");
  const names = ["Create account", "Add offer", "Get the app"];
  names.forEach((name, i) => {
    list.querySelectorAll("button").find(button => button.textContent === "+ Add step name")!.click();
    const input = list.querySelectorAll("input")[i]!;
    input.value = name;
    input.fire("input");
  });
  ui.field("content/current-step").querySelectorAll("button").find(button => button.textContent === "A fixed step")!.click();
  const step = ui.field("content/step").querySelector("select")!;
  step.fire("focus");
  expect(step.querySelectorAll("option").map(o => o.textContent)).toContain("2 · Add offer");
  ui.change("content/step", "2");
  const saved = ui.save().record;
  expect(saved).toEqual({ ...part, props: { current_step_from: "fixed", current: 2, step_names: names } });
  open("part-in-page-progress", saved);
});

it("A40 leaves the original vertical list without an implicit connector", () => {
  const { host } = mount({ type: "InPageProgress", question_id: "vertical",
    props: { look: "down_page", current_step_from: "fixed", current: 1, step_names: ["First", "Second"] } }, ["inpage-progress"]);
  expect(host.querySelector("li")!.children).toHaveLength(2);
});

it("A36 Walk 38 Timer bar collapses the alternate digit rows and clears chip styling only when requested", () => {
  const section = rows.find(row => row.id === 82)!.public_id;
  const parts = walk(82);
  const stack = parts.find(n => n.props?.dyn?.stick?.to === "top")!;
  expect(parts.some(n => n.type === "Timer")).toBe(false);
  expect(stack.children!.filter(n => n.type === "Columns" && "conditional" in n)).toHaveLength(2);
  const sections = [{ section_public_id: section, components: parts.map(n => toPublicComponent(n)) }];
  expect(timerBarCss({ sections })).toBe("");
  const css = timerBarCss({ sections, dyn: { quote: { flow: { screens: [{ section, keep_on_top: "timer_bar" }] } } } });
  expect(css).toContain(stack.question_id);
  expect(css).toMatch(/\.lg-columns[^{}]*:not\(\[hidden\]\)[^{}]*~[^{}]*\.lg-columns[^{}]*\{display:none!important/);
  expect(css).toMatch(/\.lg-text-heading [^{}]*\[data-lg-var\][^{]*\{[^}]*background:none!important/);
});

it("A29/A36 Studio resolves the saved rank and timer formulas and Play gets the visitor's scoped bar rules", async () => {
  const section = rows.find(row => row.id === 82)!.public_id;
  const flow = { screens: [{ section, keep_on_top: "timer_bar" }] };
  const document = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>' +
    renderInspectorV2({ live: false, sectionPublicId: section, quoteId: 16 }, { entries: ["part-in-page-progress", "part-card"] }));
  const fetch = async (url: string) => ({ ok: true, json: async () => ({ settings: url.includes("l12/flow") ? flow : variables }) });
  const window = {
    ...miniWindow(), __lgP12MountPacks() {},
    __lgP12MountCalc(local: unknown) { runInContext(packs["l1-calc"]!.js, createContext({ window: local, document })); },
  };
  const editor = client.runInNewContext({ window, document, fetch, CSS: { escape: String }, MutationObserver: class {} });
  const components = walk(82).map(node => toPublicComponent(node));
  const play = await editor.layoutPreview(components, section, true);
  expect(play.css).toBe(timerBarCss({ sections: [{ section_public_id: section, components }], dyn: { quote: { flow } } }));
  const canvas = await editor.layoutPreview(walk(82), section, false);
  expect(canvas.css).toContain("display:grid!important");
  expect(["calc:c36", "calc:c37"].map(ref => canvas.sample({ var: ref, format: "two_digits" }, 0, 0, {}))).toEqual(["10", "00"]);
  const part = rankedCard();
  expect(editor.layoutPreview([part], "other", false)).toBeUndefined();
  part.props.dyn.limit.bar_behind_label = true;
  const preview = await editor.layoutPreview([part], "other", false);
  const page = mount(part, ["l3-layout"]);
  const undo = paintLayoutCanvas(page.doc as unknown as Parameters<typeof paintLayoutCanvas>[0], [part], {}, undefined, undefined, preview);
  const css = page.doc.querySelector("[data-studio-layout-bars]")!.textContent;
  expect(css.match(/--lg-rank-bar:\d+%/g)).toEqual([38,27,18,11,6].map(n => "--lg-rank-bar:" + n + "%"));
  undo();
});

it.each([[100, 1], [101, 2], [102, 2], [109, 3]])("A40 Walk section %i supports three filled numbered circles independent of the funnel map", (id, current) => {
  const names = walk(100).find(n => n.props?.text?.startsWith("①"))!.props.text.split(/[①②③]/).slice(1).map((s: string) => s.trim());
  const part = { type: "InPageProgress", question_id: "progress", props: { current_step_from: "fixed", current, step_names: names } };
  const ui = open("part-in-page-progress", part);
  ui.change("style/look", "Filled circles");
  ui.change("style/labels", "Above the steps");
  ui.change("style/done-steps", "Number stays");
  const saved = ui.save().record;
  expect(saved.props.look).toBe("filled_circles");
  expect(validateSectionContent({ components: [...walk(id!), saved] }).errors).toEqual([]);
  open("part-in-page-progress", saved);
  const { host } = mount(saved, ["inpage-progress"]);
  expect(host.querySelector("li")!.style.flexDirection).toBe("column-reverse");
  expect(host.querySelectorAll("[data-lg-inpage-marker]").map(n => n.textContent)).toEqual(["1","2","3"]);
  expect(host.querySelectorAll("[data-lg-inpage-label]").map(n => n.textContent)).toEqual(names);
  expect(host.querySelectorAll("li").findIndex(n => n.hasAttribute("aria-current"))).toBe(current! - 1);
});

it("X2 A27 Walk 18 sets a separate end marker with no point markers or gradient", () => {
  const part = walk(107).find(n => n.props?.kind === "line")!;
  const ui = open("part-line-chart", part);
  ui.change("animation/a-dot-travels-along-the-line", true);
  ui.change("animation/running-value-label", true);
  ui.change("style/point-markers", "None");
  ui.change("style/end-marker-colour", "success");
  const saved = ui.save().record;
  expect(saved.props.dyn.chart).toEqual({ line_end_marker_colour: "success" });
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  expect(toPublicComponent(saved).dyn?.chart).toEqual(saved.props.dyn.chart);
  expect(open("part-line-chart", saved).field("style/end-marker-colour").querySelector("select")!.value).toBe("success");
  const page = mount(saved, charts, { [part.props.start.var]: 80, [part.props.end.var]: 65 });
  page.frame(700);
  const dot = page.host.querySelector("[data-lg-dyn-line-dot]")!;
  expect(dot.getAttribute("fill")).not.toBe("var(--lg-dyn-role-success)");
  page.frame(2000);
  expect(dot.getAttribute("fill")).toBe("var(--lg-dyn-role-success)");
  expect(page.host.querySelector("[data-lg-dyn-line-running]")!.hidden).toBe(true);
  saved.props.dyn.chart = { line_end_colour: "error", line_end_marker_colour: "own_48bb78" };
  const custom = mount(saved, charts, { [part.props.start.var]: 80, [part.props.end.var]: 65 });
  custom.frame(2000);
  expect(custom.host.querySelector("[data-lg-dyn-line-dot]")?.getAttribute("fill")).toBe("#48bb78");
  expect(custom.host.querySelectorAll("line").some(line => line.getAttribute("stroke") === "var(--lg-dyn-role-error)")).toBe(true);
});

it("Y2 A27 Walk 18 exposes an Off theme end marker without changing the theme or line", () => {
  const part = walk(107).find(n => n.props?.kind === "line")!;
  const ui = open("part-line-chart", part);
  const field = "style/end-marker-colour";
  expect(ui.field(field).querySelector("[data-insp-own]")?.hasAttribute("open")).toBe(true);
  const input = ui.field(field).querySelector("[data-insp-hex]")!;
  expect(input).toBeTruthy();
  input.value = "#2FA66A";
  input.fire("change");
  ui.change("animation/a-dot-travels-along-the-line", true);
  const saved = ui.save().record;
  expect(saved.props.dyn.chart).toEqual({ line_end_marker_colour: "own_2fa66a" });
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  const again = open("part-line-chart", saved);
  expect(again.field(field).querySelector("[data-insp-hex]")?.value).toBe("#2FA66A");
  const page = mount(saved, charts, { [part.props.start.var]: 80, [part.props.end.var]: 65 });
  page.frame(2000);
  expect(page.host.querySelector("[data-lg-dyn-line-dot]")?.getAttribute("fill")).toBe("#2fa66a");
  expect(again.field(field).querySelector("[data-insp-own]")?.hasAttribute("open")).toBe(true);
});
