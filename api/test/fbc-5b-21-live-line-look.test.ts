import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { countUpText, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import * as l5 from "../src/public/leadgen/dynamic/l5";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const number = "NumberInputQuestion", date = "DateQuestion";
type Question = typeof number | typeof date;
type Settings = Record<string, unknown>;
const numberLine = { shows: "calc:c1", title: "Your result", line: "{{v:value}} points (50%)" };
const dateLine = { line: "Selected date: {{v:chosen}}", spans: { chosen: { var: "answer:date" } } };
function question(type: Question, settings?: Settings, key = type === number ? "weight" : "date"): LeadgenComponentNode {
  return { type, question_id: "q_" + key, question_key: key, internal_field: "saved_" + key,
    props: settings && { dyn: { live_line: settings } } };
}
function withLine(type: Question, settings: Settings = {}) {
  return question(type, { live_line_under: type === number ? numberLine : dateLine, ...settings });
}

function render(components: LeadgenComponentNode[], withValues = true) {
  const resolved = makeResolved([{ public_id: "lgs_measure", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  Object.assign(resolved.sections[0]!.section, { content_json: JSON.stringify({ components }), continue_mode: "button" });
  if (withValues) resolved.dyn = { quote: { variables: variablesArea.project({ v: 1, timers: [], samples: {},
    calcs: [{ id: "c1", label: "Points", tree: { op: "mul", args: [{ var: "answer:weight" }, { num: 2 }] } }],
  }) } };
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l5]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

async function visit(components: LeadgenComponentNode[], reduced = false) {
  const { config, html } = render(components);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config) + "</script></body></html>");
  document.readyState = "loading";
  function wire(el: MiniNode) {
    return Object.assign(el, {
      dataset: {}, ownerDocument: document, type: el.getAttribute("type"),
      insertBefore(child: MiniNode, before: MiniNode | null) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(before ? el.childNodes.indexOf(before) : el.childNodes.length, 0, child);
        child.parentNode = el;
        return child;
      },
      contains: (child: MiniNode) => child === el || el.all().includes(child),
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  const window = new EventTarget();
  let now = 0, id = 0;
  const frames = new Map<number, (time: number) => void>();
  const preference = { matches: reduced };
  const warn = vi.fn();
  const context = createContext({
    window, document, crypto, location: new URL("https://preview.invalid/"), navigator: { language: "en" },
    URL, URLSearchParams, Event, CustomEvent, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, addEventListener: window.addEventListener.bind(window),
    setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn }, performance: { now: () => now },
    matchMedia: (query: string) => query === "(prefers-reduced-motion: reduce)" ? preference : { matches: false },
    getComputedStyle: () => ({ getPropertyValue: (name: string) => name === "--lg-dyn-motion-ms" ? "200ms" : "" }),
    requestAnimationFrame: (draw: (time: number) => void) => { frames.set(++id, draw); return id; },
    cancelAnimationFrame: (frame: number) => frames.delete(frame),
  });
  runInContext(assets.engine.js, context);
  for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, context);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  function input(key: string) { return document.querySelector(`[data-lg-question="q_${key}"]`)!; }
  return {
    document, preference, frames,
    line: (key: string) => input(key).closest(".lg-field-boxed")?.querySelector("[data-l1-live-line]"),
    // contract L5b-INT4-1 (pack split), L5b-INT4-1: live line styles live in the l1-stepper style element.
    style: () => document.getElementById("lg-dyn-l1-stepper")!.textContent,
    type(key: string, value: string) {
      input(key).value = value;
      input(key).fire("input");
      expect(warn.mock.calls).toEqual([]);
    },
    advance(ms: number) {
      now += ms;
      for (const [frame, draw] of [...frames]) if (frames.delete(frame)) draw(now);
    },
  };
}

it("accepts and projects only the catalogue choices for each part", () => {
  for (const type of [number, date] as const) {
    for (const motion of ["none", "fade_up", "slide_down", ...(type === number ? ["count_up"] : [])]) {
      const settings = { live_line_appears: motion };
      const part = withLine(type, settings);
      expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
      expect(render([part]).config.sections[0]!.components[0]!.dyn?.live_line).toMatchObject(settings);
    }
  }
  for (const [type, key, value] of [[date, "live_line_appears", "count_up"], [date, "live_line_look", "card"],
    [number, "live_line_look", "#ff0"], [number, "live_line_appears", "bounce"]] as const) {
    const part = withLine(type, { [key]: value });
    expect(validateSectionContent({ components: [part] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.live_line." + key, code: "invalid_live_line",
    }));
    expect(render([part]).config.sections[0]!.components[0]!.dyn).toBeUndefined();
  }
});

it("puts Banner, Card and Plain text on the rendered line, with theme spacing, corners and paired inks", async () => {
  const looks = ["banner", "card", "plain_text"];
  const page = await visit(looks.map(look => question(number, { live_line_under: { line: "Feedback" }, live_line_look: look }, look)));
  const rules = (look: string) => page.style().split(`[data-l1-live-look="${look}"]{`)[1]?.split("}")[0] ?? "";
  const roles = resolveTokens(getFunnelDesign(), null, null).roles;
  const dark = { ...roles, page_background: "#1c1f2f", card_background: "#383a4b", text_primary: "#ffffff" };
  for (const look of looks) {
    page.type(look, "20");
    expect(page.line(look)?.textContent).toBe("Feedback");
    expect(page.line(look)?.getAttribute("data-l1-live-look")).toBe(look);
  }
  for (const [look, role] of [["banner", "surface_wash"], ["card", "card_background"]] as const) {
    expect(rules(look)).toContain(`background:var(--lg-dyn-role-${role})`);
    expect(rules(look)).toContain(`color:var(--lg-dyn-ink-on-${role},var(--lg-dyn-role-text_primary))`);
    expect(rules(look)).toContain("var(--lg-radius-");
    expect(rules(look)).toContain("var(--lg-space-");
    for (const palette of [roles, dark]) {
      const css = dynThemeCss(null, palette);
      const ink = new RegExp(`--lg-dyn-ink-on-${role}:([^;}]+)`).exec(css)?.[1] ?? palette.text_primary;
      expect(Object.values(palette)).toContain(ink);
      expect(contrastRatioAA(ink, palette[role])?.passes).toBe(true);
    }
  }
  expect(rules("banner")).toContain("var(--lg-dyn-role-accent)");
  expect(rules("card")).toContain("var(--lg-dyn-role-border)");
  expect(rules("plain_text")).toContain("background:none");
  expect(rules("plain_text")).toContain("color:inherit");
  expect(looks.map(rules).join("")).not.toMatch(/#|rgba?\(|hsla?\(/i);
  expect(page.document.querySelectorAll("style").filter(style => style.textContent.includes("[data-l1-live-look"))).toHaveLength(1);
});

it.each([[number, "fade_up", "weight", "20", "21"], [date, "slide_down", "date", "2026-12-09", "2026-12-10"]] as const)(
  "%s starts %s on each reveal and keeps it running across a valid edit", async (type, motion, key, first, second) => {
    const page = await visit([withLine(type, { live_line_appears: motion })]);
    const line = page.line(key)!;
    expect(line?.hidden).toBe(true);
    expect(line.getAttribute("data-l1-live-appears")).toBe(motion);
    const hidden = vi.spyOn(line, "hidden", "set");
    const set = vi.spyOn(line, "setAttribute");
    const remove = vi.spyOn(line, "removeAttribute");
    page.type(key, first);
    expect(line.hidden).toBe(false);
    const firstText = line.textContent;
    set.mockClear();
    remove.mockClear();
    page.type(key, second);
    expect(line.textContent).not.toBe(firstText);
    expect(set).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    page.type(key, "");
    page.type(key, first);
    expect(hidden.mock.calls).toEqual([[false], [true], [false]]);
    const media = page.style().split("@media (prefers-reduced-motion: no-preference)").at(-1)!;
    expect(media).toContain(`[data-l1-live-appears="${motion}"]:not([hidden]){animation:`);
    expect(media).toContain("var(--lg-dyn-motion-ms");
    expect(page.style()).toMatch(/@keyframes [\w-]*fade-up\s*\{\s*from\s*\{[^}]*opacity:0[^}]*translateY\(var\(--lg-space-/);
    expect(page.style()).toMatch(/@keyframes [\w-]*slide-down\s*\{\s*from\s*\{[^}]*translateY\(calc\(-1 \* var\(--lg-space-/);
  },
);

it("uses the CMS count-up for calculated numbers and keeps only the current target across edits and hiding", async () => {
  const page = await visit([withLine(number, { live_line_appears: "count_up" })]);
  const line = page.line("weight")!;
  const row = () => line.children[1]!.textContent;
  const expected = (text: string, progress: number) => countUpText(text, parseNumberTokens(text), 0, progress);
  page.type("weight", "20");
  const first = "40 points (50%)";
  expect(row()).toBe(expected(first, 0));
  page.advance(50);
  expect(row()).toBe(expected(first, 0.25));
  page.type("weight", "20");
  page.advance(50);
  expect(row()).toBe(expected(first, 0.5));
  page.type("weight", "30");
  page.advance(100);
  expect(row()).toBe(expected("60 points (50%)", 0.5));
  page.type("weight", "");
  page.advance(300);
  expect([line.hidden, row()]).toEqual([true, ""]);
  page.type("weight", "12.5");
  page.advance(200);
  expect(line.children.map(child => child.textContent)).toEqual(["Your result", "25 points (50%)"]);
  expect(page.frames.size).toBe(0);
  page.type("weight", "-10");
  page.advance(100);
  expect(row()).toBe("-" + expected("20 points (50%)", 0.5));
  const section = line.closest("[data-lg-section]") as MiniNode & { lgShow(show: boolean): void };
  section.lgShow(false);
  expect([line.hidden, page.frames.size]).toEqual([true, 0]);
  section.lgShow(true);
  page.advance(200);
  expect([line.hidden, row()]).toEqual([false, "-20 points (50%)"]);
});

it("respects reduced motion on entry and during a count, and keeps None immediate", async () => {
  for (const motion of ["count_up", "none", "fade_up", "slide_down"]) {
    const page = await visit([withLine(number, { live_line_appears: motion })], motion !== "none");
    page.type("weight", "20");
    expect(page.line("weight")?.textContent).toBe("Your result40 points (50%)");
    expect(page.frames.size).toBe(0);
    if (motion === "fade_up" || motion === "slide_down") {
      const [outside, inside] = page.style().split("@media (prefers-reduced-motion: no-preference)");
      expect(outside).not.toContain('[data-l1-live-appears="');
      expect(inside).toContain(`[data-l1-live-appears="${motion}"]:not([hidden]){animation:`);
    }
  }
  const page = await visit([withLine(number, { live_line_appears: "count_up" })]);
  page.type("weight", "20");
  page.preference.matches = true;
  page.advance(1);
  expect(page.line("weight")?.textContent).toBe("Your result40 points (50%)");
  expect(page.frames.size).toBe(0);
});

it("keeps the L5b-22 markup and styles when keys are absent and skips parts without a live line", async () => {
  const settings = { live_line_look: "banner", live_line_appears: "fade_up" };
  const bare = question(number, settings, "bare");
  expect(render([bare])).toEqual(render([question(number, undefined, "bare")]));
  expect(render([withLine(number, settings)], false)).toEqual(render([question(number)], false));
  const page = await visit([withLine(number), withLine(date), bare]);
  page.type("weight", "10");
  page.type("date", "2026-12-09");
  for (const key of ["weight", "date"]) {
    const line = page.line(key)!;
    expect([...line.attrs]).toEqual([["data-l1-live-line", ""], ["role", "status"]]);
  }
  expect(page.line("weight")?.innerHTML).toBe("<div>Your result</div><div>20 points (50%)</div>");
  expect(page.line("bare")).toBeFalsy();
  expect(page.style()).not.toMatch(/data-l1-live-(?:look|appears)|l1-live-(?:fade|slide)/);
  expect(page.frames.size).toBe(0);
});
