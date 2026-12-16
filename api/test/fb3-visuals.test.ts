import { readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { visualsThemeGroup } from "../src/public/leadgen/dynamic/l6/theme-visuals";
import { projectCheckout, renderCheckoutSkeleton, renderPricedCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { dynComponents, packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { walkFit } from "./fixtures/prod-config-fixture/r7-render.json";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
ensureDynamicRegistered();
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; }, 120000);
afterAll(() => vi.unstubAllGlobals());

type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const sections: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
function fixture(id: number, type = "Visual") {
  const flat = (list: Part[]): Part[] => list.flatMap(part => [part, ...flat(part.children ?? [])]);
  return flat(JSON.parse(sections.find(s => s.id === id)!.content_json).components).find(n => n.type === type)!;
}

const editor = new Script(inspectorClientScript());
function inspect(node: Part, entry: string, quoteId: number | null = null) {
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { location, __LG_STUDIO_DYN__: { _groups: Object.create(null),
    group(key: string, impl: unknown) { this._groups[key] = impl; } },
    __LG_INSPECTOR__: undefined as unknown as {
      select(node: Part): void; collect(node: Part): { changed: boolean; record: Part };
      setColour(select: MiniNode, value: string): void;
    } };
  const context = createContext({ window, document, selectedNode: () => node, mediaSrc: mediaUrl, location,
    URLSearchParams, Event, fetch: async (url: string) => url === "/api/admin/leadgen/dyn/l1/variables?quote_id=16"
      ? Response.json({ answers: [], ready: [], settings: { calcs: [{ id: "raw", label: "Raw plan value" }], timers: [] } })
      : new Response("{}", { status: 404 }) });
  if (node.type === "Checkout") runInContext(dynInspectorGroups().find(g => g.key === "checkout")!.script, context);
  editor.runInContext(context);
  const client = window.__LG_INSPECTOR__;
  const initial = JSON.stringify(node);
  client.select(node);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  expect(JSON.stringify(node)).toBe(initial);
  function field(path: string) {
    const control = document.querySelector('[data-insp-control="' + entry + '/' + path + '"]');
    expect(control, path).toBeTruthy();
    return control!;
  }
  function change(input: MiniNode, v: string | boolean) {
    if (typeof v === "boolean") input.checked = v;
    else if (v.startsWith("own_")) client.setColour(input, v);
    else input.value = v;
    input.fire(input.tagName === "SELECT" || typeof v === "boolean" ? "change" : "input");
  }
  return { field, change,
    edit(path: string, value: string | boolean) {
      if (path === "style/number-size#size") {
        const size = field("style/number-size");
        if (!size.querySelector('[data-inline-key="size"]')) size.querySelector("[data-exact-custom]")!.click();
        return change(size.querySelector('[data-inline-key="size"]')!,value);
      }
      const f = field(path);
      const chip = f.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === value);
      if (chip) chip.click();
      else change(f.querySelector("input,select,textarea")!, value);
    },
    save() {
      const { record, changed } = client.collect(node);
      expect(changed).toBe(true);
      expect(JSON.stringify(node)).toBe(initial);
      expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
      const saved: Part = JSON.parse(JSON.stringify(record));
      inspect(saved, entry);
      return saved;
    },
  };
}

// Execute the projected packs used by Play, the editable canvas and the visitor with a deterministic frame clock.
function draw(node: Part, width: number, answers: Record<string, unknown> = {}, theme: Record<string, string> = {}) {
  const comp = toPublicComponent({ ...node });
  const section = { section_public_id: "s", components: [comp, ...[75, 76].map(id => toPublicComponent({ ...fixture(id, "NumberInputQuestion") }))] };
  const config = { sections: [section] } as unknown as LeadgenPublicConfig;
  const doc = miniDocument(`<html lang="en"><head></head><body><section data-lg-section-id="s">
    <div data-lg-dyn="Visual" data-lg-dyn-id="${comp.dyn_id}">${visualDef.renderServer!({ ...node })}</div></section></body></html>`);
  const screen = doc.querySelector("section")!, host = screen.children[0]!, root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? theme[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const events: string[] = [];
  Object.assign(host, { dispatchEvent: (event: Event) => events.push(event.type) });
  function element(name: string) {
    const el = doc.createElement(name);
    if (name === "div" && node.props.line?.callout) Object.assign(el, { offsetWidth: 116, offsetHeight: 30 });
    if (name === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: width - 40 }) });
    if (name === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
    return el;
  }
  const hooks = new Map<string, {
    boot(engine: object): void; renderComponent(c: unknown, h: MiniNode): boolean;
    screenEnter(i: number, s: object, el: MiniNode): void;
  }>();
  const runtime = { vars: (ref: string) => answers[ref], emit: vi.fn(), register: hooks.set.bind(hooks) };
  let now = 0, frameId = 0;
  const frames = new Map<number, (ms: number) => void>();
  const context = createContext({
    window: Object.assign(new EventTarget(), { __LG_DYN__: runtime }),
    document: { ...doc, createElement: element, createElementNS: (_ns: string, tag: string) => element(tag) },
    getComputedStyle: computed, CustomEvent, Date, performance: { now: () => now }, matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb: (ms: number) => void) => { frames.set(++frameId, cb); return frameId; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  for (const name of packsFor(config).first) {
    if (visualDef.packs.includes(name) || name === "r6-p10") runInContext(packs[name]!.js, context);
  }
  const visual = hooks.get(comp.dyn?.chart ? "r6-p10" : "l6")!;
  visual.boot({ config, answers: () => answers });
  expect(visual.renderComponent(comp, host)).toBe(true);
  const enter = () => visual.screenEnter(0, section, screen);
  enter();
  return { root, events, enter, at(ms: number) {
    now = ms;
    for (const [id, cb] of [...frames]) { frames.delete(id); cb(ms); }
  } };
}

it.each([
  [98, "P1.15", 22, "Black", 900, "0F1F3D", 450, "3,750", 900, "7,500"],
  [136, "P4.61", 40, "Bold", 700, "626262", 2850, "19%", 15000, "100%"],
] as const)("%i %s styles only the live ring number", (id, _gap, size, weight, numeric, colour, mid, sample, end, final) => {
  const node = fixture(id);
  if (id === 98) {
    node.props.ring.animation = "starts_full";
    Object.assign(node.props.fill, { mode: "value", seconds: 0.9 });
  }
  const ui = inspect(node, "part-ring-loader");
  ui.edit("style/number-size#size", String(size));
  ui.edit("style/number-weight", weight);
  ui.edit("style/number-colour", "own_" + colour);
  const saved = ui.save();
  for (const width of [390, 1280]) {
    const p = draw(saved, width);
    const count = p.root.querySelector("[data-lg-dyn-count]")!;
    const arc = p.root.querySelectorAll("circle")[1]!;
    expect(count.style).toMatchObject({ fontSize: size + "px", fontWeight: String(numeric) });
    expect(count.style.color!.toLowerCase()).toBe("#" + colour.toLowerCase());
    expect(arc.getAttribute("stroke")).not.toBe(count.style.color);
    expect(count.textContent).toBe(id === 98 ? "0" : "0%");
    expect(Number(arc.getAttribute("stroke-dashoffset")) === 0).toBe(id === 98);
    p.at(mid);
    expect(count.textContent).toBe(sample);
    p.at(end);
    expect(count.textContent).toBe(final);
  }
});

it("P1.65 holds a single running value below the chart until 3.2 seconds from entry, including re-entry", () => {
  const node = fixture(107);
  node.props.dyn = { motion: { start: "delay", delay_s: 0.8 } };
  Object.assign(node.props.line, { labels: "none", travelling_dot: true, running_value: true });
  const ui = inspect(node, "part-line-chart");
  ui.edit("style/running-value-position", "Below chart");
  ui.edit("style/running-value-size", "28");
  ui.edit("animation/hide-running-value-after", "3.2");
  const saved = ui.save();
  for (const width of [390, 1280]) {
    const p = draw(saved, width, { [node.props.start.var]: 80, [node.props.end.var]: 65 });
    for (const start of [0, 4000]) {
      if (start) { p.at(start); p.enter(); }
      const label = p.root.querySelector("[data-lg-dyn-line-running]")!;
      expect(p.root.querySelectorAll("[data-lg-dyn-line-running]")).toHaveLength(1);
      expect(p.root.querySelector("[data-lg-dyn-count]")?.hidden).toBe(true);
      expect(label.style.fontSize).toBe("28px");
      expect(label.style.position).not.toBe("absolute");
      p.at(start + 800);
      expect(label.textContent).toBe("80 kg");
      p.at(start + 1500);
      expect(parseInt(label.textContent)).toBeLessThan(80);
      expect(parseInt(label.textContent)).toBeGreaterThan(65);
      const stroke = p.root.querySelector("[pathLength]")!;
      p.at(start + 2600);
      expect(Number(stroke.getAttribute("stroke-dashoffset"))).toBeGreaterThan(0);
      p.at(start + 2800);
      expect(stroke.getAttribute("stroke-dashoffset")).toBe("0");
      expect(label.textContent).toBe("65 kg");
      p.at(start + 3199);
      expect(label.hidden).toBe(false);
      p.at(start + 3200);
      expect(label.hidden).toBe(true);
    }
  }
});

function projection(shape = "straight") {
  const node = fixture(126);
  Object.assign(node.props, { start: { num: 90 }, end: { num: 78 } });
  Object.assign(node.props.line, { shape, labels: "every", points: 4, point_labels: "bubble" });
  node.props.dyn = { chart: { line_start_colour: "own_DC4B4B", line_end_colour: "own_53BC84" } };
  return inspect(node, "part-line-chart");
}
it.each(["straight", "ease_out"])("P4.56 traces four exact weights with smooth joins and independent stops over %s", shape => {
  const ui = projection(shape);
  ui.edit("style/smooth-through-evenly-spaced-values", true);
  ui.edit("style/middle-colour", "own_ffca00");
  ui.edit("style/fill-start-colour", "own_ffdddd");
  ui.edit("style/fill-end-colour", "own_ddeedd");
  const saved = ui.save();
  for (const width of [390, 1280]) {
    const { root, at } = draw(saved, width);
    at(1000);
    const path = root.querySelector("[pathLength]")!;
    expect(path.getAttribute("stroke-dashoffset")).toBe("0");
    const curves = path.getAttribute("d")!.split(" C").slice(1);
    const ends = root.querySelectorAll("circle").slice(1).map(el => el.getAttribute("cx") + " " + el.getAttribute("cy"));
    expect(ends).toHaveLength(3);
    expect(curves.map(curve => curve.split(" ").slice(-2).join(" "))).toEqual(ends);
    expect(root.querySelectorAll("linearGradient").map(g => g.querySelectorAll("stop").map(s => s.getAttribute("stop-color")!.toLowerCase())))
      .toEqual([["#dc4b4b", "#ffca00", "#53bc84"], ["#ffdddd", "#ddeedd"]]);
    expect(root.querySelectorAll("text").slice(0, 4).map(t => t.textContent)).toEqual(["90", "86", "82", "78"]);
  }
});
it("P4.57 gives literal weights dark grey tags with one unit suffix each", () => {
  const ui = projection();
  ui.edit("content/point-unit", "kg");
  ui.edit("style/point-tag-colour", "own_464e57");
  const saved = ui.save();
  expect(saved.props.start).toEqual({ num: 90 });
  expect(saved.props.end).toEqual({ num: 78 });
  for (const width of [390, 1280]) {
    const { root } = draw(saved, width);
    const tags = root.querySelectorAll("[data-lg-dyn-line-point-bubble]");
    expect(tags.map(tag => tag.textContent)).toEqual(["90 kg", "86 kg", "82 kg", "78 kg"]);
    for (const tag of tags) expect(tag.querySelector("rect")!.getAttribute("fill")).toBe("#464e57");
  }
});
it.each([375, 390, 1280])("Walk-fit 47 keeps four spread month labels clear of the kg tags and end callout at %ipx", width => {
  const part = fixture(126);
  part.props = structuredClone(walkFit.line);
  const { root, at } = draw(part, width);
  at(2000);
  const ticks = root.querySelectorAll("text").filter(el => !el.closest("[data-lg-dyn-line-point-bubble]"));
  expect(ticks.map(el => el.textContent)).toEqual(["Dec", "Jan", "Feb", "Mar"]);
  const x = ticks.map(el => parseFloat(el.getAttribute("x")!));
  expect(x[0]).toBeLessThan(10);
  expect(x[3]).toBeGreaterThan(90);
  for (let i = 1; i < 4; i++) expect(x[i]! - x[i - 1]!).toBeGreaterThan(25);
  for (const tick of ticks) expect(tick.getAttribute("visibility")).not.toBe("hidden");
  const tags = root.querySelectorAll("[data-lg-dyn-line-point-bubble]").map(group => group.querySelector("rect")!);
  expect(tags).toHaveLength(4);
  const bottom = Math.max(...tags.map(tag => Number(tag.getAttribute("y")) + Number(tag.getAttribute("height"))));
  // Reserve the full text ascent and a gap, even when the callout pushes the last two tags down.
  expect(Number(ticks[3]!.getAttribute("y")) - bottom).toBeGreaterThanOrEqual(18);
});

it.each(["Dec\nJan\nFeb\nMar", "Dec, Jan, Feb, Mar"])("P4.58 anchors literal ticks %s to the points across dates, overriding the old weeks axis", ticks => {
  const ui = projection();
  ui.edit("content/fixed-bottom-labels", ticks);
  ui.edit("style/smooth-through-evenly-spaced-values", true);
  ui.edit("style/point-tag-colour", "own_464e57");
  ui.edit("content/point-unit", "kg");
  const saved = ui.save();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    for (const day of ["2026-12-12", "2027-08-01"]) {
      vi.setSystemTime(new Date(day));
      for (const width of [390, 1280]) {
        const { root } = draw(saved, width);
        const labels = root.querySelectorAll("text");
        expect(labels.slice(0, 4).map(t => t.textContent)).toEqual(["90 kg", "86 kg", "82 kg", "78 kg"]);
        expect(labels.slice(4).map(t => t.textContent)).toEqual(["Dec", "Jan", "Feb", "Mar"]);
        expect(labels.slice(4).map(t => t.getAttribute("x"))).toEqual(labels.slice(0, 4).map(t => t.getAttribute("x")));
      }
    }
  } finally { vi.useRealTimers(); }
});

it("P4.58 applies the length limit per label and keeps commas in multiline captions", () => {
  const labels = ["December forecast", "January forecast", "February forecast", "March forecast"];
  for (const separator of [", ", "\n"]) {
    const ui = projection();
    const expected = separator === "\n" ? labels.map(label => label + ", 2026") : labels;
    ui.edit("content/fixed-bottom-labels", expected.join(separator));
    const { root } = draw(ui.save(), 390);
    expect(root.querySelectorAll("text").slice(-4).map(t => t.textContent)).toEqual(expected);
  }
});

it.each([[115, 7.2], [88, 8.1]])("P2.09 applies both picks within the single loader in section %i over %f s", (id, duration) => {
  const node = fixture(id);
  node.props.fill.seconds = duration;
  if (id === 115) node.props.bars.value_position = "end_row";
  else delete node.props.bars.value_position;
  const ui = inspect(node, "part-bars-chart");
  ui.edit("style/gradient-inside-each-bar", true);
  const ends = ui.field("style/first-last").querySelectorAll("select");
  ui.change(ends[0]!, "own_369FFF");
  ui.change(ends[1]!, "own_48BC78");
  const saved = ui.save();
  for (const width of [390, 1280]) {
    const p = draw(saved, width);
    const chart = p.root.querySelector("[data-lg-dyn-bars]")!;
    expect(chart.children).toHaveLength(1);
    const track = chart.children[0]!.children[1]!;
    const bar = track.children[0]!;
    expect(track.style.marginInlineEnd).toBeUndefined();
    expect(bar.style.backgroundImage!.toLowerCase()).toBe("linear-gradient(to right, #369fff, #48bc78)");
    p.at(duration * 500);
    expect(bar.style.width).toBe("50%");
    p.at(duration * 1000);
    expect(bar.style.width).toBe("100%");
    expect(p.events.filter(e => e.includes("finished"))).toHaveLength(1);
  }
});

it("P2.09 also gradients a Loading steps bar without changing its ring or tick ink", () => {
  const source = fixture(115);
  const node = { type: "LoadingSteps", question_id: source.question_id, props: {
    steps: [source.props.fill.messages[0]], fill: { seconds: 7.2 } }, design_overrides: { featureColor: "own_369fff" } };
  const ui = inspect(node, "part-loading-steps");
  ui.edit("style/bar-end-colour", "own_48bc78");
  const saved = ui.save();
  const render = dynComponents().find(d => d.type === "LoadingSteps")!.renderServer!;
  expect(render({ ...saved })).toContain("linear-gradient(to right, var(--lg-step-success), #48bc78)");
  expect(render({ ...saved, props: { ...saved.props, look: "ring" } })).not.toContain("#48bc78");
});

it("P2.11 exposes the shared Highlight swatch without disturbing BMI thresholds or the calculated marker", () => {
  const node = fixture(116);
  const ui = inspect(node, "part-scale");
  const select = ui.field("content/zones-2-to-6").querySelector('[aria-label="Colour 1"]')!;
  const option = select.querySelectorAll("option").find(item => item.textContent === "Highlight");
  expect(option).toBeDefined();
  ui.change(select, option!.value);
  const saved = ui.save();
  expect(saved.props.scale.zones).toEqual(node.props.scale.zones.map((z: object, i: number) => i ? z : { ...z, tone: "highlight" }));
  expect(saved.props.start).toEqual({ var: "calc:c1" });
  const colours = { highlight: "#369fff", good: "#47da80", mid: "#ffbf00", bad: "#ff7070" };
  const theme = visualsThemeGroup.cssVars!(colours);
  for (const width of [390, 1280]) {
    const { root, at } = draw(saved, width, { "calc:c1": 27.7 }, theme);
    at(1000);
    const paint = root.querySelector("[data-lg-dyn-scale-bar]")!.style.backgroundImage!;
    for (const colour of Object.values(colours)) expect(paint).toContain(colour);
    expect(parseFloat(root.querySelector("[data-lg-dyn-scale-marker]")!.style.left!)).toBeCloseTo(50.8);
  }
});

it.each([[101, "Below"], [102, "Above"]] as const)("P2.67 renders the single checkout in section %i with skip %s", (id, position) => {
  const ui = inspect(fixture(id, "Checkout"), "part-addon-offer");
  ui.edit("style/button-colour", "own_369fff");
  ui.edit("style/button-width", "350");
  ui.edit("style/button-height", "62");
  ui.edit("style/button-corners", "Pill");
  ui.edit("style/skip-position", position);
  ui.edit("style/skip-size", "11");
  ui.edit("style/skip-colour", "own_9396a6");
  ui.edit("content/button-text", "ADD TO MY PLAN");
  const saved = ui.save();
  const { props } = projectCheckout({ ...saved });
  for (const html of [renderCheckoutSkeleton({ ...saved }), renderPricedCheckout(props, {
    products: [{ key: props.products![0]!, price: "$24", name: "Product", total: "$24" }], picked: props.products![0]!, version: "A",
  })]) {
    const actions = miniDocument(html).querySelectorAll("[data-l9-add],[data-l9-skip]");
    expect(actions).toHaveLength(2);
    const [add, skip] = position === "Above" ? actions.reverse() : actions;
    expect(add!.hasAttribute("data-l9-add")).toBe(true);
    expect(add!.textContent).toBe("ADD TO MY PLAN");
    expect(add!.getAttribute("style")).toContain("350px");
    expect(add!.getAttribute("style")).toContain("62px");
    expect(add!.getAttribute("style")).toContain("#369fff");
    expect(skip!.getAttribute("style")).toContain("11px");
    expect(skip!.getAttribute("style")).toContain("#9396a6");
    expect(skip!.getAttribute("style")).toContain("underline");
  }
});

it("P3.20 saves optional accepted multipliers and the raw plan value on the final add-on", () => {
  for (const id of [101, 102]) {
    const ui = inspect(fixture(id, "Checkout"), "part-addon-offer");
    ui.edit("action/value-multiplier-if-bought", id === 101 ? "1.2" : "1.08");
    if (id === 102) ui.change(ui.field("action/finalize-here-from-raw-plan-value").querySelector("input")!, "43.13");
    const saved = ui.save();
    const { props } = projectCheckout({ ...saved });
    expect(props).toMatchObject({ value_multiplier: id === 101 ? 1.2 : 1.08, ...(id === 102 && { final_value_base: { num: 43.13 } }) });
  }
});

class Element extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  lgShow?: (visible: boolean) => void;
  onclick?: () => void;
  get isConnected(): boolean { return !!this.closest("body"); }
}

// Real Walk 39 → 41 → 42. Only the provider and the network are replaced. L9 delivers
// the same receipts on inline and return paths and publishes through the real guards.
async function checkout(provider: string, base: number | undefined, enabled = true, storage = new Map<string, string>()) {
  const nodes = [89, 101, 102].map(id => fixture(id, "Checkout"));
  const products = ["4_week", ...nodes[1]!.props.products, ...nodes[2]!.props.products].map((key, i) =>
    ({ key, name: key, id: "item" + i, addon: !!i, regular_cents: 2500, kind: "one_time", interval: { unit: "once", count: 1 } }));
  const offer = { offer: { id: "sample", name: "Sample", mode: "test", provider, wallets: {} },
    products, price_lists: [], currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, applied: {}, arm: "fixed", ticket: "sample" };
  if (enabled) {
    nodes[1]!.props.value_multiplier = 1.2;
    Object.assign(nodes[2]!.props, { value_multiplier: 1.08, final_value_base: { var: "calc:raw" } });
  }
  nodes[1]!.props.addon_look = { button_width_px: 350, button_height_px: 62, button_colour: "own_369fff", button_pill: true };
  nodes[2]!.props.addon_look = { skip_position: "above", skip_size_px: 11, skip_colour: "own_9396a6" };
  const doc = miniDocument('<html><head></head><body><script id="lg-config"></script></body></html>');
  Object.assign(doc, { cookie: "", referrer: "" });
  doc.createElement = tag => new Element(tag);
  const elements: Element[] = [];
  const screens = nodes.map((node, i) => {
    const component = toPublicComponent({ ...node });
    const section = new Element("section");
    section.dataset.lgSection = "";
    section.dataset.lgIndex = String(i);
    section.hidden = i !== 0;
    doc.body!.appendChild(section);
    const host = new Element("div");
    host.dataset.lgDyn = "Checkout";
    host.dataset.lgDynId = component.dyn_id!;
    section.appendChild(host);
    elements.push(section);
    return { section_public_id: "s" + i, section_index: i, components: [component] };
  });
  const final = "ready:final_predicted_value";
  const posts: { values: Record<string, unknown>; envelope: { moment: string } }[] = [];
  // A separate opt-in event plan can pick the value on either final decision.
  const cell = (k: string) => ({ c: "s", k, v: [final], r: { screens: ["s2"], how_often: "session" } });
  const m = { addon_accepted: [cell("accepted")], addon_declined: [cell("declined")] };
  const config = { sections: screens, quote_id: "walk", variant_label: "A", funnel_variant_id: "a",
    ...(enabled && { dyn: { quote: { connectors: { m } } } }) };
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const sessionStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, value: string) => storage.set(k, value),
    removeItem: (k: string) => storage.delete(k) };
  const events: { name: string; props: Record<string, unknown> }[] = [];
  const changes: unknown[] = [];
  const location = new URL("https://example.invalid/");
  const page = Object.assign(new EventTarget(), { location, crypto, sessionStorage, setTimeout, clearTimeout,
    [DYN_READY_GLOBAL]: {} as Record<string, unknown>, __LG_DYN__: undefined as any });
  page.addEventListener(EVENT_DYN_VARS, event => {
    if ((event as CustomEvent).detail.ids.includes(final)) changes.push(page[DYN_READY_GLOBAL][final]);
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("CSS", { escape: String });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = page.__LG_DYN__;
  const mounts: { req: Record<string, string>; cb: { success(receipt: object): void; fail(reason: string): void } }[] = [];
  runtime.payment = { mount: (_el: Element, req: any, cb: any) => mounts.push({ req, cb }) };
  runtime.emit = (name: string, props: Record<string, unknown>) => {
    events.push({ name, props });
    page.dispatchEvent(new CustomEvent(name, { detail: props }));
  };
  runtime.vars = (ref: string) => ref === "calc:raw" ? base : page[DYN_READY_GLOBAL][ref];
  const context = createContext({ window: page, document: doc, location, URL, URLSearchParams, crypto, CustomEvent, Date, setTimeout, clearTimeout,
    sessionStorage, dispatchEvent: page.dispatchEvent.bind(page), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    fetch: async (url: string, init?: { body: string }) => {
      if (url !== "/lg/dyn/events") return Response.json(offer);
      posts.push(JSON.parse(init!.body));
      return Response.json({});
    } });
  const names = dynComponents().find(comp => comp.type === "Checkout")!.packs;
  for (const name of names.filter(n => n.startsWith("l9"))) runInContext(packs[name]!.js, context);
  runInContext(packs.l11!.js, context);
  let current = 0;
  function goTo(index: number) {
    const old = elements[current]!;
    current = index;
    old.lgShow!(false);
    old.hidden = true;
    if (elements[index]) {
      elements[index]!.lgShow!(true);
      elements[index]!.hidden = false;
    }
  }
  runtime.c("boot", { config, answers: () => ({}), sectionEl: (i: number) => elements[i],
    current: () => current, goTo, next: () => goTo(current + 1) });
  await new Promise<void>(resolve => setImmediate(resolve));
  const latest = () => mounts.at(-1)!;
  const click = (action: string) => (elements[current]!.querySelector("[data-l9-" + action + "]") as Element).onclick!();
  return { changes, events, mounts, elements, latest, click, runtime, goTo, storage, posts, ready: page[DYN_READY_GLOBAL], final,
    changeRaw(n: number) { base = n; },
    receipt: (transactionId: string) => ({ transactionId, amount: 25, currency: "USD", provider, predictedValue: 43 }),
  };
}

it.each(["stripe", "paypro"])("P3.20 and P2.67 %s: one charge button, four combinations, retries and a single final value", async provider => {
  for (const coaching of [false, true]) for (const unlock of [false, true]) {
    const v = await checkout(provider, 43.13);
    const plan = v.latest().cb;
    plan.success(v.receipt("plan"));
    plan.success(v.receipt("plan"));
    v.changeRaw(100); // Later answers and the add-on receipt must not replace the plan snapshot.
    expect(v.events.filter(e => e.name === "purchase").map(e => e.props.predicted_value)).toEqual([43]);
    for (const [index, accept] of [[1, coaching], [2, unlock]] as const) {
      const actions = v.elements[index]!.querySelectorAll("[data-l9-add],[data-l9-skip]");
      expect(actions).toHaveLength(2);
      expect(actions[index - 1]!.hasAttribute("data-l9-add")).toBe(true);
      if (index === 1) {
        expect(actions[0]!.getAttribute("style")).toContain("width:min(100%,350px)");
        expect(actions[0]!.getAttribute("style")).toContain("height:62px");
        expect(actions[0]!.getAttribute("style")).toContain("border-radius:999px");
      } else {
        expect(actions[0]!.getAttribute("style")).toContain("font-size:11px");
        expect(actions[0]!.getAttribute("style")).toContain("text-decoration:underline");
      }
      expect(v.changes).toEqual([]);
      if (!accept) { v.click("skip"); continue; }
      const before = v.mounts.length;
      v.click("add");
      v.click("add");
      expect(v.mounts).toHaveLength(before + 1);
      v.latest().cb.fail("technical");
      expect(v.changes).toEqual([]);
      v.click("add");
      const { req, cb } = v.latest();
      const receipt = { ...v.receipt("add" + index), offerId: req.offerId, planId: req.planId, mode: "one_tap" };
      if (provider === "paypro") {
        v.runtime.actions.purchase_returned(receipt);
        v.runtime.actions.purchase_returned(receipt);
      } else {
        cb.success(receipt);
        cb.success(receipt);
      }
    }
    const expected = Math.round(43.13 * (coaching ? 1.2 : 1) * (unlock ? 1.08 : 1));
    expect(v.changes).toEqual([expected]);
    expect(v.ready[v.final]).toBe(expected);
    expect(v.posts.map(post => [post.envelope.moment, post.values[v.final]])).toEqual([
      [unlock ? "addon_accepted" : "addon_declined", expected],
    ]);
    expect(v.events.filter(e => e.name === "purchase" && e.props.purchase_kind === "plan")).toHaveLength(1);
    expect(v.events.filter(e => e.name === "addon_accepted")).toHaveLength(Number(coaching) + Number(unlock));
    expect(v.events.filter(e => e.name === "purchase")).toHaveLength(1 + Number(coaching) + Number(unlock));
  }
});
it.each([[12, 16], [3, 15], [130, 150], [43.49, 56], [42.4, 55], [undefined, undefined]] as const)(
  "P3.20 multiplies raw %s before clamp and rounding, without guessing an unavailable value", async (raw, expected) => {
    const v = await checkout("stripe", raw);
    v.latest().cb.success(v.receipt("plan"));
    for (const tx of ["first", "last"]) {
      v.click("add");
      v.latest().cb.success(v.receipt(tx));
    }
    expect(v.changes).toEqual(expected === undefined ? [] : [expected]);
  });
it("P3.20 keeps legacy checkouts and abandoned journeys free of a final metric", async () => {
  for (const enabled of [false, true]) {
    const v = await checkout("stripe", 43, enabled);
    v.latest().cb.success(v.receipt("plan"));
    v.click("skip");
    if (!enabled) v.click("skip");
    expect(v.changes).toEqual([]);
  }
});

it("P3.20 restores the base and accepted factors across reload without announcing the final value twice", async () => {
  const first = await checkout("stripe", 42.4);
  first.latest().cb.success(first.receipt("plan"));
  first.click("add");
  first.latest().cb.success(first.receipt("coaching"));
  const last = await checkout("stripe", 100, true, first.storage);
  last.goTo(2);
  last.click("add");
  last.latest().cb.success(last.receipt("unlock"));
  expect(last.changes).toEqual([55]);
  const done = await checkout("stripe", 100, true, first.storage);
  expect(done.changes).toEqual([]);
  expect(done.posts).toEqual([]);
  expect(done.ready[done.final]).toBe(55);
  expect(done.events.filter(e => e.name === "purchase")).toEqual([]);
});

it("discards invalid settings before they reach a public chart or a payment control", () => {
  const ring = fixture(98);
  ring.props.dyn = { chart: { number_weight: 600, number_px: -1, number_colour: "bad-css", point_unit: "kg" } };
  expect(validateSectionContent({ components: [ring] }).errors.length).toBeGreaterThan(0);
  expect(toPublicComponent({ ...ring }).dyn?.chart).toBeUndefined();
  const addon = fixture(101, "Checkout");
  Object.assign(addon.props, { value_multiplier: -1, final_value_base: { var: "bogus" },
    addon_look: { button_width_px: 0, skip_colour: "bad-css", skip_position: "after" } });
  expect(validateSectionContent({ components: [addon] }).errors.length).toBeGreaterThan(0);
  const { props } = projectCheckout({ ...addon });
  expect(props.value_multiplier).toBeUndefined();
  expect(props.final_value_base).toBeUndefined();
  expect(props.addon_look).toBeUndefined();
});

it("P3.20 leaves payment and skip available when a raw value cannot be read", async () => {
  const v = await checkout("stripe", 43);
  const read = v.runtime.vars;
  v.runtime.vars = (ref: string) => {
    if (ref === "calc:raw") throw new Error("Calculation unavailable");
    return read(ref);
  };
  v.latest().cb.success(v.receipt("plan"));
  v.click("skip");
  v.click("skip");
  expect(v.changes).toEqual([]);
  expect(v.events.filter(e => e.name === "purchase")).toHaveLength(1);
});

it("clears the last ring size and final amount without leaving stored defaults behind", () => {
  const ring = fixture(98);
  const addSize = inspect(ring, "part-ring-loader");
  addSize.edit("style/number-size#size", "22");
  const clearSize = inspect(addSize.save(), "part-ring-loader");
  clearSize.edit("style/number-size#size", "");
  expect(clearSize.save()).toEqual(ring);
  const addon = fixture(102, "Checkout");
  const addBase = inspect(addon, "part-addon-offer");
  const path = "action/finalize-here-from-raw-plan-value";
  addBase.change(addBase.field(path).querySelector("input")!, "42.4");
  const clearBase = inspect(addBase.save(), "part-addon-offer");
  clearBase.change(clearBase.field(path).querySelector("input")!, "");
  expect(clearBase.save()).toEqual(addon);
});

it("P3.20 picks a calculation on the last add-on using the quote value list", async () => {
  const ui = inspect(fixture(102, "Checkout"), "part-addon-offer", 16);
  await new Promise<void>(resolve => setImmediate(resolve));
  const picker = ui.field("action/finalize-here-from-raw-plan-value").querySelector("select")!;
  expect(picker.querySelectorAll("option").map(option => option.textContent)).toContain("Raw plan value");
  ui.change(picker, "calc:raw");
  const saved = ui.save();
  expect(projectCheckout({ ...saved }).props.final_value_base).toEqual({ var: "calc:raw" });
});

it("P4.57 and P4.58 resolve explicit + Value chips in chart text fields", () => {
  const node = fixture(126);
  Object.assign(node.props, { start: { num: 90 }, end: { num: 78 } });
  Object.assign(node.props.line, { labels: "every", points: 4 });
  node.props.dyn = {
    chart: { smooth_values: true, point_unit: "{{v:s1}}", fixed_labels: "Dec\nJan\nFeb\n{{v:s2}}" },
    vars: { spans: { s1: { var: "calc:unit" }, s2: { var: "calc:month" } } },
  };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { root } = draw(node, 390, { "calc:unit": "kg", "calc:month": "Mar" });
  expect(root.querySelectorAll("text").map(t => t.textContent)).toEqual([
    "90 kg", "86 kg", "82 kg", "78 kg", "Dec", "Jan", "Feb", "Mar",
  ]);
});
