import { webcrypto } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { buildPublicConfig, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const choices = [
  { value: "trail", label: "Woodland trail", analytics_id: "walk_trail" },
  { value: 0, label: "Town", analytics_id: "walk_town" },
];
const standard = ["none", "pop", "tick_draws", "glow"];
const parts = [
  { name: "Choice", type: "ButtonAnswerGroup", field: "picked", values: standard },
  { name: "Icon cards", type: "IconCardAnswerGrid", field: "picked", values: standard },
  { name: "Picture answers", type: "ImageCardAnswerGrid", field: "picked", values: ["none", "pop", "tick_draws", "zoom_the_photo"] },
  { name: "Multi-select", type: "MultiChoiceCardGroup", field: "picked", values: standard },
  { name: "Car buttons", type: "ButtonAnswerGroup", field: "picked", values: standard },
  { name: "Car logo tiles", type: "ImageCardAnswerGrid", field: "picked", values: standard },
  { name: "Yes/No", type: "TwoButtonYesNo", field: "picked", values: ["none", "pop", "glow"] },
  { name: "Tick box", type: "TwoButtonYesNo", field: "ticked", values: ["none", "tick_draws", "pop"] },
  { name: "Address", type: "AddressAutocompleteQuestion", field: "lookup_fills_boxes", values: ["none", "one_by_one", "fade"] },
] as const;
type Part = typeof parts[number];
const part = (name: Part["name"]) => parts.find(p => p.name === name)!;
const marker = "data-l2-play";
const marked = `[${marker}]`;
const design = getFunnelDesign();
const vehicle: LeadgenSectionRenderCtx = {
  headline_text: "", subheadline_text: null, vehicle: {
    snapshot: "2026-11-23", sample: null, default_featured: [], logos: {},
    makes: [{ make_id: 448, name: "Toyota", slug: "toyota" }],
  },
};

function question(p: Part, motion?: unknown): LeadgenComponentNode {
  const dyn = {
    ...(p.field === "ticked" && { tick_box: { must_tick: false } }),
    ...(motion !== undefined && { answer_motion: motion }),
  };
  const base = { type: p.type, question_id: "q_walk", question_key: "walk_route", internal_field: "route",
    props: { label: "Choose a route", ...(Object.keys(dyn).length && { dyn }) } };
  if (p.type === "TwoButtonYesNo") return { ...base, answer_type: "boolean" };
  if (p.type === "AddressAutocompleteQuestion") return { ...base, answer_type: "object",
    props: { ...base.props, fields: [{ field: "street", mode: "autofill", required: true }] } };
  if (p.name.startsWith("Car")) return { ...base, answer_type: "enum",
    props: { ...base.props, choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448] } };
  return { ...base, answer_type: p.type === "MultiChoiceCardGroup" ? "array" : "enum",
    choices: choices.map(choice => ({ ...choice,
      ...(p.type === "ImageCardAnswerGrid" && { imageMediaId: "2026/12/trail.png", image_alt: choice.label }),
      ...(p.type === "IconCardAnswerGrid" && { icon: "shield" }),
    })) };
}

const group = () => dynOptionGroups().find(g => g.key === "answer_motion")!;
const render = (node: LeadgenComponentNode) => renderSectionComponents([node], design, vehicle);
const { hooks, css } = await vi.importActual<{
  hooks: { decorateComponent(c: PublicSectionComponent, el: MiniNode): void }; css: string;
}>("../src/public/leadgen/dynamic/l2/client/choice-look");
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  registerDynamicLanes([l2]);
  assets = await buildDynamicRuntime();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(__resetDynamicRegistryForTests);

it("registers a single answer_motion group on l2-choice", () => {
  const groups = dynOptionGroups().filter(g => g.key === "answer_motion");
  expect(groups).toHaveLength(1);
  expect(groups[0]!.packs).toEqual(["l2-choice"]);
  expect(new Set(groups[0]!.forTypes)).toEqual(new Set([ // contract K5a-10/K5a-18, L5a-07
    ...parts.map(p => p.type), "DropdownQuestion", "SearchableDropdownQuestion", "FreeTextQuestion",
    "NumberInputQuestion", "CurrencyInputQuestion", "EmailInputQuestion", "PhoneInputQuestion",
    "DateQuestion", "ZIPInputQuestion", "NameFieldsGroup", "QuestionGrid",
    "Stack", // M07 H1 (integration brief step 10): Contact's "When the answer is wrong"
  ]));
});

it.each(parts)("validates, projects and marks every authored motion on $name", p => {
  for (const value of p.values) {
    const motion = { [p.field]: value };
    const node = question(p, motion);
    const original = JSON.stringify(node);
    const opt = group();
    expect(opt.validate(motion, node)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(opt.project(motion, node)).toStrictEqual(motion);
    const component = projectSectionComponents([node])[0]!;
    expect(component.dyn!.answer_motion).toStrictEqual(motion);
    expect(packsFor({ sections: [{ components: [component] }] } as LeadgenPublicConfig).first).toContain("l2-choice");
    const attr = p.field === "lookup_fills_boxes" ? undefined : "data-l2-" + p.field;
    expect(opt.serverAttrs!(motion, node)).toEqual(attr ? { [attr]: value } : {});
    const html = render(node);
    const plain = render(question(p));
    expect(attr ? html.replace(` ${attr}="${value}"`, "") : html).toBe(plain);
    const doc = miniDocument(`<head></head><body>${plain}</body>`);
    vi.stubGlobal("document", doc);
    const host = doc.querySelector("[data-question-id]")!;
    hooks.decorateComponent(component, host);
    expect(doc.body!.innerHTML).toBe(miniDocument(html).root.innerHTML);
    expect(host.querySelector(marked)).toBeNull();
    expect(JSON.stringify(node)).toBe(original);
  }
});

it.each(parts)("refuses each unavailable motion and field on $name", p => {
  const all = ["none", "pop", "tick_draws", "glow", "zoom_the_photo", "one_by_one", "fade", "unknown"];
  for (const field of ["picked", "ticked", "lookup_fills_boxes"]) {
    for (const value of all) {
      if (field === p.field && (p.values as readonly string[]).includes(value)) continue;
      const raw = { [field]: value };
      const node = question(p, raw);
      expect(group().validate(raw, node)).toEqual([{ path: field, code: "invalid_answer_motion", message: expect.stringMatching(/\S/) }]);
      expect(group().project(raw, node)).toBeUndefined();
      expect(group().serverAttrs!(raw, node)).toEqual({});
    }
  }
});

it("projects only supported fields and leaves the reveal and gap in their own group", () => {
  const node = question(part("Choice"));
  const raw = { picked: "glow", ticked: "pop", lookup_fills_boxes: "fade", reveal: "one_by_one", gap_s: 0.2 };
  expect(group().validate(raw, node).map(issue => issue.path)).toEqual(["ticked", "lookup_fills_boxes", "reveal", "gap_s"]);
  expect(group().project(raw, node)).toEqual({ picked: "glow" });
  for (const invalid of [null, [], {}]) {
    expect(group().validate(invalid, node)).toMatchObject([{ path: "" }]);
    expect(group().project(invalid, node)).toBeUndefined();
  }
});

it("leaves legacy layouts, answer identities and the classic pack choice intact", () => {
  const node = question(part("Choice"));
  const cfg = { sections: [{ components: projectSectionComponents([node]) }] } as LeadgenPublicConfig;
  expect(usesDynamic(cfg)).toBe(false);
  expect(packsFor(cfg)).toEqual({ first: [], later: [] });
  const value = { label: "hidden", phone_cols: 1, subtitles: true };
  node.props!.dyn = { choice_look: value };
  const look = dynOptionGroups().find(g => g.key === "choice_look")!;
  expect(JSON.stringify(look.validate(value, node))).toBe("[]");
  expect(JSON.stringify(look.project(value, node))).toBe(JSON.stringify(value));
  expect(JSON.stringify(look.serverAttrs!(value, node))).toBe('{"data-l2-label":"hidden","data-l2-phone-cols":"1","data-l2-subtitles":""}');
  expect(projectSectionComponents([node])[0]!.dyn).toEqual({ choice_look: value });
  const doc = miniDocument(render(node));
  expect(doc.querySelector("[data-l2-picked],[data-l2-ticked]")).toBeNull();
  expect(css).not.toMatch(/data-l2-picked|data-l2-ticked/);
  expect(doc.querySelectorAll("button[data-lg-choice]").map(b => [b.getAttribute("data-lg-choice"), b.getAttribute("data-analytics-id")]))
    .toEqual(choices.map(c => [String(c.value), c.analytics_id]));
});

// Run the real dynamic engine and both packs on the server's two screens.
// Supply the DOM operations used to mount the pack styles and the native tick box.
async function visit(node: LeadgenComponentNode, reduced = false) {
  const resolved = makeResolved([{ public_id: "routes", content_version: 1 }, { public_id: "done", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const pages = [
    [node, { type: "ContinueButton", question_id: "next" }],
    [{ type: "TextBlock", question_id: "end", props: { text: "Done" } }, { type: "BackButton", question_id: "back" }],
  ];
  pages.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button",
  }));
  const config = buildPublicConfig(resolved, design);
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${renderVariantSectionsHtml(resolved.sections, design, null)}</main><script type="application/json" id="lg-config">${JSON.stringify(config)}</script></body></html>`);
  class VisitorNode extends MiniNode {
    override get id() { return super.id; }
    override set id(value: string) { this.setAttribute("id", value); }
    get dataset() { return { lgDyn: this.getAttribute("data-lg-dyn") }; }
    override contains(child: MiniNode): boolean { return child === this || this.all().includes(child); }
    append(...nodes: MiniNode[]) { nodes.forEach(n => this.appendChild(n)); }
    before(child: MiniNode) {
      const parent = this.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(this), 0, child);
      child.parentNode = parent;
    }
  }
  for (const el of [doc.root, ...doc.root.all()]) Object.setPrototypeOf(el, VisitorNode.prototype);
  doc.createElement = tag => new VisitorNode(tag);
  doc.readyState = "loading";
  const location = new URL("https://example.test/lg/routes");
  const matchMedia = (query: string) => ({ matches: query.includes("reduce)") ? reduced : !reduced });
  const window = Object.assign(new EventTarget(), { location, crypto: webcrypto, matchMedia, history: { replaceState() {}, pushState() {} } });
  const warn = vi.fn();
  runInNewContext([assets.engine.js, assets.packs["l2-choice"]!.js, assets.packs.l2!.js].join("\n"), {
    window, document: doc, location, crypto: webcrypto, URL, URLSearchParams, TextEncoder, Event, CustomEvent,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    navigator: { userAgent: "test", language: "en" }, console: { ...console, warn }, queueMicrotask, matchMedia,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, setTimeout: vi.fn(), clearTimeout: vi.fn(), requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
  });
  doc.root.fire("DOMContentLoaded");
  await tick();
  expect(warn.mock.calls).toEqual([]);
  const host = doc.querySelector("[data-lg-question]")!;
  const visitor = window as typeof window & { __LG_ENGINE__: { getAnswers(): Record<string, unknown> } };
  return { doc, host, buttons: host.querySelectorAll("button[data-lg-choice]"), answer: () => visitor.__LG_ENGINE__.getAnswers().route };
}

function endAnimation(el: MiniNode, name: string) {
  const event = { target: el, animationName: "lg-l2-pick-" + name };
  el.fire("animationend", event);
}

it.each([
  ["Choice", "pop", "pop"], ["Icon cards", "tick_draws", "draw"], ["Yes/No", "glow", "glow"],
  ["Picture answers", "zoom_the_photo", "zoom"],
] as const)("plays %s / %s once per new pick", async (name, picked, animation) => {
  const { host, buttons, answer, doc } = await visit(question(part(name), { picked }));
  const target = buttons[0]!;
  const leaf = picked === "zoom_the_photo" ? target.querySelector("img.lg-card-img")! : target;
  expect(host.querySelector(marked)).toBeNull();
  leaf.click();
  expect(target.classList.contains("lg-selected")).toBe(true);
  expect(target.hasAttribute(marker)).toBe(true);
  expect(answer()).toBe(name === "Yes/No" ? "true" : "trail");
  const sheet = doc.head!.textContent.slice(doc.head!.textContent.indexOf("@media (prefers-reduced-motion:no-preference)"));
  expect(sheet).toContain(`lg-l2-pick-${animation}`);
  expect(sheet).toContain("var(--lg-dyn-motion-ms,var(--lg-transition-step))");
  if (picked === "zoom_the_photo") {
    expect(sheet).toMatch(/\[data-l2-picked=.?zoom_the_photo[^{}]*\{\s*overflow:(?:hidden|clip)/);
    expect(sheet).toMatch(/\[data-l2-picked=.?zoom_the_photo[^{}]*img\.lg-card-img\s*\{[^}]*animation:/);
  }
  endAnimation(leaf, animation);
  expect(target.hasAttribute(marker)).toBe(false);
  target.click();
  expect(target.hasAttribute(marker)).toBe(false);
  buttons[1]!.click();
  target.click();
  expect(target.hasAttribute(marker)).toBe(true);
});

it("does not replay restored selections or other members of a multi-select", async () => {
  const { buttons, host, doc, answer } = await visit(question(part("Multi-select"), { picked: "tick_draws" }));
  buttons[0]!.click();
  host.closest("[data-lg-section]")!.querySelector("[data-lg-continue]")!.click();
  expect(host.closest("[data-lg-section]")!.hidden).toBe(true);
  doc.querySelector('[data-lg-index="1"]')!.querySelector("[data-lg-back]")!.click();
  expect(buttons[0]!.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector(marked)).toBeNull();
  buttons[1]!.click();
  expect(answer()).toEqual(["trail", 0]);
  expect(host.querySelectorAll(marked)).toEqual([buttons[1]]);
  buttons[1]!.click();
  expect(answer()).toEqual(["trail"]);
  expect(host.querySelector(marked)).toBeNull();
});

it.each(["tick_draws", "pop"])("plays %s on the native tick box only when checked", async ticked => {
  const { host, answer } = await visit(question(part("Tick box"), { ticked }));
  const input = host.querySelector("input[data-l2-tick]")!;
  expect(host.querySelector(marked)).toBeNull();
  for (const checked of [true, false, true]) {
    input.checked = checked;
    input.fire("change");
    expect(answer()).toBe(String(checked));
    expect(input.hasAttribute(marker)).toBe(checked);
    expect(host.querySelector("button" + marked)).toBeNull();
    if (checked) endAnimation(input, ticked === "pop" ? "pop" : "draw");
  }
});

it.each([
  ["Choice", "pop", true], ["Tick box", "tick_draws", true],
  ["Choice", "none", false], ["Tick box", "none", false],
] as const)("keeps %s still with %s and reduced motion %s", async (name, value, reduced) => {
  const p = part(name);
  const { host, doc, buttons, answer } = await visit(question(p, { [p.field]: value }), reduced);
  if (p.field === "ticked") {
    const input = host.querySelector("input[data-l2-tick]")!;
    input.checked = true;
    input.fire("change");
  } else buttons[0]!.click();
  expect(answer()).toBe(p.field === "ticked" ? "true" : "trail");
  expect(host.querySelector(marked)).toBeNull();
  if (value === "none") expect(doc.head!.textContent).not.toContain("lg-l2-pick-");
});
