import { studioEvents } from "./helpers/mini-dom";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { field } from "../src/public/leadgen/dynamic/l4/continue-timing";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

const rows: { section_name: string; content_json: string; continue_timing_json: string | null }[] =
  JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
type Section = { content: { components: Part[] }; continue_mode: string; continue_timing?: Record<string, unknown> };
function screen(name: string): Section {
  const row = rows.find(r => r.section_name.startsWith(name + " "))!;
  return { content: JSON.parse(row.content_json), continue_mode: "button",
    ...(row.continue_timing_json && { continue_timing: JSON.parse(row.continue_timing_json) }) };
}
const parts = (name: string, type = "ContinueButton") => flattenComponents(screen(name).content.components).filter(p => p.type === type);
function sheet(nodes: Part[]) {
  const config = { sections: [{ components: projectSectionComponents(nodes) }] } as LeadgenPublicConfig;
  return dynamicPageCss(config, null, resolveTokens(design).roles);
}
function markup(nodes: Part[]) {
  return renderSectionComponents(nodes, design, { picture_branding: null, headline_text: "", subheadline_text: null, continue_placement: "below_unit" });
}
beforeAll(ensureDynamicRegistered);
afterEach(() => { vi.useRealTimers(); });

type Hooks = {
  boot(engine: object): void;
  screenEnter(index: number, section: Section, root: MiniNode): void;
  screenLeave(index: number): void;
  beforeNext(index: number): boolean | undefined;
};
function pack(name: string, document: ReturnType<typeof miniDocument>, MutationObserver?: unknown) {
  const register = vi.fn<(_lane: string, hooks: Hooks) => void>();
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register } });
  runInNewContext(LG_DYN_PACKS[name]!.js, {
    window, document, setTimeout, clearTimeout, performance, MutationObserver,
    getComputedStyle: () => ({ visibility: "visible" }),
  });
  return register.mock.calls[0]![1];
}

type Client = {
  populate(entry: string, record: Section | Part, opts: { owner: string }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  records(name: string, provider: object): void;
  collectOwners(): { record: Section }[];
  studio: object;
};
function edit(section: Section, button?: Part) {
  const entry = button ? "part-button" : "section-settings";
  const doc = miniDocument(renderInspectorV2({ quoteId: null, sectionPublicId: null, live: true }, { entries: [entry] }));
  const group = dynInspectorGroups().find(g => g.key === "continue_timing")!;
  const registry: Record<string, unknown> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: registry, group(k: string, value: unknown) { registry[k] = value; } } };
  const ui: Client = runInNewContext(group.script + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
    document: doc, window, selectedNode: () => button,
    setContinueMode: (mode: string) => { section.continue_mode = mode; },
    walkTree(nodes: Part[], _depth: number, visit: (node: Part) => void) { flattenComponents(nodes).forEach(visit); },
  });
  ui.studio = { ...studioEvents, state: () => section, selected: () => button };
  if (button) ui.records("section", { label: "Section", read: () => section, write: vi.fn() });
  ui.populate(entry, button ?? section, { owner: button ? "part" : "section" });
  function row(key: string) {
    const el = doc.querySelectorAll("[data-insp-control]").find(el => el.getAttribute("data-insp-control")?.endsWith("/" + key));
    expect(el, key).toBeDefined();
    return el!;
  }
  const chip = (key: string, label: string) => row(key).querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label)!;
  function enter(key: string, value: string | boolean) {
    const input = row(key).querySelector("[data-insp-input]")!;
    if (typeof value === "boolean") input.checked = value;
    else input.value = value;
    input.fire("input");
  }
  return { row, chip, enter, ui };
}

it("A9 edits Walk 34's pinned insets, fade and label, saves and reopens without seeding an untouched button", async () => {
  const section = screen("Walk 34");
  const button = parts("Walk 34")[0]!;
  const { enter, ui, chip } = edit(section, button);
  expect(ui.collect(button)).toEqual({ record: button, changed: false });
  enter("side-inset-when-pinned", "20");
  enter("bottom-inset-when-pinned", "16");
  enter("maximum-pinned-width", "448");
  enter("white-fade-behind-the-button", true);
  enter("label-size", "17");
  chip("label-weight", "Bold").click();
  const node = ui.collect(button).record;
  expect(node.props?.dyn).toMatchObject({ stick: { to: "bottom" }, button_look: {
    inset_px: 20, bottom_px: 16, max_width_px: 448, fade: true, label_px: 17, label_weight: 700,
  } });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const db = createDb();
  try {
    const saved = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Pinned", activity: "quote_funnel", vertical: "life", headline_text: "Ready", content_json: { components: [node] },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    const again = await call(db, "GET", "/api/admin/leadgen/sections/" + saved.json.public_id);
    const stored = (again.json.content_json as Section["content"]).components[0]!;
    const opened = edit(section, stored);
    expect(opened.row("label-size").querySelector("[data-insp-input]")!.value).toBe("17");
    expect(opened.ui.collect(stored).changed).toBe(false);
    for (const html of [markup([stored]), withPlainMediaUrls(() => markup([stored]))]) {
      expect(html).toContain("--lg-pin-inset:20px");
      expect(html).toContain("--lg-pin-bottom:16px");
      expect(html).toContain("--lg-pin-max:448px");
      expect(html).toContain("data-lg-pin-fade");
      expect(html).toContain("font-size:17px");
      expect(html).toContain("font-weight:700");
    }
    expect(sheet([stored])).toMatch(/data-lg-pin-fade[^{}]*\{[^}]*linear-gradient/);
    const content = { components: [stored] };
    expect(studioCanvasDocument(content, design)).toContain("--lg-pin-width:");
    for (const viewport of ["mobile", "desktop"]) {
      const result = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
        content_json: content, continue_mode: "button", viewport, runtime: true, picture_editor: true,
      });
      expect(result.status).toBe(200);
      const preview = result.json.preview as { css: string; html: string; events_html: string };
      for (const doc of [preview.css + preview.html, preview.events_html]) {
        expect(doc).toContain("--lg-pin-inset:20px");
        expect(doc).toContain("--lg-pin-width:");
        expect(doc).toContain("font-size:17px");
      }
    }
  } finally { db.close(); }
});

it("A41 WF 05 is pinned before the lazy pack and its screen transform cannot trap the fixed button", () => {
  const nodes = parts("WF 05");
  expect(markup(nodes)).toContain('data-lg-pin="bottom"');
  expect(sheet(nodes)).toMatch(/data-lg-pin[^{}]*\{[^}]*position:fixed/);
  expect(sheet(nodes)).toMatch(/data-lg-screen-in[^{}]*:has\([^{}]*data-lg-pin[^{}]*\{[^}]*transform:none!important/);
  expect(sheet(nodes)).toContain("animation-name:lg-pin-screen");
  expect(markup(parts("Walk 10"))).not.toContain("data-lg-pin");
});

it.each([["Walk 06", 4000, 5], ["Walk 12", 3500, 5], ["Walk 18", 3200, 9]] as const)(
  "A10 %s starts empty at its motion reveal and keeps the screen deadline", async (name, delay, remaining) => {
    vi.useFakeTimers();
    const section = screen(name);
    const doc = miniDocument('<section data-lg-section>' + markup(section.content.components) + '</section>');
    const root = doc.querySelector("section")!;
    const button = root.querySelector("[data-lg-continue]")!;
    expect(button.getAttribute("data-lg-motion")).toBe("pending");
    const notify = new Map<string, () => void>();
    class Observer {
      constructor(private cb: () => void) {}
      observe(_el: unknown, options: { attributeFilter: string[] }) { for (const attr of options.attributeFilter) notify.set(attr, this.cb); }
      disconnect() { notify.clear(); }
    }
    const hooks = pack("l4-timing", doc, Observer);
    doc.createElement = tag => {
      const el = new MiniNode(tag);
      Object.assign(el.style, { setProperty: (k: string, v: string) => { el.style[k] = v; } });
      return el;
    };
    Object.assign(button, { getClientRects: () => [{}] });
    const next = vi.fn();
    hooks.boot({ current: () => 0, sectionEl: () => root, next, config: { sections: [section] } });
    hooks.screenEnter(0, section, root);
    try {
      await vi.advanceTimersByTimeAsync(delay);
      expect(button.querySelector("[data-l4-fill]")).toBeNull();
      button.setAttribute("data-lg-motion", "in");
      notify.get("data-lg-motion")!();
      const fill = button.querySelector("[data-l4-fill]")!;
      expect(fill.style["--lg-l4-fill-time"]).toBe(remaining + "s");
      expect(fill.style.transitionDelay).toBeFalsy();
      await vi.advanceTimersByTimeAsync(remaining * 1000 - 1);
      expect(next).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(next).toHaveBeenCalledTimes(1);
    } finally { hooks.screenLeave(0); }
  },
);

it.each(["Walk 10", "Walk 11", "Walk 34", "WF 05"])("A11 %s edits the same gate on a button or the section's default Continue", name => {
  for (const implicit of [false, true]) {
    const section = screen(name);
    const button = implicit ? undefined : parts(name)[0]!;
    if (implicit) section.content.components = section.content.components.filter(p => p.type !== "ContinueButton");
    const { ui, row, chip } = edit(section, button);
    expect(ui.collectOwners()).toEqual([]);
    const valid = "When the answers on this screen are valid";
    chip("can-be-tapped", valid).click();
    expect(row("until-then").hidden).toBe(false);
    expect(chip("until-then", "Dimmed").getAttribute("aria-pressed")).toBe("true");
    chip("until-then", "Hidden").click();
    const changed = button ? ui.collectOwners()[0]!.record : ui.collect(section).record;
    expect(changed.continue_timing).toEqual({ mode: "valid_answers", wait: "hidden" });
    expect(field.validate(changed.continue_timing)).toEqual([]);
    const again = edit(changed, button);
    expect(again.chip("can-be-tapped", valid).getAttribute("aria-pressed")).toBe("true");
    expect(again.chip("until-then", "Hidden").getAttribute("aria-pressed")).toBe("true");
    expect(again.ui.collectOwners()).toEqual([]);
    expect(again.ui.collect(button ?? changed).changed).toBe(false);
  }
});

it("A11 keeps section timing and the Continue controls in sync when a gate replaces a timer and vice versa", async () => {
  const section = screen("Walk 10");
  section.continue_timing = { mode: "timer", seconds: 7 };
  const { chip, row, ui } = edit(section);
  const timer = row("when-to-move-on").querySelector('[data-l4="move-on"][value="timer"]')!;
  expect(timer.checked).toBe(true);
  chip("can-be-tapped", "When the answers on this screen are valid").click();
  expect(timer.checked).toBe(false);
  chip("until-then", "Hidden").click();
  expect(ui.collect(section).record.continue_timing).toEqual({ mode: "valid_answers", wait: "hidden" });
  timer.checked = true;
  timer.fire("change");
  await Promise.resolve();
  expect(row("until-then").hidden).toBe(true);
  expect(ui.collect(section).record.continue_timing).toEqual({ mode: "timer", seconds: 7 });
});

it.each(["dimmed", "hidden"])("A11 saves a %s gate and releases both implicit and authored Continue on revalidation", async wait => {
  const section = screen("Walk 10");
  const { chip, ui } = edit(section);
  chip("can-be-tapped", "When the answers on this screen are valid").click();
  chip("until-then", wait === "hidden" ? "Hidden" : "Dimmed").click();
  const changed = ui.collect(section).record;
  const db = createDb();
  try {
    const saved = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Answers", activity: "quote_funnel", vertical: "life", headline_text: "Ready",
      content_json: changed.content, continue_mode: "button", continue_timing: changed.continue_timing,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    const again = await call(db, "GET", "/api/admin/leadgen/sections/" + saved.json.public_id);
    expect(again.json.continue_timing).toEqual(changed.continue_timing);
    for (const implicit of [true, false]) {
      const nodes = changed.content.components.filter(p => !implicit || p.type !== "ContinueButton");
      const doc = miniDocument('<section data-lg-section>' + markup(nodes) + '</section>');
      const root = doc.querySelector("section")!;
      const button = root.querySelector("[data-lg-continue]")!;
      let valid = false, recheck!: () => void;
      const hooks = pack("l4-timing", doc);
      // A previous nested gate must not override the Button panel's saved appearance.
      const screenConfig = { ...changed, dyn: { continue_timing: { mode: "valid_answers" } } };
      hooks.boot({ sectionEl: () => root, config: { sections: [screenConfig] }, pageValid: () => valid,
        onRecheck: (fn: () => void) => { recheck = fn; } });
      hooks.screenEnter(0, screenConfig, root);
      for (valid of [false, true, false, true]) {
        recheck();
        expect(button.hasAttribute("disabled")).toBe(!valid);
        expect(button.hasAttribute("data-l4-answer-hidden")).toBe(!valid && wait === "hidden");
        expect(button.getAttribute("aria-disabled")).toBe(valid ? null : "true");
        expect(hooks.beforeNext(0)).toBe(valid ? undefined : false);
      }
      hooks.screenLeave(0);
    }
  } finally { db.close(); }
});

it("A23/A24 suppresses the tap overlay and automatic choice ring on dynamic Walk 01 and WF 01 only", () => {
  for (const name of ["Walk 01", "WF 01"]) {
    const css = sheet(screen(name).content.components);
    expect(css).toMatch(/\.lg-btn[^{}]*\.lg-card[^{}]*\{[^}]*-webkit-tap-highlight-color:transparent/);
    expect(css).toMatch(/:not\(\[data-lg-keyboard\]\)[^{}]*\[data-lg-choice\]:focus-visible\{outline:none/);
  }
  const classic = funnelChromeCss(design);
  expect(classic).not.toContain("tap-highlight");
  expect(classic).toContain(".lg-card:focus-visible");
  const doc = miniDocument('<main id="lg-funnel-root"></main>');
  const root = doc.getElementById("lg-funnel-root")!;
  pack("l3-prefetch", doc).boot({});
  expect(root.hasAttribute("data-lg-keyboard")).toBe(false);
  doc.documentElement.fire("keydown");
  expect(root.hasAttribute("data-lg-keyboard")).toBe(true);
  doc.documentElement.fire("pointerdown");
  expect(root.hasAttribute("data-lg-keyboard")).toBe(false);
});

it.each(["Walk P1", "Walk P2", "Walk 38", "Walk 43"])("A37 %s draws saved button styles before hydration and in the script-free canvas", name => {
  const node = parts(name).at(-1)!;
  const dyn = node.props!.dyn as Record<string, unknown>;
  dyn.button_look = { look: "text_link", width: "fit", letters: "caps_spaced" };
  for (const html of [markup([node]), withPlainMediaUrls(() => markup([node]))]) {
    expect(html).toContain('data-l4-look="text_link"');
    expect(html).toContain('data-l4-width="fit"');
    expect(html).toContain('data-l4-letters="caps_spaced"');
  }
  const css = sheet([node]);
  expect(css).toContain("text-decoration:underline");
  expect(css).toContain("text-transform:uppercase");
  expect(css).toContain("width:fit-content");
  const canvas = studioCanvasDocument({ components: [node] }, design);
  expect(canvas).toContain('data-l4-look="text_link"');
  expect(canvas).toContain('data-l4-letters="caps_spaced"');
  expect(canvas).toContain('data-l4-width="fit"');
});

it("A37 Walk 43 puts each validated store icon before the outlined, fitted label", () => {
  for (const [index, node] of parts("Walk 43").slice(0, 2).entries()) {
    const dyn = node.props!.dyn as Record<string, unknown>;
    dyn.button_look = { look: "outline", width: "fit" };
    Object.assign(dyn.button_action as object, { icon: { name: index ? "google-play" : "apple", place: "left" } });
    for (const html of [markup([node]), withPlainMediaUrls(() => markup([node]))]) {
      expect(html).toMatch(/class="lg-l4-icon"[^>]*><svg.*<span class="lg-btn-label"/);
      expect(html).toContain('data-l4-look="outline"');
    }
  }
});

it("A37 Walk 40 draws box edges even over an underline theme", () => {
  const nodes = parts("Walk 40", "FreeTextQuestion");
  for (const node of nodes) node.props!.dyn = { ...node.props!.dyn as object, field_appearance: { look: "box" } };
  const preview = studioCanvasDocument({ components: nodes }, design);
  for (const doc of [preview, sheet(nodes) + markup(nodes)]) {
    expect(doc).toMatch(/<input [^>]*data-p03-look="box"/);
    expect(doc).toMatch(/data-p03-look="box"[^{}]*\{[^}]*border-style:solid/);
  }
});

it("A37 Walk 34 centres the picture itself and runs Pop from zero scale", () => {
  const picture = parts("Walk 34", "ImageBlock")[0]!;
  picture.layout = { ...picture.layout, align: "center" };
  for (const html of [markup([picture]), withPlainMediaUrls(() => markup([picture]))]) {
    expect(html).toContain("margin-inline:auto");
    expect(html).toContain('data-lg-picture-pop');
  }
  expect(sheet([picture])).toMatch(/data-lg-picture-pop[^{}]*\{[^}]*scale\(0\)/);
});

it("preserves the original Studio's canvas bytes for dynamic Walk button, field and picture settings", () => {
  const button = parts("Walk 43")[0]!;
  const dyn = button.props!.dyn as Record<string, unknown>;
  dyn.button_look = { look: "outline", letters: "caps_spaced", width: "fit" };
  dyn.stick = { to: "bottom" };
  Object.assign(dyn.button_action as object, { icon: { name: "apple", place: "left" } });
  const input = parts("Walk 40", "FreeTextQuestion")[0]!;
  input.props!.dyn = { ...input.props!.dyn as object, field_appearance: { look: "box" } };
  const picture = parts("Walk 34", "ImageBlock")[0]!;
  const html = studioCanvasDocument({ components: [picture, input, button] }, design,
    { headline_text: "", subheadline_text: null }, undefined, true);
  // Captured with the same inputs on 55152286.
  expect(createHash("sha256").update(html).digest("hex")).toBe("2e31fced2f6542ec3723a4472ff5f601b3505d620711dc29faf7fe658aadef23");
});

it("X4 A9 Walk 06 side inset uses the viewport on phones and a 448 px cap outside the desktop section", () => {
  const button = parts("Walk 06")[0]!;
  const { chip, enter, ui } = edit(screen("Walk 06"), button);
  chip("position", "Stuck to the bottom").click();
  enter("side-inset-when-pinned", "20");
  const pinned = ui.collect(button).record;
  expect(markup([pinned])).toContain("--lg-pin-inset:20px");
  for (const css of [sheet([pinned]), studioCanvasDocument({ components: [pinned] }, design)]) {
    expect(css).toContain("--lg-pin-max:448px");
    expect(css).toMatch(/width:var\(--lg-pin-width\)!important;max-width:none!important/);
  }
  enter("maximum-pinned-width", "500");
  expect(markup([ui.collect(button).record])).toContain("--lg-pin-max:500px");
  expect(markup([parts("Walk 34")[0]!])).not.toContain("--lg-pin-max");
});

it("X4 A26 Walk 02 Text link skips the fill but still advances on its saved timer", async () => {
  vi.useFakeTimers();
  const section = screen("Walk 02");
  const button = section.content.components.find(node => node.type === "ContinueButton")!;
  const { chip, ui } = edit(section, button);
  chip("look", "Text link").click();
  const saved = ui.collect(button).record;
  const doc = miniDocument('<section data-lg-section>' + markup([saved]) + '</section>');
  const root = doc.querySelector("section")!;
  const link = root.querySelector("[data-lg-continue]")!;
  expect(link.getAttribute("data-l4-look")).toBe("text_link");
  Object.assign(link, { getClientRects: () => [{}] });
  doc.createElement = tag => {
    const el = new MiniNode(tag);
    Object.assign(el.style, { setProperty: (k: string, v: string) => { el.style[k] = v; } });
    return el;
  };
  const hooks = pack("l4-timing", doc);
  const next = vi.fn();
  hooks.boot({ current: () => 0, sectionEl: () => root, next, config: { sections: [section] } });
  hooks.screenEnter(0, section, root);
  try {
    await vi.advanceTimersByTimeAsync(6999);
    expect(link.querySelector("[data-l4-fill]")).toBeNull();
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
  } finally { hooks.screenLeave(0); }
});
