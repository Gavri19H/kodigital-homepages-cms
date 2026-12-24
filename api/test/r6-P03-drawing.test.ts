import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { existsSync, readFileSync } from "node:fs";
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(existsSync(snapshot) ? snapshot : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url), "utf8"));
const flat = (nodes: LeadgenComponentNode[]): LeadgenComponentNode[] => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);
const nodes = rows.flatMap(row => flat(JSON.parse(row.content_json || "{}").components ?? []));
it.each([
  ["EmailInputQuestion", { look: "label_inside", icon_colour: "accent" }, "accent"],
  ["PhoneInputQuestion", { look: "underline" }, "underline"],
  ["FreeTextQuestion", { look: "box" }, "box"],
  ["NumberRangeQuestion", { icon_colour: "success" }, "success"],
] as const)("validates, projects and draws an opt-in %s appearance on its real stored question", (type, appearance, marker) => {
  const original = nodes.find(node => node.type === type)!;
  const node = { ...original, props: { ...original.props, dyn: { field_appearance: appearance } } };
  const packs = (part: LeadgenComponentNode) => packsFor({ sections: [{ components: projectSectionComponents([part]) }] } as LeadgenPublicConfig).first;
  expect(packs(original)).not.toContain("r6-p03");
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(projectSectionComponents([node])[0]?.dyn?.field_appearance).toEqual(appearance);
  expect(packs(node)).toContain("r6-p03");
  const visitor = renderComponent(node, defaultFunnelDesign);
  expect(visitor).toContain(`="${marker}"`);
  const canvas = withPlainMediaUrls(() => renderComponent(node, defaultFunnelDesign));
  expect(canvas).toContain("data-p03");
  expect(canvas).toContain(marker);
  const bad = { ...node, props: { ...node.props, dyn: { field_appearance: { look: "unknown", icon_colour: "unknown" } } } };
  expect(validateSectionContent({ components: [bad] }).errors.length).toBeGreaterThan(0);
});

it("renders the number feedback icon with escaped, substituted text on the initial canvas", async () => {
  const { questionPreview } = await import("../src/public/leadgen/dynamic/r6-p03/preview");
  const input = '<input class="lg-input" type="number" data-lg-input>';
  const node = { type: "NumberInputQuestion", props: { dyn: { field_appearance: { live_line_icon: "shield" },
    live_line: { live_line_under: { line: "Now {{v:day}} <today>", spans: { day: { var: "ready:today", fallback: "Thursday" } } } } } } };
  const html = questionPreview(node, input);
  expect(html).toContain("Now Thursday &lt;today&gt;");
  expect(html).toContain("<svg");
  expect(questionPreview({ ...node, props: {} }, input)).toBe(input);
});

it("validates authors' slider and pattern settings without inventing absent values", async () => {
  const { validateTypedQuestionProps: validate } = await import("../src/public/leadgen/dynamic/r6-p03/question-props");
  const slider = nodes.find(node => node.type === "NumberRangeQuestion")!;
  expect(validate(slider.type, slider.props!)).toEqual([]);
  expect(validate("NumberRangeQuestion", { ...slider.props, defaultValue: "bad" })).toEqual([expect.objectContaining({ path: "props.defaultValue" })]);
  expect(validate("NumberRangeQuestion", { min: 1, max: 10, default: 11 })).toEqual([expect.objectContaining({ path: "props.default" })]);
  expect(validate("FreeTextQuestion", { pattern_preset: "letters" })).toEqual([]);
  expect(validate("FreeTextQuestion", { pattern_preset: "other" })).toEqual([expect.objectContaining({ path: "props.pattern_preset" })]);
  expect(validate("FreeTextQuestion", { pattern: "[" })).toEqual([expect.objectContaining({ path: "props.pattern" })]);
  expect(validate("FreeTextQuestion", {})).toEqual([]);
});

it("displays delayed numeric feedback only after Continue and removes it on the next navigation", async () => {
  const { miniDocument } = await import("./helpers/mini-dom");
  const document = miniDocument("<html><body><main></main></body></html>");
  const main = document.querySelector("main")!;
  Object.assign(main, { prepend(node: typeof main & { remove(): void }) {
    main.appendChild(node);
    node.remove = () => main.removeChild(node);
  } });
  const source = { components: [{ type: "NumberInputQuestion", internal_field: "height", dyn: { live_line: { live_line_under: {
    shows_when: "after_continue", title: "Height {{v:n}}", spans: { n: { var: "answer:height" } },
  } } } }] };
  type Hooks = {
    boot(engine: { config: { sections: typeof source[] }; answers(): Record<string, number> }): void;
    screenEnter(index: number, section: object, host: typeof main): void;
    screenLeave(index: number, section: object): void;
    beforeNext(index: number): void;
  };
  const exposed: { hooks?: Hooks } = {};
  const bundle = await build({ entryPoints: ["src/public/leadgen/dynamic/r6-p03/client/pack.ts"], bundle: true, platform: "browser", format: "iife", write: false });
  runInNewContext(bundle.outputFiles[0]!.text, { document, window: {
    addEventListener() {}, removeEventListener() {}, __LG_DYN_TEXT__: { fill: (text: string) => text.replace("{{v:n}}", "170") },
    __LG_DYN__: { register(_id: string, hooks: Hooks) { exposed.hooks = hooks; } },
  } });
  const hooks = exposed.hooks!;
  hooks.boot({ config: { sections: [source] }, answers: () => ({ height: 170 }) });
  hooks.screenEnter(0, source, main);
  expect(main.textContent).toBe("");
  hooks.beforeNext(0);
  hooks.screenLeave(0, source);
  hooks.screenEnter(1, { components: [] }, main);
  expect(main.textContent).toBe("Height 170");
  hooks.screenLeave(1, {});
  expect(main.textContent).toBe("");
});

it("decorates only the inspector canvas from the draft, including questions with purely legacy dynamic groups", async () => {
  const { questionCanvasScript } = await import("../src/public/leadgen/dynamic/r6-p03/canvas");
  const { miniDocument } = await import("./helpers/mini-dom");
  const subjects = [
    { type: "PhoneInputQuestion", question_id: "tel", props: { dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } } },
    { type: "NumberInputQuestion", question_id: "amount", props: { dyn: { units: { pair: "kg_lbs", start: "a", switch_look: "text_links" } } } },
    { type: "DateQuestion", question_id: "day", props: { dyn: { live_line: { live_line_under: { line: "Date preview" } } } } },
    { type: "FreeTextQuestion", question_id: "password", props: { dyn: { hidden_typing: { show_hide: true, min_length: 5 }, secret: true } } },
  ];
  const content = miniDocument('<div id="lg-studio-canvas-render">' + subjects.map(({ type, question_id }) =>
    '<span class="lg-field-boxed"><input data-lg-input data-component-type="' + type + '" data-question-id="' + question_id + '" type="text"></span>').join("") + "</div>");
  for (const el of content.querySelectorAll("input")) {
    Object.assign(el, { ownerDocument: content, matches: (selector: string) => selector === "input" });
    const box = el.parentNode!;
    Object.assign(box, { insertBefore(node: typeof el, before: typeof el | null) {
      if (before) { node.parentNode = box; box.childNodes.splice(box.childNodes.indexOf(before), 0, node); }
      else box.appendChild(node);
    } });
  }
  const outer = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
  Object.assign(outer.querySelector("iframe")!, { contentDocument: content });
  let repaint: (() => void) | undefined;
  runInNewContext(questionCanvasScript, { document: outer, window: {
    __LG_INSPECTOR__: { on() {}, studio: { draftSection: () => ({ content: { components: subjects } }) } },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(callback: () => void) { repaint = callback; },
  } });
  repaint!();
  expect(content.querySelector('[aria-label="Country"]')!.value).toBe("US");
  expect(content.querySelector('[aria-label="Country"]')!.textContent).toContain("🇮🇱 +972");
  expect(content.querySelector("[data-l2-units]")!.textContent).toBe("kglbs");
  expect(content.querySelector("[data-l1-live-line]")!.textContent).toBe("Date preview");
  expect(content.querySelector('[data-question-id="password"]')!.getAttribute("minlength")).toBe("5");
  expect(content.querySelector('[aria-label="Show password"]')).not.toBeNull();
  repaint!();
  expect(content.querySelectorAll("[data-l1-live-line]")).toHaveLength(1);
  expect(outer.querySelector("[data-l2-units]")).toBeNull();
});

// Reading the section reports a change, and every change asks for one more frame: without a field to dress the canvas rests.
it("reads nothing, frame after frame, on a canvas without a field", async () => {
  const { questionCanvasScript } = await import("../src/public/leadgen/dynamic/r6-p03/canvas");
  const { miniDocument } = await import("./helpers/mini-dom");
  const outer = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
  Object.assign(outer.querySelector("iframe")!, {
    contentDocument: miniDocument('<div id="lg-studio-canvas-render"><button data-component-type="ContinueButton" data-question-id="next">Next</button></div>') });
  const listeners: (() => void)[] = [], frames: (() => void)[] = [];
  let reads = 0;
  runInNewContext(questionCanvasScript, { document: outer, window: {
    __LG_INSPECTOR__: { on(name: string, fn: () => void) { if (name === "changes") listeners.push(fn); }, studio: {
      draftSection: () => { reads++; listeners.forEach(fn => fn()); return { content: { components: [] } }; } } },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(callback: () => void) { frames.push(callback); },
  } });
  listeners.forEach(fn => fn());
  let drawn = 0;
  while (frames.length && drawn < 50) { drawn++; frames.shift()!(); }
  expect({ reads, drawn }).toEqual({ reads: 0, drawn: 1 });
});
