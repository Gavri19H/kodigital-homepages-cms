import { readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
const rows: { id: number; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
type Node = LeadgenComponentNode & { props: Record<string, any> };
function part(id: number, ...path: number[]): Node {
  const { components } = JSON.parse(rows.find(r => r.id === id)!.content_json);
  return path.slice(1).reduce<Node>((node, i) => node.children![i] as Node, components[path[0]!]);
}
const design = getFunnelDesign();
const ctx = { headline_text: "", subheadline_text: null, picture_branding: null };
const bindings: Record<string, Binding> = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
let client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function change(node: Node, edits: Record<string, unknown>): Node {
  const state = load(node, { live: true });
  const values = new Map<string, unknown>();
  const unexpected = () => { throw Error("Unexpected read"); };
  expect(collect(state, bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });
  for (const [suffix, value] of Object.entries(edits)) {
    const id = entryForNode(node) + "/" + (suffix.includes("/") ? suffix : "style/" + suffix);
    expect(bindings[id], id).toMatchObject({ kind: "scalar" });
    values.set(id, value);
    touch(state, id);
  }
  const result = collect(state, bindings, id => values.get(id), unexpected);
  return JSON.parse(JSON.stringify(result.record));
}

function open(node: Node) {
  const entry = entryForNode(node)!;
  const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
  const api = client.runInNewContext({ document, window: { addEventListener() {} }, selectedNode: () => node, Event, URL,
    MutationObserver: class { observe() {} }, fetch: async () => Response.json({ items: [], choices: {}, groups: [] }) });
  api.select(node);
  const save = () => api.collect(node);
  expect(save()).toEqual({ changed: false, record: node });
  const field = (id: string) => document.querySelector('[data-insp-control="' + entry + '/' + id + '"]')!;
  const pick = (id: string, value: string) => field(id).querySelector('[data-insp-option="' + value + '"]')!.click();
  function input(id: string, value: string) {
    const el = field(id).querySelector("input")!;
    el.value = value;
    el.fire("input");
    el.fire("change");
  }
  return { field, pick, input, document, record: (): Node => JSON.parse(JSON.stringify(save().record)) };
}

function check(node: Node) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  return toPublicComponent(node);
}
function render(node: Node) {
  check(node);
  const html = renderSectionComponents([node], design, ctx);
  const canvas = studioCanvasDocument({ components: [node] }, design, ctx);
  return { html, canvas };
}
function both(node: Node, ...css: string[]) {
  const { html, canvas } = render(node);
  for (const text of css) {
    expect(html).toContain(text);
    expect(canvas).toContain(text);
  }
}
function solid(node: Node, colour: string): Node {
  return { ...node, props: { ...node.props, dyn: { ...node.props?.dyn, card_colour: { colour, strength: "solid" } } } };
}

it("P1.09 · exact picture corners survive the full-width 220px crop and can be cleared", () => {
  const original = { ...part(86, 1), design_overrides: { size: { width: "full", height: { custom_px: 220 } } } } as Node;
  const node = change(original, { "corner-radius": 24 });
  both(node, "border-radius:24px", "height:220px", "width:100%");
  expect(change(node, { "corner-radius": "" })).toEqual(original);
});

it("P1.19 · local gradient and downward entrance keep the reward overlap and 1.5 second delay", () => {
  const reward = solid(part(98, 5), "own_0F1F3D");
  const ui = open(reward);
  ui.pick("animation/how-it-appears", "Fade down");
  ui.input("animation/extra-wait-before-it-starts", "1.5");
  const node = change(ui.record(), { "gradient-end-colour": "own_20385B", "exact-width": 150, "exact-height": 60 });
  expect(node.props.dyn.pull_up).toEqual(reward.props.dyn.pull_up);
  expect(check(node).dyn?.motion).toEqual({ enter: "fade_down", start: "delay", delay_s: 1.5 });
  both(node, "linear-gradient(180deg,#0F1F3D,#20385B)", "width:150px", "height:60px");
});

it("P1.22 · helper Light is 300 and Regular stays 400", () => {
  const node = change(part(91, 2), { weight: "Light", "exact-size": 14 });
  both(node, "font-size:14px", "font-weight:300");
  both(change(node, { weight: "Regular" }), "font-weight:400");
});

it("P1.55 · independent orange outline survives a pale card fill", () => {
  const goal = solid(part(75, 4), "own_FFF8F0");
  const node = change(goal, { "border-colour": "own_FF9000" });
  both(node, "background:#FFF8F0", "border:1px solid #FF9000");
  expect(change(node, { "border-colour": "Automatic" })).toEqual(goal);
});

it("P2.64-edge · a gift card's six pixel yellow edge is only on the left", () => {
  const card = { ...part(75, 4), children: [part(101, 11), part(101, 12), part(101, 13)] };
  const node = change(solid(card, "own_F3F4F6"), { "border-colour": "own_F5C518", "border-edge": "Left", "border-width": 6 });
  both(node, "background:#F3F4F6", "border:0;border-left:6px solid #F5C518");
});

it("P2.07 · five local colours follow the tapped ranks without setting chart palette roles", () => {
  const original = part(114, 4, 1);
  const colours = ["E8604A", "D48A4A", "B8962E", "5A6AAE", "1E8C6E"];
  const node = change(original, Object.fromEntries(colours.map((hex, i) =>
    ["content/settings-for-the-chosen-way/rank-" + (i + 1) + "-colour", "own_" + hex])));
  const limit = check(node).dyn?.limit as any;
  expect(Object.values(limit.rank_colours)).toEqual(colours.map(hex => "own_" + hex));
  expect(limit.tap_rows).toEqual(original.props.dyn.limit.tap_rows);
  const doc = miniDocument("<head></head><body>" + render(node).html + "</body>");
  const undo = paintLayoutCanvas(doc as any, [node], { [limit.tap_order]: Object.values(limit.tap_rows).reverse() });
  for (const hex of colours) expect(doc.head!.textContent).toContain("#" + hex);
  expect(doc.head!.textContent).not.toContain("--lg-dyn-visuals-");
  undo();
});

it("P2.16 · Stage tabs have their own track, outline and a flush card for the picture", () => {
  const deck = part(92, 2);
  const node = change(deck, { "tab-track-colour": "own_F0F0F0", "tab-track-border": "None" });
  expect(check(node).dyn?.show_as).toMatchObject({ nav: "tabs", tab_track_colour: "own_F0F0F0", tab_border: "none" });
  both(change(deck.children![0] as Node, { "inner-space": "None" }), "padding:0");
});

it.each([0, 1, 2, 3])("P2.20 · age branch %i keeps its photos and value spans with 380px overlays and fixed chips", i => {
  const original = part(112, 2, i);
  const node = change(original, { "exact-height": 380, "label-size": 11, "label-weight": "Bold",
    "caption-size": 36, "caption-weight": "Extra bold", "overlay-colour": "own_FFFFFF", "chip-position": "Bottom row" });
  const before = original.props.dyn.compare;
  expect(check(node).dyn?.compare).toMatchObject({ ...before, height_px: 380, label_size_px: 11, label_weight: "bold",
    caption_size_px: 36, caption_weight: "extra_bold", overlay_colour: "own_FFFFFF", chip_position: "bottom" });
  expect(node.conditional).toEqual(original.conditional);
});

it("P2.42 · cumulative dashes and 32px rise preserve the 0.4 / 1.6 / 0.7 slide timing", () => {
  const node = change(part(110, 1), { "move-between-slides-with": "Progress dashes", "animation/slide-change": "Fade",
    "animation/wait-before-the-first-slide": 0.4, "animation/fade-rise": 32 });
  node.props.dyn.show_as.transition_s = 0.7;
  expect(check(node).dyn?.show_as).toMatchObject({ autoplay_s: 1.6, transition_s: 0.7, start_s: 0.4,
    transition: "fade", fade_rise_px: 32, nav: "dashes" });
});

it.each([["P2.50", 82, 1, 4], ["P2.50", 82, 10], ["P2.50", 82, 29], ["P2.77", 103, 12]] as const)(
  "%s · two-second pulse preserves the action on %i part %i", async (_, id, i, child?: number) => {
    const button = part(id, i, ...(child === undefined ? [] : [child]));
    const ui = open(button);
    ui.pick("animation/keeps-drawing-attention", "Pulse");
    await Promise.resolve();
    expect(ui.field("animation/pulse-period").hidden).toBe(false);
    ui.input("animation/pulse-period", "2");
    const saved = ui.record();
    expect(check(saved).dyn?.motion).toMatchObject({ loop: "pulse", pulse_s: 2 });
    expect(saved.props.dyn.button_action).toEqual(button.props.dyn?.button_action);
    const reloaded = open(saved);
    expect(reloaded.field("animation/pulse-period").querySelector("input")!.value).toBe("2");
    reloaded.pick("animation/keeps-drawing-attention", "No");
    await Promise.resolve();
    expect(reloaded.field("animation/pulse-period").hidden).toBe(true);
    expect(reloaded.record().props.dyn?.motion?.pulse_s).toBeUndefined();
  });

it("P2.54 · the FAQ titles can be exactly 15px Regular", () => {
  const node = change(part(82, 37), { "exact-title-size": 15, "title-weight": "Regular" });
  both(node, "--lg-fold-title-size:15px", "--lg-fold-title-weight:400");
});

// The snapshot stores these quotes as Text children. Add native Reviews with the same texts on a copy.
function reviews(): Node {
  const source = part(136, 4);
  return { type: "Reviews", question_id: source.question_id, props: {
    layout: "carousel", card: "outline", fields: ["stars", "text", "name"], name_place: "above_photo",
    reviews: source.children!.slice(0, 3).map((n, i) => ({ name: "Reviewer " + (i + 1), stars: 5, text: n.props!.text })),
  } } as unknown as Node;
}
it("P2.54 / P4.64 · each native review can show five unboxed yellow stars beside the name", () => {
  const node = change(reviews(), { "style/more-style/star-colour": "own_F5C518", "style/more-style/star-style": "Unboxed",
    "style/more-style/star-position": "Beside name" });
  const { html, canvas } = render(node);
  for (const source of [html, canvas]) {
    const cards = parseHtml(source).querySelectorAll("[data-lg-review-card]");
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      const line = card.querySelector("figcaption")!;
      expect(line.querySelector("[data-lg-review-name]")).toBeTruthy();
      expect(line.querySelectorAll("[data-lg-rating-star]")).toHaveLength(5);
      expect(line.querySelectorAll('path[fill="#F5C518"]')).toHaveLength(5);
    }
  }
});

it("P4.63-phase · a peeking review carousel retains independent wait, change and four-second cadence", () => {
  const ui = open(reviews());
  ui.document.querySelector('[data-r6-deck-slides="on"]')!.click();
  ui.pick("animation/more-motion/slide-change", "Fade");
  ui.input("animation/more-motion/slide-change-takes", "0.7");
  ui.input("animation/more-motion/wait-before-the-first-slide", "0.4");
  const saved = ui.record();
  expect(check(saved).dyn?.show_as).toMatchObject({ peek: true, start_s: 0.4, autoplay_s: 4, transition: "fade", transition_s: 0.7 });
  open(saved);
});

it("P4.14 · plain dark links keep all three destinations on legal text and legal notes", () => {
  const original = part(119, 4);
  const note = { type: "LegalNote", question_id: original.question_id, props: { html: original.props.text,
    dyn: { legal: { links: [{ label: "Privacy Policy", to: "site_page", url: "https://example.org/privacy" }] } } } } as Node;
  for (const source of [original, note]) {
    const node = change(source, { "text-colour": "own_9396A6", "link-colour": "own_282828", "link-decoration": "None" });
    expect(check(node).dyn?.legal).toMatchObject({ link_colour: "own_282828", decoration: "none" });
    const canvas = parseHtml(render(node).canvas);
    expect(canvas.querySelectorAll(".lg-legal-link").map(el => el.textContent)).toEqual(
      source.type === "TextBlock" ? ["Terms of Use", "Privacy Policy", "Refund Policy"] : ["Privacy Policy"]);
    expect(check(node).dyn?.linked_words).toEqual(source.props.dyn.linked_words);
    expect(node.props.dyn.linked_words).toEqual(source.props.dyn.linked_words);
    expect(node.props.dyn.legal.links).toEqual(source.props.dyn.legal?.links);
    both(node, "--lg-legal-link-colour:#282828", 'data-legal-decoration="none"', "text-decoration:none");
  }
});

it("P4.53 · one bold underline highlights a phrase while preserving Body and the surrounding text", () => {
  const phrase = "78 kg by Mar 01, 2027";
  const node = part(136, 3);
  node.props.text = "Reach " + phrase;
  const ui = open(node);
  const text = ui.field("content/text").querySelector("textarea")!;
  Object.assign(text, { selectionStart: 6, selectionEnd: node.props.text.length });
  ui.document.querySelector("[data-p06-highlight-how]")!.value = "bold_underlined";
  ui.document.querySelector("[data-p06-highlight-add]")!.click();
  const saved = ui.record();
  expect(saved.props.role).toBe("body");
  const { html, canvas } = render(saved);
  for (const content of [html, canvas]) {
    expect(content).toContain("Reach <strong><u>" + phrase + "</u></strong>");
    expect(content.match(/<u[ >][^<]*78 kg by Mar 01, 2027<\/u>/g)).toHaveLength(1);
  }
  expect(open(saved).document.querySelector("[data-p06-row-how]")!.value).toBe("bold_underlined");
});

// Execute the same hashed packs that Play and the visitor load. Only layout
// measurements and browser APIs missing from the test DOM are supplied here.
afterEach(() => vi.useRealTimers());
function visit(node: Node, packs: string[], answers: Record<string, unknown> = {}, width = 350, reduced = false) {
  vi.useFakeTimers();
  const html = renderComponent(node, design);
  const doc = miniDocument("<html><head></head><body><section data-lg-section>" + html + "</section></body></html>");
  const screen = doc.querySelector("section")!, host = screen.children[0]!;
  expect(host.getAttribute("data-question-id") || host.getAttribute("data-lg-dyn-id"), html.slice(0, 120)).toBe(node.question_id);
  // Model the engine visibility pass for the five tapped goals, with the
  // independent age and lifestyle branches hidden on this copy of screen 24.
  const tapRows = node.props.dyn?.limit?.tap_rows;
  if (tapRows) for (const child of node.children!) {
    if (!(child.question_id in tapRows)) host.querySelector('[data-question-id="' + child.question_id + '"]')!.hidden = true;
  }
  const hooks: Record<string, any>[] = [];
  const animations = vi.fn();
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id"), set: (id: string) => el.setAttribute("id", id) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
    });
    Object.assign(el.style, {
      setProperty(k: string, v: string) { el.style[k] = v; },
      removeProperty(k: string) { delete el.style[k]; },
      getPropertyValue(k: string) { return el.style[k] || ""; },
    });
    return Object.assign(el, {
      dataset: new Proxy({}, {
        set: (_, key: string, value) => { el.setAttribute(attr(key), String(value)); return true; },
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
      }),
      animate: animations, dispatchEvent: () => true, contains: (child: MiniNode) => el.all().includes(child),
      toggleAttribute(k: string, on = !el.hasAttribute(k)) { if (on) el.setAttribute(k, ""); else el.removeAttribute(k); return on; },
      insertBefore(child: MiniNode, before: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(before), 0, child);
        child.parentNode = el;
        return child;
      },
      scrollLeft: 0, scrollTo({ left }: { left: number }) { this.scrollLeft = left; },
      getBoundingClientRect() {
        const parent = el.parentNode;
        const left = parent?.hasAttribute("data-lg-slide-track")
          ? parent.children.indexOf(el) * width * 0.87 - (parent as any).scrollLeft : 0;
        return { left, right: left + width, width };
      },
    });
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  const sandbox = createContext({
    document: { ...doc, documentElement: doc.querySelector("html"),
      createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    CustomEvent, URL, performance, queueMicrotask,
    setTimeout, clearTimeout, requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: reduced }), MutationObserver: class { observe() {} takeRecords() { return []; } disconnect() {} },
    getComputedStyle: (el: MiniNode) => ({ direction: "ltr", display: el.hidden ? "none" : "block", ...el.style }),
    __LG_DYN__: { register: (_key: string, h: object) => hooks.push(h), vars: (k: string) => answers[k], emit() {} },
  });
  sandbox.window = sandbox;
  for (const name of packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  const comp = check(node);
  const section = { section_public_id: "walk", components: [comp] };
  const api = { config: { sections: [section] }, sectionEl: () => screen, current: () => 0, answers: () => answers };
  for (const h of hooks) h.boot?.(api);
  for (const h of hooks) h.renderComponent?.(comp, host);
  for (const h of hooks) h.decorateComponent?.(comp, host);
  const enter = () => { for (const h of hooks) h.screenEnter?.(0, section, screen); vi.advanceTimersByTime(0); };
  const leave = () => { for (const h of hooks) h.screenLeave?.(0, section, screen); };
  enter();
  return { doc, host, enter, leave, animations };
}

it("P2.42 · each incoming slide rises on a 700ms cross-fade and only completed dashes stay lit", () => {
  const node = part(110, 1);
  Object.assign(node.props.dyn.show_as, { start_s: .4, nav: "dashes", transition: "fade", transition_s: .7, fade_rise_px: 32 });
  const { doc, host, leave, enter } = visit(node, ["l3-containers"]);
  const track = host.querySelector("[data-lg-slide-track]")!;
  expect(track.style["--lg-slide-rise"]).toBe("32px");
  expect(track.getAttribute("style")).toContain("--lg-slide-change-ms:700ms");
  expect(doc.head!.textContent).toContain("animation:lg-slide-rise");
  const filled = () => host.querySelectorAll("[data-lg-slide-filled]").length;
  vi.advanceTimersByTime(399);
  expect(filled()).toBe(0);
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(i === 0 ? 1 : 1600);
    expect(filled()).toBe(i + 1);
    expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    expect(track.children[i]!.hasAttribute("data-lg-slide-active")).toBe(true);
  }
  host.querySelectorAll("[data-lg-slide-dot]")[1]!.click();
  expect(filled()).toBe(2);
  leave();
  enter();
  expect(filled()).toBe(0);
  expect(visit(node, ["l3-containers"], {}, 390, true).host.querySelector("[data-lg-motion-reduced]")).toBeTruthy();
});

it("P2.16 · a borderless stage track keeps tab navigation", () => {
  const node = change(part(92, 2), { "tab-track-colour": "own_F0F0F0", "tab-track-border": "None" });
  const { host } = visit(node, ["l3-containers"]);
  const nav = host.querySelector('[data-lg-slide-nav="tabs"]')!;
  expect(nav.style).toMatchObject({ background: "#F0F0F0", border: "0" });
  nav.children[1]!.click();
  expect(nav.children[1]!.getAttribute("aria-selected")).toBe("true");
});

it.each([390, 1280])("P2.20 · the four chips stay in one bottom row across age branches on a %ipx viewport", viewport => {
  const width = viewport === 390 ? 350 : 390;
  for (let branch = 0; branch < 4; branch++) {
    const node = part(112, 2, branch);
    const compare = node.props.dyn.compare;
    Object.assign(compare, { left_label: "NOW", right_label: "GOAL", height_px: 380, label_size_px: 11, label_weight: "bold",
      caption_size_px: 36, caption_weight: "extra_bold", overlay_colour: "own_FFFFFF", chip_position: "bottom",
      left_chips: ["80 kg", "27.7"], right_chips: ["22.5", "High"] });
    const values = Object.fromEntries(Object.entries(compare.spans).map(([id, span]: [string, any]) =>
      [span.var, compare.left_caption.includes("{{v:" + id + "}}") ? "80 kg" : "65 kg"]));
    const { host } = visit(node, ["l3-compare"], values, width);
    const box = host.querySelector("[data-lg-compare]")!, handle = box.querySelector('[role="slider"]')!;
    expect(box.style).toMatchObject({ width: "100%", height: "380px" });
    for (const v of ["label-size:11px", "label-weight:700", "caption-size:36px", "caption-weight:800", "colour:#FFFFFF"]) {
      expect(host.getAttribute("style")).toContain("--lg-compare-" + v);
    }
    expect(box.querySelectorAll("small").map(line => line.textContent)).toEqual(["NOW", "GOAL"]);
    expect(box.querySelectorAll("strong").map(line => line.textContent)).toEqual(["80 kg", "65 kg"]);
    const chips = box.querySelector('[data-lg-compare-chips="bottom"]')!;
    box.fire("pointerdown", { pointerId: 1, button: 0, clientX: width * .25 } as any);
    expect(handle.getAttribute("aria-valuenow")).toBe("25");
    box.fire("pointermove", { pointerId: 1, clientX: width * .9 } as any);
    box.fire("pointerup", { pointerId: 1 } as any);
    handle.fire("keydown", { key: "ArrowLeft" });
    expect(handle.getAttribute("aria-valuenow")).toBe("85");
    expect(chips.parentNode).toBe(box);
    expect(chips.children.map(c => c.textContent)).toEqual(["80 kg", "27.7", "22.5", "High"]);
  }
});

it("P4.63-phase · a peeking review waits, moves at 4s intervals and resets on re-entry", () => {
  const node = reviews();
  node.props.dyn = { show_as: { mode: "slides", peek: true, start_s: .4, autoplay_s: 4, transition: "fade", transition_s: .7 } };
  const { host, animations, enter, leave } = visit(node, ["reviews", "l3-containers"]);
  const track = host.querySelector('[data-lg-slide-track="peek"]')!;
  expect(track.hasAttribute("data-lg-slide-waiting")).toBe(true);
  vi.advanceTimersByTime(400);
  expect(track.hasAttribute("data-lg-slide-waiting")).toBe(false);
  expect(animations.mock.calls[0]).toEqual([[{ transform: "none", opacity: 0 }, { transform: "none", opacity: 1 }],
    { duration: 700, easing: "ease-out" }]);
  for (let i = 1; i < 3; i++) {
    vi.advanceTimersByTime(3999);
    expect(track.children[i - 1]!.hasAttribute("data-lg-slide-active")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(track.children[i]!.hasAttribute("data-lg-slide-active")).toBe(true);
    expect((track as any).scrollLeft).toBeCloseTo(350 * .87 * i);
  }
  leave();
  enter();
  expect(track.hasAttribute("data-lg-slide-waiting")).toBe(true);
});

it("P2.07 · local colours follow reversed tap order without writing chart or BMI roles", () => {
  const node = part(114, 4, 1);
  const limit = node.props.dyn.limit;
  const colours = ["E8604A", "D48A4A", "B8962E", "5A6AAE", "1E8C6E"];
  limit.rank_colours = Object.fromEntries(colours.map((hex, i) => ["p" + (i + 1), "own_" + hex]));
  const { host } = visit(node, ["l3-layout"], { [limit.tap_order]: Object.values(limit.tap_rows).reverse() });
  Object.keys(limit.tap_rows).reverse().forEach((key, i) => {
    const row = host.querySelector('[data-question-id="' + key + '"]')!;
    expect(row.getAttribute("data-lg-rank")).toBe(String(i + 1));
    expect(row.style["--lg-rank-colour"]).toBe("#" + colours[i]);
    expect(row.style["--lg-dyn-visual-line"]).toBe("var(--lg-" + ["error", "accent", "accent", "primary", "success"][i] + ")");
  });
  expect(Object.keys(host.style).filter(k => k.startsWith("--lg-dyn-visual"))).toEqual([]);
});

it("P1.19 · the reward starts above the end position at 1.5s", () => {
  const node = part(98, 5);
  node.props.dyn.motion = { enter: "fade_down", start: "delay", delay_s: 1.5 };
  const { host } = visit(node, ["l5"]);
  expect(host.style["--lg-dyn-motion-from"]).toBe("translateY(-16px)");
  vi.advanceTimersByTime(1499);
  expect(host.getAttribute("data-lg-motion")).toBe("pending");
  vi.advanceTimersByTime(1);
  expect(host.getAttribute("data-lg-motion")).toBe("in");
});

it("P2.50 / P2.77 · plan and claim buttons use the same 2 second animation, restored on leave", () => {
  for (const node of [part(82, 1, 4), part(82, 10), part(82, 29), part(103, 12)]) {
    node.props.dyn = { ...node.props.dyn, motion: { loop: "pulse", pulse_s: 2 } };
    const { host, leave } = visit(node, ["l5"]);
    vi.advanceTimersByTime(400);
    expect(host.getAttribute("data-lg-loop")).toBe("pulse");
    expect(host.style.animationDuration).toBe("2s");
    leave();
    expect(host.style.animationDuration).toBeUndefined();
  }
});

it("the inspector hides inactive colour and transition controls and prunes fields on mode changes", () => {
  const ui = open(part(114, 4, 1));
  const prefix = "content/settings-for-the-chosen-way/";
  const colour = ui.field(prefix + "rank-1-colour");
  expect(colour.hidden).toBe(false);
  const hex = colour.querySelector("[data-insp-hex]")!;
  hex.value = "#E8604A";
  hex.fire("change");
  const ranked = ui.record();
  expect(ranked.props.dyn.limit.rank_colours.p1.toLowerCase()).toBe("own_e8604a");
  const again = open(ranked);
  const toggle = again.field(prefix + "ranked-list-colour-by-position").querySelector("input")!;
  toggle.checked = false;
  toggle.fire("change");
  expect(again.field(prefix + "rank-1-colour").hidden).toBe(true);
  expect(check(again.record()).dyn?.limit).not.toHaveProperty("rank_colours");
  again.pick("content/show-the-parts-as", "List");
  expect(again.record().props.dyn.limit).not.toHaveProperty("rank_colours");

  const slides = open(part(92, 2));
  expect(slides.field("style/tab-track-colour").hidden).toBe(false);
  slides.pick("style/tab-track-border", "None");
  slides.pick("style/move-between-slides-with", "Progress dashes");
  expect(slides.field("style/tab-track-colour").hidden).toBe(true);
  slides.pick("animation/slide-change", "Fade");
  expect(slides.field("animation/fade-rise").hidden).toBe(false);
  slides.input("animation/fade-rise", "32");
  const saved = slides.record();
  expect(check(saved).dyn?.show_as).toMatchObject({ fade_rise_px: 32, nav: "dashes", transition: "fade" });
  const continuous = open(saved);
  continuous.pick("animation/slides-move", "Continuous scroll");
  expect(continuous.record().props.dyn.show_as).toEqual({ mode: "slides", scroll_s: expect.any(Number) });
});

it("the canvas starts with a wait, then marks the active slide and the filled dashes on each change", () => {
  vi.useFakeTimers();
  const node = part(110, 1);
  Object.assign(node.props.dyn.show_as, { start_s: .4, nav: "dashes", transition: "fade", transition_s: .7, fade_rise_px: 32 });
  const doc = miniDocument("<head></head><body>" + renderComponent(node, design) + "</body>");
  Object.assign(doc, { defaultView: { setTimeout, clearTimeout } });
  const undo = paintLayoutCanvas(doc as any, [node]);
  const filled = () => doc.querySelectorAll('[data-studio-filled="true"]').length;
  expect(doc.head!.textContent).toContain("--studio-rise:32px;animation:studio-layout-rise 0.7s");
  expect(filled()).toBe(0);
  vi.advanceTimersByTime(400);
  expect(filled()).toBe(1);
  vi.advanceTimersByTime(1600);
  expect(filled()).toBe(2);
  undo();
  expect(doc.querySelector("[data-studio-layout-slide-nav]")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("the review canvas shows the next card at the same 4s cadence and removes its timers on teardown", () => {
  vi.useFakeTimers();
  const node = reviews();
  node.props.dyn = { show_as: { mode: "slides", peek: true, start_s: .4, autoplay_s: 4, transition: "fade", transition_s: .7 } };
  const doc = miniDocument("<head></head><body>" + renderComponent(node, design) + "</body>");
  Object.assign(doc, { defaultView: { setTimeout, clearTimeout } });
  const undo = paintLayoutCanvas(doc as any, [node]);
  const cards = doc.querySelectorAll("[data-lg-review-card]");
  vi.advanceTimersByTime(400);
  expect(cards.map(el => el.getAttribute("data-studio-layout-slide"))).toEqual(["current", "next", "after"]);
  vi.advanceTimersByTime(4000);
  expect(cards.map(el => el.getAttribute("data-studio-layout-slide"))).toEqual(["before", "current", "next"]);
  undo();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects invalid local settings and never accepts CSS fragments as colours, weights or lengths", () => {
  const bad = "own_abc000;display:none";
  const invalid = (node: Node, dyn: Record<string, unknown>) => {
    node.props.dyn = { ...node.props.dyn, ...dyn };
    expect(validateSectionContent({ components: [node] }).errors, Object.keys(dyn).join()).not.toEqual([]);
  };
  for (const picture_radius_px of [-1, .5, 201, "24"]) invalid(part(86, 1), { picture_radius_px });
  for (const card_detail of [{ border_px: 0 }, { edge: "diagonal" }, { width_px: 0 }, { height_px: 2001 },
    { border_colour: bad }, { gradient_to: bad }, { css: "display:none" }]) invalid(part(98, 5), { card_detail });
  for (const motion of [{ pulse_s: 2 }, { loop: "pulse", pulse_s: 0.4 }, { loop: "shine", pulse_s: 2 },
    { loop: "pulse", pulse_s: 31 }]) invalid(part(82, 10), { motion });
  for (const extra of [{ label_size_px: 7 }, { caption_weight: "bolder" }, { overlay_colour: bad }, { chip_position: "top" }]) {
    const node = part(112, 2, 0);
    invalid(node, { compare: { ...node.props.dyn.compare, ...extra } });
  }
  for (const extra of [{ fade_rise_px: -1 }, { tab_track_colour: bad }, { tab_border: "purple" }]) {
    invalid(part(110, 1), { show_as: { mode: "slides", transition: "fade", ...extra } });
  }
  invalid(part(114, 4, 1), { limit: { ranked: true, colour_by_position: true, rank_colours: { p6: "accent" } } });
  invalid(part(119, 4), { legal: { decoration: "hidden" } });
  invalid(part(136, 3), { highlight: { words: ["hello"], word_styles: [{ words: "hello", how: "red" }] } });
  invalid(part(82, 37), { display_details: { title_weight: bad } });
  const node = reviews();
  node.props.star_colour = bad;
  invalid(node, {});
});

it("P2.54 · the visitor styles just the FAQ titles and keeps the disclosure buttons operable", () => {
  const node = change(part(82, 37), { "exact-title-size": 15, "title-weight": "Regular" });
  const { doc, host } = visit(node, ["l3-fold", "r6-p07"]);
  const toggle = host.querySelector("[data-lg-fold-toggle]")!;
  expect(host.getAttribute("data-lg-fold-size")).toBe("exact");
  expect(host.getAttribute("data-lg-fold-weight")).toBe("regular");
  expect(doc.head!.textContent).toContain("[data-lg-fold-toggle]>:not(svg){font-weight:var(--lg-fold-title-weight)");
  expect(doc.head!.textContent).toContain("[data-lg-fold-toggle]>:not(svg){font-size:var(--lg-fold-title-size)");
  const wasOpen = toggle.getAttribute("aria-expanded") === "true";
  toggle.click();
  expect(toggle.getAttribute("aria-expanded")).toBe(String(!wasOpen));
});

it("P4.14 · real legal-note links keep site and page destinations and focus styling", () => {
  const original = part(119, 4);
  const node = { type: "LegalNote", question_id: original.question_id, props: { html: original.props.text,
    dyn: { legal: { links: [
      { label: "Terms of Use", to: "site_page", page: "terms" },
      { label: "Privacy Policy", to: "site_page", url: "https://example.org/privacy" },
    ] } } } } as Node;
  const styled = change(node, { "link-colour": "own_282828", "link-decoration": "None" });
  const { doc, host } = visit(styled, ["legal"]);
  expect(host.querySelectorAll("a").map(a => [a.textContent, (a as any).href])).toEqual([
    ["Terms of Use", "/lg/dyn/legal/page?type=terms"], ["Privacy Policy", "https://example.org/privacy"],
  ]);
  expect(doc.root.textContent).toContain(":focus-visible{outline:2px solid currentColor");
  const restored = change(styled, { "link-colour": "Automatic", "link-decoration": "Underlined" });
  expect(restored).toEqual(node);
});

it("P1.09 / P1.22 · light helper and explicit square corners clear back to the original records", () => {
  const image = part(86, 1);
  const square = change(image, { "corner-radius": 0 });
  both(square, "border-radius:0px!important");
  const helper = part(91, 2);
  const ui = open(helper);
  ui.pick("style/weight", "Light");
  const light = ui.record();
  both(light, "font-weight:300");
  const reload = open(light);
  reload.pick("style/weight", "Role");
  expect(reload.record()).toEqual(helper);
});
