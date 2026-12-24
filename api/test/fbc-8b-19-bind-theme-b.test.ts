import { existsSync, readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { collect, load } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { FUNNEL_TOKEN_ROLE_LABELS, resolveTokens, validateTheme, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { toastGroup } from "../src/public/leadgen/dynamic/l5/looks";
import { motionThemeGroup } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { visualsThemeGroup } from "../src/public/leadgen/dynamic/l6/theme-visuals";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { checkoutThemeGroup } from "../src/public/leadgen/dynamic/l9/theme";
import localFunnels from "./fixtures/fbc-8a-live-themes.json";
import { walkFit } from "./fixtures/prod-config-fixture/r7-render.json";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
type Owner = "theme" | "funnel-theme" | "frame";
interface Client {
  populate(entry: string, record: object | null, target: { owner: Owner }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): { owner: Owner; paths: string[]; record: unknown }[];
  records(owner: Owner, provider: { read(): object | Promise<object>; save(record: object): void }): void;
}
const screens = ["theme-templates", "theme-popups", "theme-charts", "theme-library", "part-defaults"];
const templates = "theme-templates/templates/";
const popups = "theme-popups/pop-up-frame/";
const charts = "theme-charts/charts/";
const parts = "part-defaults/";
const library = "theme-library/";
// Short messages › Stays for is bound since P15 (KR6-P15-07, dyn.answer_messages.seconds).
const staysFor = parts + "short-messages/stays-for";

const snapshot = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const savedCopy = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-2/kv/lg-funnel-themes.json", import.meta.url);
const requireCopy = process.env.REQUIRE_LIVE_COPY === "1";
const read = (url: URL) => JSON.parse(readFileSync(url, "utf8"));
const manifest = new URL("manifest.json", snapshot);
const pages: { funnel_ids: number[] }[] = existsSync(manifest) || requireCopy ? read(manifest).published_pages
  : [{ funnel_ids: [12, 25] }, { funnel_ids: [15, 28, 30] }, { funnel_ids: [18] }, { funnel_ids: [37, 38] }];
const ids = new Set(pages.flatMap(page => page.funnel_ids));
const rows: typeof localFunnels = existsSync(manifest) || requireCopy ? read(new URL("leadgen_funnels.json", snapshot)) : localFunnels;
const live = rows.filter(row => ids.has(row.id));
const sample: ThemeRecord = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#123456", accent: "#DD6611", page_bg: "#FFFFFF", card: "#F4F3F0",
    text: "#112233", success: "#007733", error: "#AA3322" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const html = new Map<string, string>();
const scripts = new Map<string, Script>();
beforeAll(() => {
  ensureDynamicRegistered();
  for (const owner of ["theme", "funnel-theme"] as const) scripts.set(owner, new Script(themeScreenClientScript(owner)));
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"); });

const openTarget = { quote_public_id: "q", funnel_public_id: "f", selected_variant: "v" };
function ui(entry: string, owner: Owner, fetch?: typeof globalThis.fetch, target = openTarget, parsed?: () => void) {
  if (!html.has(entry)) html.set(entry, renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
  const boot = '<script type="application/json" id="lg-quote-data">' + JSON.stringify(target) + '</script>';
  const document = miniDocument("<html><body>" + boot + html.get(entry) + "</body></html>");
  const window = { location: { hash: "", search: "" }, confirm: vi.fn(() => true), prompt: vi.fn<() => string | null>(() => null),
    addEventListener() {}, setTimeout, clearTimeout };
  class DOMParser {
    parseFromString(markup: string) {
      const document = miniDocument(markup);
      parsed?.();
      return document;
    }
  }
  scripts.get(owner === "frame" ? "funnel-theme" : owner)!.runInNewContext({ document, window, Event, FormData, fetch, setTimeout, DOMParser });
  const client = (window as typeof window & { __LG_INSPECTOR__: Client }).__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector('[data-insp-control="' + id + '"]')!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  return {
    client, document, field, input, confirm: window.confirm, prompt: window.prompt, open: (record: object | null) => client.populate(entry, record, { owner }),
    press(id: string, caption: string) {
      const button = field(id).querySelectorAll("button").find(node => node.getAttribute("aria-label") === caption || node.textContent === caption);
      expect(button, caption).toBeDefined(); expect(button!.disabled, id).toBe(false); button!.click();
    },
    edit(id: string, value: string) { const node = input(id); node.value = value; node.fire(node.tagName === "SELECT" ? "change" : "input"); },
  };
}
function unchanged(client: Client, record: object | null, raw = JSON.stringify(record)) {
  expect(client.collect(record)).toEqual({ changed: false, record });
  expect(JSON.stringify(client.collect(record).record)).toBe(raw);
  expect(JSON.stringify(record)).toBe(raw);
  expect(client.changes()).toEqual([]);
  expect(client.collectOwners()).toEqual([]);
}

it("checks all ten entries with the product validators and accounts for each of the 79 controls plus four sheet defaults", () => {
  expect(pages).toHaveLength(4);
  expect(new Set(live.map(f => f.id))).toEqual(ids);
  expect(checkConformance({ catalogue: CATALOGUE.filter(e => spec.entries.includes(e.id)), specs: [spec],
    keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [], liveFunnels: live })).toEqual([]);
  const controls = allControlsOf(screens);
  const sheetDefaults = new Map([
    [popups + "sheet-font", "font"], [popups + "backdrop-fade", "backdrop_ms"],
    [popups + "sheet-slides-up", "enter_ms"], [popups + "sheet-slides-down", "exit_ms"],
  ]);
  expect(controls).toHaveLength(83);
  expect(controls.filter(id => !sheetDefaults.has(id))).toHaveLength(79);
  for (const [id, key] of sheetDefaults) {
    expect(controls).toContain(id);
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", owner: "theme", path: "dyn.popups." + key });
  }
  expect(controls.filter(id => !spec.bindings[id])).toEqual([]);
  expect(spec.pending.filter(id => controls.includes(id))).toEqual([]);
  expect(spec.bindings[staysFor]).toMatchObject({ owner: "theme", key: "KR6-P15-07", path: "dyn.answer_messages.seconds" });
  for (const id of spec.pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
  const alreadyBound = new Set([parts + "shapes/corners", parts + "shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px", parts + "shapes/borders"]);
  for (const id of controls.filter(id => !alreadyBound.has(id))) expect(Object.hasOwn(PENDING_CONTROLS, id), id).toBe(false);
});

it.skipIf(!existsSync(savedCopy) && !requireCopy)("round-trips every saved KV record in the source snapshot and edits only its field look", () => {
  const raw = readFileSync(savedCopy, "utf8");
  const saved: Record<string, ThemeRecord> = JSON.parse(raw);
  expect(Object.keys(saved).length).toBeGreaterThan(0);
  const clients = ["theme-colours", "theme-fonts", "theme-charts", "theme-popups", "theme-library", "part-defaults"].map(entry => ui(entry, "theme"));
  for (const record of Object.values(saved)) {
    for (const panel of clients) { panel.open(record); unchanged(panel.client, record); }
    const panel = clients.at(-1)!;
    const id = parts + "fields/field-look";
    const next = record.controls.field_look === "underline" ? "filled" : "underline";
    panel.press(id, next === "filled" ? "Filled" : "Underline");
    const result = panel.client.collect(record);
    expect(result).toEqual({ changed: true, record: { ...record, controls: { ...record.controls, field_look: next } } });
    expect(panel.client.changes().map(change => change.path)).toEqual(["controls.field_look"]);
    expect(validateThemeBody(result.record).errors).toEqual({});
  }
  expect(JSON.stringify(saved)).toBe(raw.trim());
});

describe("four published pages and their funnel records", () => {
  it.each(live)("preserves F$id theme and frame bytes and validates a one-path edit", row => {
    const panel = ui("part-defaults", "funnel-theme");
    const theme: ThemeJson | null = row.theme_json === null ? null : JSON.parse(row.theme_json);
    panel.open(theme);
    unchanged(panel.client, theme, row.theme_json ?? "null");
    if (theme === null) {
      // The engine hides an absent record; verify the standalone binder also keeps the null column.
      expect(collect(load(null, { live: true }), {}, () => undefined, () => {})).toEqual({ record: null, changed: false, paths: [] });
    } else {
      const height = theme.button_defaults?.min_height_px === 53 ? 54 : 53;
      panel.edit(parts + "buttons/exact-sizes/height", String(height));
      const edited = panel.client.collect(theme);
      expect(edited).toEqual({ changed: true, record: { ...theme, button_defaults: { ...theme.button_defaults, min_height_px: height } } });
      expect(panel.client.changes().map(change => change.path)).toEqual(["button_defaults.min_height_px"]);
      expect(validateTheme(edited.record).problems.filter(p => p.severity === "error")).toEqual([]);
      expect(JSON.stringify(theme)).toBe(row.theme_json);
    }
    const frame: StoredFrameConfig = JSON.parse(row.frame_config_json!);
    const tpl = ui("theme-templates", "frame");
    tpl.open(frame); unchanged(tpl.client, frame, row.frame_config_json!);
    const framePanel = ui("theme-frame", "frame");
    framePanel.open(frame); unchanged(framePanel.client, frame, row.frame_config_json!);
    framePanel.edit("theme-frame/background/content-area/width-on-desktop", "642");
    const edited = framePanel.client.collect(frame);
    expect(edited).toEqual({ changed: true, record: { ...frame, section_slot: { ...frame.section_slot, max_width_px: 642 } } });
    expect(framePanel.client.changes().map(change => change.path)).toEqual(["section_slot.max_width_px"]);
    expect(validateFrameConfig(edited.record).problems.filter(p => p.severity === "error")).toEqual([]);
  });
});

it.each([
  ["theme-popups", popups + "shape", "Full screen", popupsThemeGroup, "shape", "full"],
  ["part-defaults", parts + "short-messages/position", "Top of the screen", toastGroup, "place", "top"],
  ["part-defaults", parts + "checkout-plans/crossed-price", "Strike in colour", checkoutThemeGroup, "crossed", "strike_colour"],
  ["part-defaults", parts + "motion/speed", "Quick", motionThemeGroup, "speed", "quick"],
] as const)("validates %s / %s with its group and the saved-theme validator", (entry, id, option, group, key, stored) => {
  const panel = ui(entry, "theme"), record = structuredClone(sample);
  panel.open(record); unchanged(panel.client, record);
  panel.press(id, option);
  const edited = panel.client.collect(record);
  expect(edited).toEqual({ changed: true, record: { ...record, dyn: { [group.key]: { [key]: stored } } } });
  expect(group.validate(edited.record.dyn?.[group.key])).toEqual([]);
  expect(validateThemeBody(edited.record).errors).toEqual({});
});

it("offers all 14 chart colours, preserves unmatched literals, and retains edits when switching records", () => {
  const panel = ui("theme-charts", "theme");
  const record = { ...structuredClone(sample), dyn: { visuals: { line: "primary", fill: "#aBcDeF", track: "primary-dark" } } };
  panel.open(record);
  const line = panel.input(charts + "line"), fill = panel.input(charts + "fill-under-a-line");
  expect(line.value).toBe("primary");
  expect(line.querySelectorAll("option").map(o => o.textContent)).toEqual(["Theme default", ...Object.values(FUNNEL_TOKEN_ROLE_LABELS)]);
  expect(fill.querySelector("[data-insp-custom-kept]")?.getAttribute("title")).toBe("#aBcDeF");
  expect(panel.input(charts + "track").querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  unchanged(panel.client, record);
  panel.edit(charts + "line", "error");
  const changed = panel.client.collect(record);
  expect(changed.record.dyn.visuals).toEqual({ ...record.dyn.visuals, line: "error" });
  expect(visualsThemeGroup.validate(changed.record.dyn.visuals)).toEqual([]);
  expect(validateThemeBody(changed.record).errors).toEqual({});
  panel.open(structuredClone(sample));
  expect(record.dyn.visuals.line).toBe("error");
});

// X3 (ruling 3b): on a saved-theme page Part defaults › Buttons edit the saved theme itself (its button_defaults
// group), never the funnel's inline theme behind it.
it("edits the saved theme's own button defaults on a saved-theme panel and leaves the inline theme alone", () => {
  const panel = ui("part-defaults", "theme"), saved = structuredClone(sample), inline = { button_defaults: { padding_px: 10 } };
  panel.client.records("funnel-theme", { read: () => inline, save: vi.fn() });
  panel.open(saved); unchanged(panel.client, saved);
  panel.edit(parts + "buttons/exact-sizes/padding", "19");
  expect(panel.client.collect(saved)).toEqual({ changed: true, record: { ...saved, button_defaults: { padding_px: 19 } } });
  expect(panel.client.collectOwners()).toEqual([]);
  expect(validateThemeBody({ button_defaults: { padding_px: 19 } }, saved).value?.button_defaults).toEqual({ padding_px: 19 });
  expect(inline.button_defaults.padding_px).toBe(10);
});

it("keeps a saved-theme reference valid when opening inline defaults", () => {
  const panel = ui("part-defaults", "funnel-theme"), ref = { theme_id: sample.id };
  panel.open(ref);
  const id = parts + "buttons/exact-sizes/padding";
  expect(panel.input(id).disabled).toBe(true);
  panel.edit(id, "25"); unchanged(panel.client, ref);
  expect(validateTheme(ref).problems).toEqual([]);
  const inline = { button_defaults: { padding_px: 10 } };
  panel.open(inline);
  expect(panel.input(id).disabled).toBe(false);
  panel.edit(id, "14");
  expect(panel.client.collect(inline).record.button_defaults.padding_px).toBe(14);
});

it("resolves the saved palette delivered by a secondary owner and uses roles.card for pop-up panels", async () => {
  const panel = ui("theme-popups", "frame");
  panel.client.records("theme", { read: async () => structuredClone(sample), save: vi.fn() });
  const frame = { template: "centered" };
  panel.open(frame); await nextTurn();
  const colour = panel.input(popups + "panel-colour");
  expect(colour.value).toBe(sample.roles.card);
  expect(colour.querySelector("[data-insp-custom-kept]")).toBeNull();
  unchanged(panel.client, frame);
  panel.edit(popups + "panel-colour", sample.roles.accent.toLowerCase());
  const [changed] = panel.client.collectOwners();
  expect(changed?.paths).toEqual(["roles.card"]);
  expect(validateThemeBody(changed?.record).errors).toEqual({});
});

it("Walk-fit keeps the white cards on 05/07/12/20/21/42 when the pop-up frame is changed to Page background", () => {
  const saved: ThemeRecord = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"))["thm_new-theme-3"];
  const record = { ...saved, roles: { ...saved.roles, ...walkFit.roles }, button_defaults: walkFit.button_defaults };
  const panel = ui("theme-popups", "theme");
  const field = popups + "panel-colour";
  panel.open(record);
  unchanged(panel.client, record);
  panel.edit(field, walkFit.panel_colour);
  const edit = panel.client.collect(record);
  expect(edit.changed).toBe(true);
  expect(edit.record.roles).toEqual(record.roles);
  expect(validateThemeBody(edit.record).errors).toEqual({});
  const stored: ThemeRecord = JSON.parse(JSON.stringify(edit.record));
  const reopened = ui("theme-popups", "theme");
  reopened.open(stored);
  expect(reopened.input(field).value).toBe(walkFit.panel_colour);
  unchanged(reopened.client, stored);
  const { design, roles } = resolveTokens(defaultFunnelDesign, { theme_id: saved.id }, null, stored);
  const chrome = funnelChromeCss(design);
  expect(chrome).toContain("--lg-card:#ffffff");
  expect(chrome).toContain("var(--lg-answer-bg, #ffffff)");
  expect(design.page.backgroundColor).toBe(walkFit.roles.page_bg);
  // The stored snapshot predates the watch and setbacks pages. Exercise each
  // captured answer layout, with its original choice look and two options.
  for (const [screen, part] of Object.entries(walkFit.answers)) {
    const html = renderSectionComponents([part as LeadgenComponentNode], design as typeof defaultFunnelDesign, {
      picture_branding: null, headline_text: "", subheadline_text: null,
    });
    const view = visiblePage(chrome, `<div data-funnel-design="${design.id}">${html}</div>`, "mobile");
    const answers = view.visible.filter(item => item.el.tag === "button" && item.el.attrs.has("data-lg-choice"));
    expect(answers, screen).toHaveLength(2);
    for (const answer of answers) expect(answer.style.get("background")?.value, screen).toBe("#ffffff");
  }
  const css = dynThemeCss(stored, roles);
  expect(css).toContain("--lg-dyn-role-card_background:#ffffff");
  expect(css).toMatch(/\.lg-dyn-popup-host[^{}]*>\[data-lg-section\]\{background-color:#f7f6f3\}/);
  expect(popupsThemeGroup.validate({ panel_colour: "#fff;display:none" })).not.toEqual([]);
  reopened.edit(field, "");
  const reset = reopened.client.collect(stored).record;
  expect(reset.roles.card).toBe("#ffffff");
  expect(reset.dyn?.popups?.panel_colour).toBeUndefined();
  expect(validateThemeBody(reset).errors).toEqual({});
});

it("reads the stored mark and writes the Motion tab's outline without replacing other button settings", () => {
  const record: ThemeRecord = { ...structuredClone(sample), button_style: { layout: "card", selected: "mark" }, dyn: { motion: { speed: "calm" } } };
  const panel = ui("part-defaults", "theme"), id = parts + "motion/picked-answer-motion-stored-read-by-question-parts";
  panel.open(record);
  expect(panel.field(id).querySelector('[aria-pressed="true"]')?.textContent).toBe("Tick");
  unchanged(panel.client, record);
  panel.press(id, "Outline");
  const edited = panel.client.collect(record);
  expect(edited).toEqual({ changed: true, record: { ...record, button_style: { layout: "card", selected: "wash" },
    dyn: { motion: { speed: "calm", selected: "outline" } } } });
  expect(validateThemeBody(edited.record).errors).toEqual({});
  panel.press(id, "Tick"); unchanged(panel.client, record);
});

it("keeps the default-on switches absent until a touch and previews a message without a theme write", () => {
  for (const [entry, id, group, key] of [
    ["theme-popups", popups + "tap-outside-closes-the-pop-up", "popups", "tap_outside_closes"],
    ["part-defaults", parts + "motion/respect-reduce-motion-on-phones", "motion", "reduce"],
  ] as const) {
    const panel = ui(entry, "theme"), record = structuredClone(sample);
    panel.open(record);
    if (entry === "part-defaults") {
      panel.press(parts + "short-messages/btns-5", "Preview a message");
      expect(panel.field(parts + "short-messages/btns-5").querySelector("[data-l2-toast]")?.textContent).toBe("Answer received");
    }
    expect(panel.input(id).checked).toBe(true); unchanged(panel.client, record);
    panel.input(id).checked = false; panel.input(id).fire("change");
    expect(panel.client.collect(record).record.dyn).toEqual({ [group]: { [key]: false } });
    panel.input(id).checked = true; panel.input(id).fire("change");
    unchanged(panel.client, record);
  }
});

it("reads template pointers and usage, previews before applying, and uses the numeric quiz default", async () => {
  const writes: { url: string; body: unknown }[] = [];
  const templatesList = [1, 7].map(id => ({ id, public_id: "ft" + id, name: "Frame " + id, used_by: { funnels: 2, versions: 3 } }));
  const network: typeof fetch = async (input, init) => {
    const url = String(input).replace("/api/admin/leadgen", "");
    if (init?.method !== "GET") {
      const body = JSON.parse(String(init?.body));
      writes.push({ url, body }); return Response.json({ confirmations: ["Replaces frame customisations."] });
    }
    if (url === "/quotes/q") return Response.json({ public_id: "q", default_template_id: "ft1", funnels: [
      { public_id: "f", frame_template_id: 1, variants: [{ public_id: "v", frame_template_id: 7 }] },
    ] });
    if (url === "/frame-template-records") return Response.json({ items: templatesList });
    throw new Error("Unexpected request " + url);
  };
  const panel = ui("theme-templates", "frame", network);
  panel.open({}); await nextTurn();
  expect(panel.input(templates + "this-funnel-uses").value).toBe("7");
  expect(panel.input(templates + "default-for-new-funnels-in-this-quiz").value).toBe("1");
  expect(panel.field(templates + "saved-templates").textContent).toContain("2 funnels · 3 versions");
  expect(writes).toEqual([]);
  panel.confirm.mockReturnValueOnce(false);
  panel.edit(templates + "this-funnel-uses", "1"); await nextTurn();
  const variant = { scope: "variant", variant_id: "v", template_id: 1 };
  const path = "/funnels/f/apply-template";
  expect(writes).toEqual([{ url: path, body: { ...variant, dry_run: true } }]);
  expect(panel.input(templates + "this-funnel-uses").value).toBe("7");
  panel.edit(templates + "this-funnel-uses", "1"); await nextTurn();
  expect(writes.slice(1)).toEqual([{ url: path, body: { ...variant, dry_run: true } }, { url: path, body: variant }]);
  panel.edit(templates + "default-for-new-funnels-in-this-quiz", "7"); await nextTurn();
  expect(writes.at(-1)).toEqual({ url: "/quotes/q", body: { default_template_id: 7 } });
});

it("offers Undo after an apply that replaced looks, and sends exactly what the apply answered with", async () => {
  const writes: unknown[] = [], undo = { frame_template_id: 1, revision: "r" };
  const network: typeof fetch = async (input, init) => {
    const url = String(input).replace("/api/admin/leadgen", "");
    if (init?.method !== "GET") {
      const body = JSON.parse(String(init?.body)); writes.push(body);
      return Response.json(body.dry_run || body.undo ? { confirmations: ["It replaces looks you set."] } : { undo });
    }
    if (url === "/quotes/q") return Response.json({ public_id: "q", funnels: [{ public_id: "f", frame_template_id: 1, variants: [] }] });
    if (url === "/frame-template-records") return Response.json({ items: [1, 7].map(id => ({ id, public_id: "ft" + id, name: "Frame " + id })) });
    throw new Error("Unexpected request " + url);
  };
  const panel = ui("theme-templates", "frame", network);
  panel.open({}); await nextTurn();
  const button = () => panel.document.querySelector("[data-theme-screen-status] button");
  expect(button()).toBeNull();
  panel.edit(templates + "this-funnel-uses", "7"); await nextTurn();
  expect(String(panel.confirm.mock.lastCall)).toContain("It replaces looks you set.");
  expect(writes).toEqual([{ template_id: 7, dry_run: true }, { template_id: 7 }]);
  expect(button()?.textContent).toBe("Undo");
  button()!.click(); await nextTurn();
  expect(writes.at(-1)).toEqual({ undo });
  expect(button()).toBeNull();
});

it("shows answer defaults and the selected frame's alignment without editing either record", () => {
  const defaults = ui("part-defaults", "funnel-theme");
  const theme = { button_defaults: { layout: "list", selected: "mark" }, dyn: { number_look: { look: "slider" } } };
  defaults.open(theme);
  const description = defaults.field(parts + "answers/stored-values-parts-start-from-kept-change-them-on-the-part");
  expect(description.textContent).toMatch(/Answer layout.*list.*Picked answer.*mark.*Number answers.*slider/);
  unchanged(defaults.client, theme);
  const content = ui("theme-frame", "frame");
  const frame = { section_slot: { align: "right" } };
  content.open(frame);
  const align = content.field("theme-frame/background/content-area/alignment");
  expect(align.querySelector("[data-insp-input]")?.value || align.textContent).toContain("right");
  unchanged(content.client, frame);
});

it("previews the open version with the picked funnel's theme, then assigns it while retaining the version frame", async () => {
  const other = { ...sample, id: "thm_other", name: "Other" };
  const overrides = { theme_id: sample.id, header: { brand_name: "Current brand" } };
  const writes: { url: string; body: unknown }[] = [];
  const network: typeof fetch = async (input, init) => {
    const url = String(input).replace("/api/admin/leadgen", "");
    if (init?.method && init.method !== "GET") {
      const body = JSON.parse(String(init?.body)); writes.push({ url, body });
      return Response.json({ preview: { html: "<main>Current screen</main>", css: "", section_count: 1 } });
    }
    if (url === "/themes") return Response.json({ items: [sample, other] });
    if (url.startsWith("/quotes?")) return Response.json({ items: [{ public_id: "q" }], paging: { has_next: false } });
    if (url === "/quotes/q") return Response.json({ public_id: "q", quote_name: "Quiz", funnels: [
      { public_id: "f", funnel_name: "Current", status: "active", variants: [{ public_id: "v", status: "active", frame_overrides_json: overrides }] },
      { public_id: "other", funnel_name: "Other funnel", status: "draft", theme_json: { theme_id: other.id }, variants: [] },
    ] });
    if (url === "/funnels/f/theme") return Response.json({ theme: null, effective_tokens: {}, problems: [] }); // Apply reads the funnel's own values first
    throw new Error("Unexpected request " + url);
  };
  const panel = ui("theme-library", "theme", network), record = structuredClone(sample);
  panel.open(record); await nextTurn();
  expect(panel.input(library + "this-funnel/theme").value).toBe(sample.id);
  expect(panel.field(library + "library/saved-themes").textContent).toContain("1 funnel");
  expect(panel.document.querySelector("[data-theme-screen-status]")?.textContent).toBe("");
  expect(panel.input(library + "preview/preview-this-funnel-in").querySelectorAll("option").map(o => o.value)).toEqual(["", "f", "other"]);
  expect(writes).toEqual([]);
  panel.edit(library + "preview/preview-this-funnel-in", "other"); await nextTurn();
  expect(panel.document.querySelector("[data-theme-screen-status]")?.textContent).toBe("");
  const preview = { mode: "section", viewport: "mobile", draft_theme: { theme_id: other.id }, draft_frame_overrides: { header: overrides.header } };
  expect(writes).toEqual([{ url: "/variants/v/preview", body: preview }]);
  expect(panel.field(library + "preview/show-on").querySelector("iframe")?.getAttribute("srcdoc")).toContain("Current screen");
  unchanged(panel.client, record);
  panel.press(library + "preview/btns-5", "Use this theme"); await nextTurn();
  expect(writes.at(-1)).toEqual({ url: "/variants/v", body: { frame_overrides_json: { ...overrides, theme_id: other.id } } });
  panel.press(library + "this-funnel/applies-to", "All versions");
  panel.edit(library + "this-funnel/theme", other.id); await nextTurn();
  await nextTurn(); // the funnel's own values are read first
  expect(writes.at(-1)).toEqual({ url: "/funnels/f/theme", body: { theme_json: { theme_id: other.id } } });
  panel.press(library + "this-funnel/btns-3", "Test against another theme…");
  await nextTurn();
  const picker = panel.document.querySelector('[aria-label="Theme to test"]')!;
  expect(picker.querySelectorAll("option").map(option => option.value)).toEqual(["", sample.id, other.id]);
  const create = panel.document.createElement("button");
  create.setAttribute("id", "tm-new-theme");
  const clicked = vi.fn();
  create.addEventListener("click", clicked);
  panel.document.querySelector("body")!.appendChild(create);
  panel.press(library + "library/btns-3", "New theme"); await nextTurn();
  expect(clicked).toHaveBeenCalledOnce();
});

it.each([["Remove them", [{ url: "/funnels/f/theme", body: { theme_json: {} } }]], ["Cancel", []]])(
  "Base design on a funnel with own values beside its theme names them and asks: %s", async (answer, writes) => {
    const sent: { url: string; body: unknown }[] = [];
    const panel = ui("theme-library", "theme", async (input, init) => {
      const url = String(input).replace("/api/admin/leadgen", "");
      if (init?.method !== "GET" && init?.body) sent.push({ url, body: JSON.parse(String(init.body)) });
      if (url === "/themes") return Response.json({ items: [sample] });
      if (url.startsWith("/quotes?")) return Response.json({ items: [{ public_id: "q" }], paging: { has_next: false } });
      if (url === "/quotes/q") return Response.json({ public_id: "q", quote_name: "Quiz", funnels: [
        { public_id: "f", funnel_name: "Current", status: "active", theme_json: { theme_id: sample.id }, variants: [{ public_id: "v", status: "active" }] }] });
      if (url === "/funnels/f/theme") return Response.json({ theme: { theme_id: sample.id }, own: { roles: { accent: "#c2410c" } }, own_words: ["Accent (#c2410c)"] });
      throw new Error("Unexpected request " + url);
    });
    panel.open(structuredClone(sample)); await nextTurn();
    panel.press(library + "this-funnel/applies-to", "All versions");
    panel.edit(library + "this-funnel/theme", "");
    const box = () => panel.document.querySelector("[data-lg-own-values]");
    await vi.waitFor(() => expect(box()).not.toBeNull());
    expect(box()!.querySelector("p")!.textContent).toBe("This funnel has its own values on top of its theme: Accent (#c2410c). Without a saved theme they are removed.");
    expect(sent, "nothing is written before the answer").toEqual([]);
    box()!.querySelectorAll("button").find(button => button.textContent === answer)!.click();
    await nextTurn(); await nextTurn();
    expect(sent).toEqual(writes);
    const undo = () => panel.document.querySelector("[data-lg-theme-undo]");
    if (!writes.length) return expect(undo(), "nothing was applied, so there is nothing to undo").toBeNull();
    await vi.waitFor(() => expect(undo()).not.toBeNull());
    undo()!.click();
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ url: "/funnels/f/theme", body: { theme_json: { theme_id: sample.id, roles: { accent: "#c2410c" } } } }));
  });

it.each([["Replace it", [{ url: "/funnels/f/theme", body: { theme_json: { theme_id: sample.id } } }]], ["Cancel", []]])(
  "a saved theme on a funnel with a whole theme of its own asks in the page's own words, never in the browser's box: %s", async (answer, writes) => {
    const sent: { url: string; body: unknown }[] = [], own = { palette: { brand_primary: "#c2410c" } };
    const panel = ui("theme-library", "theme", async (input, init) => {
      const url = String(input).replace("/api/admin/leadgen", "");
      if (init?.method !== "GET" && init?.body) sent.push({ url, body: JSON.parse(String(init.body)) });
      if (url === "/themes") return Response.json({ items: [sample] });
      if (url.startsWith("/quotes?")) return Response.json({ items: [{ public_id: "q" }], paging: { has_next: false } });
      if (url === "/quotes/q") return Response.json({ public_id: "q", quote_name: "Quiz", funnels: [
        { public_id: "f", funnel_name: "Current", status: "active", theme_json: own, variants: [{ public_id: "v", status: "active" }] }] });
      if (url === "/funnels/f/theme") return Response.json({ theme: own });
      throw new Error("Unexpected request " + url);
    });
    panel.open(structuredClone(sample)); await nextTurn();
    panel.press(library + "this-funnel/applies-to", "All versions");
    panel.edit(library + "this-funnel/theme", sample.id);
    const box = () => panel.document.querySelector("[data-lg-own-values]");
    await vi.waitFor(() => expect(box()).not.toBeNull());
    expect(box()!.querySelector("p")!.textContent).toBe("This funnel has a theme of its own that is not in the library. The new theme replaces it. To keep it, cancel and use Save as a new theme first.");
    expect(sent, "nothing is written before the answer").toEqual([]);
    box()!.querySelectorAll("button").find(button => button.textContent === answer)!.click();
    await nextTurn(); await nextTurn();
    expect([sent, panel.confirm.mock.calls]).toEqual([writes, []]);
  });

it.skipIf(!hasSqlite)("creates, renames, copies and deletes saved templates through the real routes while preserving every built-in", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const bindings = { ...env(db), CACHE: makeKvStub().kv };
  const target = { quote_public_id: mintPublicId("quote"), funnel_public_id: mintPublicId("funnel"), selected_variant: mintPublicId("funnel_variant") };
  const quoteId = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Insurance', 'quote_funnel', '[]')")
    .run(target.quote_public_id).lastInsertRowid;
  const funnelId = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, frame_config_json) VALUES (?, ?, 'Home', 'draft', ?)")
    .run(target.funnel_public_id, quoteId, '{"template":"minimal"}').lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label, status) VALUES (?, ?, 'A', 'active')").run(target.selected_variant, funnelId);
  const builtins = () => db.prepare("SELECT * FROM leadgen_frame_templates WHERE id BETWEEN 1 AND 6 ORDER BY id").all();
  const before = builtins();
  const local: typeof fetch = async (input, init) => admin.request(String(input), init, bindings);
  const panel = ui("theme-templates", "frame", local, target);
  const draft = { template: "minimal", section_slot: { max_width_px: 712 } };
  panel.open(draft);
  await vi.waitFor(() => expect(panel.input(templates + "this-funnel-uses").querySelectorAll("option").length).toBeGreaterThan(5));
  unchanged(panel.client, draft);
  panel.prompt.mockReturnValueOnce("Compact");
  panel.press(templates + "btns-2", "+ Save this frame as a template");
  const saved = () => db.prepare("SELECT id, frame_json FROM leadgen_frame_templates WHERE id > 6 ORDER BY id").all() as { id: number; frame_json: string }[];
  const list = () => panel.field(templates + "saved-templates").querySelectorAll("li");
  await vi.waitFor(() => expect(list()).toHaveLength(1));
  expect(JSON.parse(String(saved()[0]!.frame_json))).toEqual({ ...draft, version: 1 });
  panel.prompt.mockReturnValueOnce("Compact page");
  list()[0]!.querySelectorAll("button").find(b => b.textContent === "Rename")!.click();
  await vi.waitFor(() => expect(list()[0]!.textContent).toContain("Compact page"));
  list()[0]!.querySelectorAll("button").find(b => b.textContent === "Copy")!.click();
  await vi.waitFor(() => expect(list()).toHaveLength(2));
  expect(saved()[1]!.frame_json).toBe(saved()[0]!.frame_json);
  list()[1]!.querySelectorAll("button").find(b => b.textContent === "Delete")!.click();
  await vi.waitFor(() => expect(list()).toHaveLength(1));
  panel.edit(templates + "default-for-new-funnels-in-this-quiz", String(saved()[0]!.id));
  await vi.waitFor(() => expect(db.prepare("SELECT frame_template_id FROM leadgen_quote_default_template WHERE quote_public_id = ?")
    .get(target.quote_public_id)).toMatchObject({ frame_template_id: saved()[0]!.id }));
  expect(builtins()).toEqual(before);
  expect(db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?").get(funnelId)).toMatchObject({ frame_config_json: '{"template":"minimal"}' });
});

it.skipIf(!hasSqlite)("populates the readability and text-size tables from the saved theme manager", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const bindings = { ...env(db), CACHE: makeKvStub().kv };
  const created = await admin.request("/api/admin/leadgen/themes", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sample),
  }, bindings);
  expect(created.status).toBe(201);
  const record = (await created.json() as { item: ThemeRecord }).item;
  for (const [entry, tab, id] of [
    ["theme-colours", "Readable", "theme-colours/readable/readability-check-every-text-on-its-background"],
    ["theme-fonts", "Sizes", "theme-fonts/sizes/size-scale-phone-desktop"],
  ] as const) {
    let parsed!: () => void, failed!: (reason: unknown) => void;
    const loaded = new Promise<void>((resolve, reject) => { parsed = resolve; failed = reject; });
    const local: typeof fetch = async (input, init) => {
      try {
        const response = await admin.request(String(input), init, bindings);
        if (!response.ok) throw new Error(`Theme manager returned ${response.status}`);
        return response;
      } catch (error) { failed(error); throw error; }
    };
    const panel = ui(entry, "theme", local, openTarget, parsed);
    panel.open(record);
    panel.document.querySelector('[data-insp-tab-btn="' + tab + '"]')!.click();
    const table = panel.field(id).querySelector("tbody")!;
    // The table is painted immediately after the real manager response is parsed.
    await loaded;
    expect(table.children.length).toBeGreaterThan(2);
    expect(table.textContent).toMatch(tab === "Sizes" ? /px/ : /Readable/);
    unchanged(panel.client, record);
  }
});
