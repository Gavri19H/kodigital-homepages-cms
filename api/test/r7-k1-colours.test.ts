import { readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { applyPartLooksToNodes } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
const fixture = (file: string) => JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/" + file + ".json", import.meta.url), "utf8"));
const sections: { section_name: string; public_id: string; content_json: string }[] = fixture("leadgen_sections");
const funnels: { quote_id: number; theme_json: string; frame_config_json: string }[] = fixture("leadgen_funnels");
const walk = funnels.find(f => f.quote_id === 16)!;
const fit = funnels.find(f => f.quote_id === 17)!;
const savedTheme = (row: typeof fit): ThemeRecord => fixture("kv/lg-funnel-themes")[JSON.parse(row.theme_json).theme_id];
const design = getFunnelDesign();
const baseFrame = () => JSON.parse(walk.frame_config_json);
const screen = (id: string) => sections.find(s => s.section_name.startsWith("Walk " + id + " "))!;
function parts(id: string): Part[] {
  function flatten(nodes: Part[]): Part[] { return nodes.flatMap(node => [node, ...flatten(node.children || [])]); }
  return flatten(JSON.parse(screen(id).content_json).components);
}
type Client = {
  select(node: Part): void;
  populate(entry: string, record: object, target: { owner: string; row?: number }): void;
  collect<T>(node: T): { record: T; changed: boolean };
  records(owner: string, provider: { read(): object; write(record: object): void }): void;
  saveOwners(): Promise<{ saved: string[] }>;
  changes(): unknown[];
};
beforeAll(() => {
  ensureDynamicRegistered();
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", { configurable: true,
    value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } });
});
afterAll(() => { Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"); vi.unstubAllGlobals(); });

function editor(entry: string, theme = savedTheme(walk)) {
  const document = miniDocument("<html><head></head><body>" + renderInspectorV2(
    { sectionPublicId: null, quoteId: walk.quote_id, live: true }, { entries: [entry] },
  ) + "</body></html>");
  const groups: Record<string, unknown> = {};
  const window = { location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {},
    __LG_STUDIO_DYN__: { _groups: groups, group(id: string, impl: unknown) { groups[id] = impl; } } };
  const ctx = createContext({ document, window, Event, setTimeout: window.setTimeout });
  if (entry === "part-text") runInContext(dynInspectorGroups().find(g => g.key === "highlight")!.script, ctx);
  if (entry === "part-card" || entry === "part-group") runInContext(dynInspectorGroups().find(g => g.key === "card_colour")!.script, ctx);
  const code = entry === "theme-progress" || entry === "part-defaults" ? themeScreenClientScript("theme") : inspectorClientScript();
  const ui: Client = new Script(code + "\nwindow.__LG_INSPECTOR__").runInContext(ctx);
  const write = vi.fn();
  ui.records("theme", { read: () => theme, write });
  ui.records("quote-area:progress", { read: () => ({}), write: vi.fn() });
  const field = (name: string) => document.querySelector('[data-insp-control="' + entry + '/' + name + '"]')!;
  function pick(name: string, value: string) {
    const box = field(name).querySelector("[data-insp-hex]")!;
    expect(box, name).toBeTruthy();
    box.value = value;
    box.fire("change");
  }
  return { ui, field, pick, write };
}

it("A2 Walk P2 can use #005CAB without altering its theme or rewriting a legacy colour on open", () => {
  const text = parts("P2").find(n => n.type === "TextBlock" && String(n.props?.text).startsWith("72"))!;
  const { ui, field, pick } = editor("part-text");
  ui.select(text);
  expect(ui.collect(text).changed).toBe(false);
  pick("style/text-colour", "#005CAB");
  const saved = ui.collect(text).record;
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  expect(renderComponent(saved, design)).toMatch(/color:#005cab/i);
  expect(field("style/text-colour").textContent).toContain("Off theme");
  const reload = editor("part-text");
  reload.ui.select(saved);
  expect(reload.field("style/text-colour").querySelector("[data-insp-hex]")!.value.toLowerCase()).toBe("#005cab");
  expect(reload.ui.collect(saved).changed).toBe(false);
  const legacy = { ...text, design_overrides: { featureColor: "#AAbBcC" } };
  reload.ui.select(legacy);
  expect(reload.ui.collect(legacy)).toEqual({ record: legacy, changed: false });
});

it("A2 Add to theme saves a reusable swatch once without changing an existing palette role", async () => {
  const text = parts("P2").find(n => n.type === "TextBlock" && String(n.props?.text).startsWith("72"))!;
  const { ui, field, pick, write } = editor("part-text");
  ui.select(text);
  const key = "style/text-colour";
  const add = field(key).querySelector("[data-insp-add-colour]")!;
  pick(key, "#1;bad!");
  expect(ui.collect(text).changed).toBe(false);
  pick(key, "005CAB");
  expect(await ui.saveOwners()).toEqual({ saved: [], failed: [] });
  add.click();
  add.click();
  expect(await ui.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
  const theme = savedTheme(walk);
  const swatches = { colours: ["#005cab"] };
  const saved = { ...theme, dyn: { ...theme.dyn, swatches } };
  expect(write).toHaveBeenCalledExactlyOnceWith(saved, ["dyn.swatches.colours"]);
  expect(validateThemeBody({ dyn: { swatches } }, theme).value).toBeTruthy();
  expect(validateThemeBody({ dyn: { swatches: { colours: ["#1;bad!"] } } }, theme).value).toBeFalsy();
  const reload = editor("part-text", saved);
  reload.ui.select(text);
  const host = reload.field(key).querySelector("[data-insp-own]")!;
  Object.assign(host, { open: true });
  host.fire("toggle");
  host.querySelector('[aria-label="Use #005cab"]')!.click();
  expect(renderComponent(reload.ui.collect(text).record, design)).toMatch(/color:#005cab/i);
  expect(await reload.ui.saveOwners()).toEqual({ saved: [], failed: [] });
});

it("A2 Walk 14 card accepts a custom solid, keeps the role field closed to raw hex, and reopens", () => {
  const card = parts("14").find(n => n.type === "CardPanel")!;
  const { ui, pick, field } = editor("part-card");
  ui.select(card);
  expect(ui.collect(card).changed).toBe(false);
  pick("style/card-colour", "#FFF3E6");
  field("style/strength").querySelector('[data-insp-option="Solid"]')!.click();
  pick("style/text-colour-on-the-card", "#E8913A");
  const saved = ui.collect(card).record;
  expect(saved.props).toMatchObject({ dyn: { card_colour: { colour: "own_fff3e6", strength: "solid", text: "own_e8913a" } } });
  expect(renderComponent(saved, design)).toMatch(/background:#fff3e6;.*color:#e8913a/i);
  const reload = editor("part-card");
  reload.ui.select(saved);
  expect(reload.field("style/card-colour").querySelector("[data-insp-hex]")!.value.toLowerCase()).toBe("#fff3e6");
  expect(reload.ui.collect(saved).changed).toBe(false);
});

const progress = "theme-progress";
it("A2/A21 Walk progress accepts exact fill and independent label colours, including on reload", () => {
  const { ui, field, pick } = editor(progress);
  const frame = baseFrame();
  ui.populate(progress, frame, { owner: "frame" });
  expect(ui.changes()).toEqual([]);
  expect(field("look/track-same-colour-as-chart-colours-track").textContent).toContain("Soft fill");
  pick("look/colour", "#DDE9F5");
  pick("look/active-and-completed-steps", "#0F1F3D");
  pick("look/upcoming-steps", "#7A90AB");
  const saved = ui.collect(frame).record;
  expect(saved.progress).toMatchObject({ color_role: "own_dde9f5", label_active: "own_0f1f3d", label_upcoming: "own_7a90ab" });
  expect(validateFrameConfig(saved).problems.filter(p => p.severity === "error")).toEqual([]);
  const reload = editor(progress);
  reload.ui.populate(progress, saved, { owner: "frame" });
  expect(reload.ui.collect(saved).changed).toBe(false);
  expect(reload.field("look/upcoming-steps").querySelector("[data-insp-hex]")!.value.toLowerCase()).toBe("#7a90ab");
});

it("A21 named steps draw the same active, done and upcoming colours in the canvas and live pack", () => {
  const config = baseFrame();
  Object.assign(config.progress, { color_role: "own_dde9f5", label_active: "own_0f1f3d", label_upcoming: "own_7a90ab" });
  const screens = ["04", "07", "19"].map(id => screen(id).public_id);
  const settings = { sections: { segments: screens.map((id, i) => ({ label: ["About you", "Your body", "Your plan"][i]!, screens: [id] })),
    hide_on: [], hide_unmapped: true } };
  const frame = renderQuoteFrame({ frame: effectiveFrame("centered", config).frame,
    effectiveTokens: resolveTokens(design, JSON.parse(walk.theme_json), null, savedTheme(walk)), sectionCount: 3,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
  const preview = withDynProgressPreview(frame, settings, screens, screens[1]!);
  const document = miniDocument("<html><body>" + frame + "</body></html>");
  document.readyState = "loading";
  const context = createContext({ window: new EventTarget(), document, HTMLElement: MiniNode, CustomEvent, matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }), console });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  runtime.c("boot", { config: { sections: screens.map(section_public_id => ({ section_public_id, components: [] })),
    dyn: { quote: { progress: settings } } }, current: () => 1, answers: () => ({}), sectionEl: () => null });
  const labels = document.querySelectorAll("[data-lg-dyn-seg]").map(el => el.children[0]!.style);
  expect(labels.map(s => [s.color, s.opacity])).toEqual([["#0f1f3d", "1"], ["#0f1f3d", "1"], ["#7a90ab", "1"]]);
  expect(document.querySelectorAll("[data-lg-dyn-seg]")[0]!.all().some(n => n.style.backgroundColor === "#dde9f5")).toBe(true);
  expect(preview.match(/color:#0f1f3d;font-weight:/g)).toHaveLength(2);
  expect(preview).toContain("color:#7a90ab;font-weight:500;opacity:1");
  expect(preview).toContain("background-color:#dde9f5");
});

it("A31 Walk-fit buttons keep their own colour on hover and press, or darken it, only on request", () => {
  const theme = savedTheme(fit);
  const { ui, field } = editor("part-defaults", theme);
  ui.populate("part-defaults", theme, { owner: "theme" });
  expect(ui.collect(theme).changed).toBe(false);
  const row = field("buttons/hover-and-pressed-colour");
  expect(row).toBeTruthy();
  for (const choice of ["Same", "Darker"]) {
    row.querySelector('[data-insp-option="' + choice + '"]')!.click();
    const saved = ui.collect(theme).record;
    expect(saved.button_defaults).toMatchObject({ hover: choice.toLowerCase() });
    expect(validateThemeBody({ button_defaults: saved.button_defaults }, theme).value).toBeTruthy();
    expect(validateTheme({ button_defaults: saved.button_defaults }).problems.filter(p => p.severity === "error")).toEqual([]);
    const css = funnelChromeCss(resolveTokens(design, JSON.parse(fit.theme_json), null, saved).design);
    expect(css).toContain(".lg-btn:is(:hover,:active)");
    expect(css).toContain(choice === "Same" ? "background:var(--lg-btn-bg, #A00101)" : "background:color-mix(in srgb,var(--lg-btn-bg, #A00101)");
    const reload = editor("part-defaults", saved);
    reload.ui.populate("part-defaults", saved, { owner: "theme" });
    expect(reload.ui.collect(saved).changed).toBe(false);
    expect(reload.field("buttons/hover-and-pressed-colour").querySelector('[aria-pressed="true"]')!.textContent).toBe(choice);
  }
  expect(funnelChromeCss(resolveTokens(design, JSON.parse(fit.theme_json), null, theme).design)).not.toContain(".lg-btn:is(:hover,:active)");
});

it("A2 an editor swatch alone never turns on the dynamic runtime for a classic funnel", () => {
  const config = { sections: [{ components: [] }] } as unknown as Parameters<typeof usesDynamic>[0];
  expect(usesDynamic(config, { swatches: { colours: ["#005cab"] } })).toBe(false);
  expect(usesDynamic(config, { swatches: { colours: ["#005cab"] }, toast: { place: "bottom" } })).toBe(true);
});

it("A2 Walk 34 paints a custom Trust icon without changing the default tick", () => {
  const badge = parts("34").find(p => p.type === "TextBlock" && p.props?.role === "reassurance")!;
  const { ui, pick } = editor("part-trust");
  ui.select(badge);
  pick("style/icon-colour", "#2bae8e");
  const saved = ui.collect(badge).record;
  expect(renderComponent(saved, design)).toMatch(/class="lg-badge-icon"[^>]*color:#2bae8e/i);
  expect(renderComponent(badge, design)).not.toMatch(/class="lg-badge-icon"[^>]*color:#2bae8e/i);
});

it("A2 a badge added to a logo strip uses the chosen icon colour in the canvas and visitor pack", () => {
  const look = { badges: [{ icon: "✓", text: "Secure" }] };
  const node: Part = { type: "LogoStrip", question_id: "trust", props: { logos: [], dyn: { trust_look: look } } };
  const { ui, pick } = editor("part-trust");
  ui.select(node);
  pick("style/icon-colour", "#2bae8e");
  const saved = ui.collect(node).record;
  const html = renderComponent(saved, design);
  const icon = /class="lg-trustbar-icon"[^>]*color:#2bae8e/i;
  expect(withPlainMediaUrls(() => renderComponent(saved, design))).toMatch(icon);
  const document = miniDocument('<html><head><style id="lg-trust-display-style"></style></head><body>' + html + '</body></html>');
  const el = document.querySelector(".lg-logo-strip")!;
  const insertAdjacentHTML = vi.fn();
  Object.assign(el, { insertAdjacentHTML });
  const register = vi.fn();
  new Script(LG_DYN_PACKS["r6-p06-trust"]!.js).runInNewContext({ document, window: { __LG_DYN__: { register } } });
  register.mock.calls[0]![1].decorateComponent({ type: node.type, dyn: node.props!.dyn }, el);
  expect(insertAdjacentHTML).toHaveBeenCalledWith("beforeend", expect.stringMatching(icon));
});

it("A2 Walk P2 text selections keep custom highlight colours in the editor and the rendered copy", () => {
  const text = parts("P2").find(n => n.type === "TextBlock" && String(n.props?.text).startsWith("72"))!;
  const { ui, field, pick } = editor("part-text");
  ui.select(text);
  const buttons = "content/highlight-words/btns-1";
  const body = field("content/text").querySelector("textarea")!;
  Object.assign(body, { selectionStart: 0, selectionEnd: 2 });
  pick(buttons, "#005cab");
  field(buttons).querySelector("[data-l3-highlight-add]")!.click();
  const saved = ui.collect(text).record;
  expect(saved.props).toMatchObject({ dyn: { highlight: { colours: { "72": "own_005cab" } } } });
  expect(renderComponent(saved, design)).toContain("#005cab");
  const reload = editor("part-text");
  reload.ui.select(saved);
  expect(reload.field("content/highlight-words/highlighted").textContent).toContain("#005CAB");
  expect(reload.ui.collect(saved).changed).toBe(false);
});

it("A2 Walk Track includes Page and Soft fill without rewriting the shared chart theme", () => {
  const { ui, field } = editor(progress);
  ui.populate(progress, baseFrame(), { owner: "frame" });
  const track = field("look/track-same-colour-as-chart-colours-track");
  const options = track.querySelectorAll("option");
  expect(options.some(o => o.textContent === "Soft fill")).toBe(true);
  expect(options.some(o => o.textContent.includes("Page") && o.value.toLowerCase() === savedTheme(walk).roles.page_bg.toLowerCase())).toBe(true);
  expect(ui.changes()).toEqual([]);
});

it("A2 pop-up panels can copy any of the 14 theme colours with a contrasting foreground", () => {
  const { ui, field } = editor("part-exit-offer");
  const record = { rules: [{ id: "first", popup: screen("P2").public_id, trigger: { kind: "manual" }, where: [], once: true }] };
  ui.populate("part-exit-offer", record, { owner: "quote-area:popups", row: 0 });
  const picker = field("style/panel-colour").querySelector("[data-insp-own]")!;
  Object.assign(picker, { open: true });
  picker.fire("toggle");
  expect(picker.querySelectorAll("[data-insp-copy-role]")).toHaveLength(14);
  picker.querySelector('[data-insp-copy-role="accent"]')!.click();
  const hex = savedTheme(walk).roles.accent.toLowerCase();
  expect(ui.collect(record).record.rules[0]).toMatchObject({ panel: "own_" + hex.slice(1) });
});

it("A2 progress custom fills preserve the percent stripe and image marker backgrounds", () => {
  for (const [style, icon, disc] of [["percent", "dot", false], ["icon_on_track", "custom", false], ["icon_on_track", "dot", true]] as const) {
    const config = baseFrame();
    Object.assign(config.progress, { color_role: "own_dde9f5", style, icon, icon_media_id: "media/mark.png" });
    const frame = renderQuoteFrame({ frame: effectiveFrame("centered", config).frame, sectionCount: 3,
      effectiveTokens: resolveTokens(design), sectionsHtml: "", bannersMountHtml: "",
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
    expect(frame).toContain("background-color:#dde9f5");
    expect(frame.includes(".lg-progress-fill::after{background-color:#dde9f5")).toBe(disc);
  }
});

it.each(["14", "15", "35"])("X2 A2 Walk %s picking an exact card colour also selects Solid and still allows a tint", id => {
  const card = parts(id).find(n => n.type === "CardPanel")!;
  const { ui, pick, field } = editor("part-card");
  ui.select(card);
  expect(ui.collect(card).changed).toBe(false);
  pick("style/card-colour", "#FFF3E6");
  const saved = ui.collect(card).record;
  expect(saved.props).toMatchObject({ dyn: { card_colour: { colour: "own_fff3e6", strength: "solid" } } });
  expect(renderComponent(saved, design)).toMatch(/background:#fff3e6/i);
  expect(field("style/strength").querySelector('[aria-pressed="true"]')?.textContent).toBe("Solid");
  field("style/strength").querySelector('[data-insp-option="Light tint"]')!.click();
  const tint = ui.collect(card).record;
  expect(tint.props).toMatchObject({ dyn: { card_colour: { colour: "own_fff3e6" } } });
  expect(renderComponent(tint, design)).toContain("color-mix");
  const reload = editor("part-card");
  reload.ui.select(tint);
  expect(reload.ui.collect(tint)).toEqual({ changed: false, record: tint });
});

it("X2 A2 Walk 01 exact Text box colour is solid on pick and can be tinted explicitly", () => {
  const part = parts("01").find(n => n.props?.role === "category_label")!;
  const { ui, pick, field } = editor("part-text");
  ui.select(part);
  field("style/background").querySelector('[data-insp-option="Soft box in a theme colour"]')!.click();
  pick("style/box-colour", "#0F1F3D");
  const saved = ui.collect(part).record;
  expect(renderComponent(saved, design)).toMatch(/background:#0f1f3d/i);
  expect(saved.props).toMatchObject({ dyn: { text_look: { box_strength: "solid" } } });
  field("style/box-strength").querySelector('[data-insp-option="Light tint"]')!.click();
  expect(renderComponent(ui.collect(part).record, design)).toContain("color-mix");
});

it("X2 A2 Walk 16 Group uses the same exact fill as a Card without touching its children", () => {
  const content = JSON.parse(screen("16").content_json) as { components: Part[] };
  const group = content.components.find(n => n.type === "Stack")!;
  const { ui, pick, field } = editor("part-group");
  ui.select(group);
  expect(ui.collect(group).changed).toBe(false);
  expect(field("style/card-colour").hidden).toBe(true);
  field("style/background").querySelector('[data-insp-option="Card"]')!.click();
  expect(field("style/card-colour").hidden).toBe(false);
  pick("style/card-colour", "#FEF6D2");
  const saved = ui.collect(group).record;
  expect(saved.props).toMatchObject({ background: "card", dyn: { card_colour: { colour: "own_fef6d2", strength: "solid" } } });
  expect(saved.children).toEqual(group.children);
  expect(saved.conditional).toEqual(group.conditional);
  expect(renderComponent(saved, design)).toMatch(/background:#fef6d2/i);
  // Walk 16's Stack is conditional on the birth year dropdown above it.
  content.components[content.components.indexOf(group)] = saved;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("X2 A3 Walk 34 exposes the Text settings directly on the selected badge and can turn it back into text", () => {
  const badge = parts("34").find(n => n.props?.role === "reassurance")!;
  const { ui, field, pick } = editor("part-trust");
  ui.select(badge);
  expect(ui.collect(badge)).toEqual({ changed: false, record: badge });
  const choose = (id: string, name: string) => {
    expect(field(id)?.hidden, id).toBe(false);
    field(id).querySelector('[data-insp-option="' + name + '"]')!.click();
  };
  choose("style/background", "None");
  choose("style/weight", "Semi-bold");
  field("style/size").querySelector("[data-exact-custom]")!.click();
  const size = field("style/size").querySelector('[data-inline-key="size"]')!;
  size.value = "14";
  size.fire("input");
  pick("style/text-colour", "#48BB78");
  const saved = ui.collect(badge).record;
  const html = renderComponent(saved, design);
  expect(html).not.toMatch(/✓|lg-badge-icon|class="lg-badge"|background:|border:/);
  expect(html).toContain('<span class="lg-badge-text">Your plan is ready!</span>');
  expect(html).toContain("font-size:14px");
  expect(html).toContain("font-weight:600");
  expect(html).toMatch(/color:#48bb78/i);
  expect(withPlainMediaUrls(() => renderComponent(saved, design))).toBe(html);
  // A local None must keep all the funnel's default pill fields off this TextBlock.
  const defaults = { "part-trust": { "props.dyn.text_look.background": "soft_box_theme_colour",
    "props.dyn.text_look.box_shape": "pill", "props.dyn.text_look.box_colour": "success" } };
  expect(applyPartLooksToNodes([badge], defaults)[0]?.props).toMatchObject({ dyn: { text_look: { box_shape: "pill" } } });
  expect(applyPartLooksToNodes([saved], defaults)[0]).toEqual(saved);
  const reopen = editor("part-trust");
  reopen.ui.select(saved);
  expect(reopen.ui.collect(saved)).toEqual({ changed: false, record: saved });
  expect(reopen.field("style/background").querySelector('[aria-pressed="true"]')?.textContent).toBe("None");
  reopen.field("content/role").querySelector('[data-insp-option="Helper"]')!.click();
  const helper = reopen.ui.collect(saved).record;
  expect(helper.props?.role).toBe("helper");
  expect(helper.props).not.toHaveProperty("icon");
  expect(validateSectionContent({ components: [helper] }).errors).toEqual([]);
});

it("X2 A3 Walk 04 can change a Text to Reassurance and return to its previous role after reload", () => {
  const original = parts("04").find(n => n.props?.role === "body")!;
  const text = editor("part-text");
  text.ui.select(original);
  text.field("content/role").querySelector('[data-insp-option="Reassurance"]')!.click();
  const saved = text.ui.collect(original).record;
  const badge = editor("part-trust");
  badge.ui.select(saved);
  expect(badge.ui.collect(saved).changed).toBe(false);
  expect(badge.field("content/role")?.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Reassurance");
  badge.field("content/role").querySelector('[data-insp-option="Body"]')!.click();
  expect(badge.ui.collect(saved).record).toEqual(original);
});

it("X2 A2 Walk-fit can switch from Thin bar back to Counter + bar and reload its literal Track", () => {
  const record = savedTheme(fit);
  const newTheme = { ...record, dyn: { ...record.dyn, visuals: { ...record.dyn?.visuals, track: "#e5e8e9" } } };
  const { ui, field } = editor(progress, newTheme);
  const frame = JSON.parse(fit.frame_config_json);
  ui.populate(progress, frame, { owner: "frame" });
  expect(ui.collect(frame).changed).toBe(false);
  const style = field("style/style");
  expect(style.querySelector('[aria-pressed="true"]')?.textContent).toContain("Counter + bar");
  style.querySelector('[data-insp-option="Thin bar"]')!.click();
  expect(ui.collect(frame).record.progress.style).toBe("bar");
  style.querySelector('[data-insp-option="Counter + bar"]')!.click();
  expect(ui.collect(frame).record).toEqual(frame);
  const select = field("look/track-same-colour-as-chart-colours-track").querySelector("select")!;
  expect(select.querySelectorAll("option").find(opt => opt.value === select.value)?.textContent).toBe("Off theme · #E5E8E9");
});
