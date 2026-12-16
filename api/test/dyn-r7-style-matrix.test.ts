import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { screenLayoutCss } from "../src/public/leadgen/designs/exact-frame";
import { bindChartCanvas } from "../src/public/leadgen/dynamic/r6-p10/canvas";
import { rankBarWidth, rankBarCss } from "../src/public/leadgen/dynamic/l3/rank-bar";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { jsonForScriptTag } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { Hono } from "hono";
import type { Env } from "../src/env";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { ctxCapture, makeResolved } from "./helpers/leadgen-analytics-harness";
import { module as playModule } from "../src/admin/leadgen/studio/play";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { renderQuoteFrame, LG_BANNERS_MOUNT_HTML } from "../src/public/leadgen/designs/frame";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { exitPlan, representative } from "./helpers/style-records";
import { openRenderer, staticMatches } from "./helpers/style-browser";
import { renderedElement } from "./helpers/style-dom";
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { styleCatalogue, styleControls, styleMembers } from "../src/admin/leadgen/inspector/spec/exact-style";
import { editorFields, presetId } from "../src/admin/leadgen/inspector/spec/exact-style/groups";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { counts, DONE, FAMILIES, STYLE_COLUMNS, STYLE_MATRIX } from "../src/admin/leadgen/inspector/style-matrix";
import { Script } from "node:vm";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { dynamicPageCss, renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { validStyles } from "../src/public/leadgen/dynamic/exact-style/css";
import { ICON_INK, STYLE_FIELDS } from "../src/public/leadgen/dynamic/exact-style/fields";
import { STYLE_TARGETS, stylePath } from "../src/public/leadgen/dynamic/exact-style/targets";
import { bindings, get, parts, sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { longhands, probes as alternatives, publishedStyles } from "./helpers/single-style";

type Row = typeof STYLE_MATRIX[number];
const ink = { hex: "#3a7b5c", alpha: 60 };
const rgba = "rgb(58 123 92 / 60%)";
// Deliberately independent of the compiler. Adding a column requires a probe
// and an expected declaration, even if the old presets happen to draw it.
const probes: Record<string, [unknown, string]> = {
  width: ["173px", "width:173px"], height: ["63px", "height:63px"],
  minWidth: ["97px", "min-width:97px"], maxHeight: ["71.5%", "max-height:71.5%"],
  minWidthDesktop: ["53%", "min-width:53%"], maxHeightDesktop: ["231px", "max-height:231px"],
  minHeight: ["41px", "min-height:41px"], maxWidth: ["89.5%", "max-width:89.5%"],
  widthDesktop: ["73%", "width:73%"], heightDesktop: ["91px", "height:91px"],
  minHeightDesktop: ["52%", "min-height:52%"], maxWidthDesktop: ["327px", "max-width:327px"],
  padding: [13, "padding:13px"], paddingLeft: [7, "padding-left:7px"], paddingRight: [19, "padding-right:19px"],
  paddingTop: [4, "padding-top:4px"], paddingBottom: [21, "padding-bottom:21px"],
  above: [-3, "margin-top:-3px"], below: [17, "margin-bottom:17px"], gap: [11, "gap:11px"],
  align: ["right", "text-align:right"], vertical: ["end", "align-self:end"],
  position: ["stickyBottom", "position:sticky"], offset: [9, "bottom:9px"],
  background: [ink, "background-color:" + rgba], border: [ink, "border-color:" + rgba],
  borderWidth: [2.5, "border-width:2.5px"], borderStyle: ["dashed", "border-style:dashed"],
  corners: [13.5, "border-radius:13.5px"], opacity: [57, "opacity:0.57"],
  shadow: [{ ...ink, x: -3, y: 6, blur: 9, spread: 2, inset: true }, "box-shadow:inset -3px 6px 9px 2px " + rgba],
  colour: [ink, "color:" + rgba], size: [17.5, "font-size:17.5px"], weight: [350, "font-weight:350"],
  lineHeight: [21.5, "line-height:21.5px"], spacing: [-0.35, "letter-spacing:-0.35px"], capitals: ["lowercase", "text-transform:lowercase"],
  fit: ["scale-down", "object-fit:scale-down"], ratio: [1.625, "aspect-ratio:1.625"],
  place: [{ x: 27, y: 81 }, "object-position:27% 81%"],
  motion: ["rise", "animation-name:lg-exact-rise"], duration: [723, "animation-duration:723ms"],
  delay: [153, "animation-delay:153ms"], distance: [-14, "--lg-travel:-14px"], easing: ["ease-in", "animation-timing-function:ease-in"],
};
// Probe precision the native integer, stepped or preset binding cannot
// represent. It must survive through the inline editor's exact draft.
function probe(row: Row, key: string): [unknown, string] {
  const id = controlId(row, key);
  if (id) {
    if (key === "align" && row.entry === "part-contact") return ["end", "align-items:flex-end"];
    if (key === "align") return ["stretch", "text-align:justify"];
    if (key === "size") return [17.25, "font-size:17.25px"];
    if (key === "borderWidth") return [2.25, "border-width:2.25px"];
    if (key === "width") return ["73.25%", "width:73.25%"];
    if (key === "height") return ["61.25%", "height:61.25%"];
    if (key === "minHeight") return ["48.25%", "min-height:48.25%"];
    if (key === "heightDesktop") return ["63.25%", "height:63.25%"];
    if (key === "gap") return [11.25, "gap:11.25px"];
    if (key === "padding") return [13.25, "padding:13.25px"];
    if (key === "above") return [-3.25, "margin-top:-3.25px"];
    if (key === "below") return [17.25, "margin-bottom:17.25px"];
  }
  return probes[key]!;
}
function expected(row: Row, key: string) {
  if (row.target?.backgroundImage && key === "fit") return "background-size:auto";
  if (row.target?.backgroundImage && key === "place") return "background-position:27% 81%";
  if (row.surface === "progress" && key === "borderStyle") return "--lg-progress-pattern:6 4";
  if (row.surface === "rect" && key === "corners") return "rx:13.5px";
  if (row.surface === "point" && key.startsWith("width")) return "r:calc(" + probes[key]![0] + " / 2)";
  if (["line", "area", "point", "progress", "rect"].includes(row.surface)) {
    if (key === "border") return "stroke:" + rgba;
    if (key === "borderStyle") return "stroke-dasharray:6 4";
    if (key === "borderWidth") return "stroke-width:" + probe(row,key)[0] + "px";
    if (key === "background") return "fill:" + rgba;
  }
  if (row.surface === "glyph" && key === "colour") return "fill:" + rgba;
  if (row.surface === "glyph" && key === "align") return "text-anchor:end";
  return probe(row,key)[1];
}

// Intersections are by CSS longhand, so a shorthand and a more specific
// input need two separate last edits. Desktop is a separate viewport.
function collisionGroups(row: Row, keys: string[]) {
  const css = new Map(keys.map(key => [key, longhands(expected(row, key).split(":")[0]!)]));
  const edges = new Set<string>();
  const shorthand = keys.filter(k => {
    const sides = css.get(k)!;
    const overlaps = keys.filter(other => k.endsWith("Desktop") === other.endsWith("Desktop") &&
      sides.length > css.get(other)!.length && css.get(other)!.some(p => sides.includes(p)));
    overlaps.forEach(key => edges.add(key));
    return overlaps.length;
  });
  return { shorthand, edges, rest: keys.filter(k => !shorthand.includes(k)) };
}

const entries = [...new Set(STYLE_MATRIX.map(row => row.entry))];
const inventory = new Set(STYLE_MATRIX.map(row => row.entry + "/" + row.role));
const labels = (cs: readonly CatalogueControl[]): CatalogueControl[] => cs.flatMap(c => [c, ...labels(c.items ?? [])]);
const catalogue = styleCatalogue.flatMap(entry => labels(entry.controls));
const ids = new Set(catalogue.map(c => c.id));
const coveredKeys = (row: Row) => STYLE_COLUMNS.filter(key => {
  const cell = row.cells[key]!;
  return "after" in cell && cell.after !== "HOLE";
});

it("inventories every catalogue part, registered element and property exactly once", () => {
  expect(entries.filter(e => e.startsWith("part-")).sort()).toEqual(CATALOGUE.filter(e => e.kind === "part").map(e => e.id).sort());
  expect(entries).toEqual(expect.arrayContaining(["screen-settings","theme-frame","theme-header","theme-progress","theme-popups"]));
  expect(DONE).toContain("buttons");
  expect(inventory.size).toBe(STYLE_MATRIX.length);
  expect(STYLE_COLUMNS.slice().sort()).toEqual(Object.keys(probes).sort());
  expect(ids.size).toBe(catalogue.length);
  for (const [entry, roles] of Object.entries(STYLE_TARGETS)) {
    for (const role of Object.keys(roles)) expect(inventory.has(entry + "/" + role), entry + "/" + role).toBe(true);
  }
});

for (const family of FAMILIES) {
  it(family.name + " has complete rows, real controls and no holes when DONE", () => {
    expect(family.rows.length).toBeGreaterThan(0);
    for (const row of family.rows) {
      const tag = row.entry + "/" + row.role;
      expect(row.family).toBe(family.name);
      expect(row.target?.surface, tag).toBe(row.surface);
      const picker = styleControls[row.entry]!.targets.find(t => t.role === row.role);
      const offered = new Set(picker?.groups.flatMap(group => group.keys));
      expect(!!picker, tag).toBe(!row.absent);
      expect(Object.keys(row.cells), tag).toEqual(STYLE_COLUMNS);
      for (const [key, cell] of Object.entries(row.cells)) {
        if (offered.has(key.replace(/Desktop$/, "")) === ("reason" in cell)) throw Error("Wrong applicability " + tag + "/" + key);
        if ("reason" in cell) { if (!cell.reason.trim()) throw Error("Unexplained NA " + tag + "/" + key); continue; }
        if (cell.before !== "HOLE") {
          const prior = cell.before.id;
          if (!ids.has(prior) || catalogue.find(c => c.id === prior)?.inline) throw Error("Missing prior row " + prior);
        }
        const control = cell.after;
        if (control === "HOLE") {
          if (family.done) throw Error("HOLE " + tag + "/" + key);
          continue;
        }
        const rowControl = catalogue.find(c => c.id === control.id);
        if (!rowControl || rowControl.inline) throw Error("Missing style row " + control.id);
        const binding = bindings[control.bindingId ?? control.id];
        if (control.native) {
          if (!ids.has(control.id) || binding?.kind !== "scalar" || binding.path !== control.path) throw Error("Unbound " + control.id);
          continue;
        }
        if (!ids.has(control.id) || !ids.has(control.bindingId!) || binding?.kind !== "widget" ||
            binding.widget !== "exact-style" || binding.owner !== row.owner ||
            !binding.owns.some(path => control.path.startsWith(path + "."))) throw Error("Unbound " + control.id);
      }
    }
  });
}

it("keeps every added catalogue row short, unit-free, note-free and in collapsed More style", () => {
  const original = new Map(CATALOGUE.flatMap(e => labels(e.controls)).map(c => [c.id, c]));
  function label(text: string) {
    expect(text.trim()).not.toBe("");
    expect(text.trim().split(/\s+/).length, text).toBeLessThanOrEqual(3);
    expect(text).not.toMatch(/%|(?:^|[^a-z])(?:px|ms|s|em|rem|vh|vw|pt|seconds?|pixels?)\b|\(|_/i);
  }
  for (const row of catalogue) {
    const old = original.get(row.id);
    if (old && row.label === old.label && row.t === old.t) continue;
    expect(row.t).not.toBe("note");
    expect(row.isNew).toBe(true);
    expect(row.placeholder).toBeUndefined();
    label(row.label);
    if (row.t !== "group") expect(row.groupPath).toEqual(["More style"]);
  }
  for (const entry of styleCatalogue.filter(e => styleControls[e.id])) {
    const more = entry.controls.filter(c => c.label === "More style");
    expect(more).toHaveLength(1);
    expect(more[0]!.open).toBeFalsy();
    expect(more[0]!.items!.filter(c => c.id === styleControls[entry.id]!.row.id)).toHaveLength(1);
    for (const { groups, label: title } of styleControls[entry.id]!.targets) {
      label(title);
      for (const group of groups) for (const [name, key] of Object.entries(group.links)) {
        expect(ids.has(presetId(entry.id, name)), name).toBe(true);
        expect(group.keys, name).toContain(key === "dimensions" ? "width" : key);
      }
    }
  }
  for (const f of [...STYLE_FIELDS, ICON_INK]) { label(f.label); label(f.group); }
  for (const field of editorFields) {
    for (const caption of Object.values(field.choices ?? {})) {
      label(caption);
      expect(caption).not.toMatch(/^(groove|ridge|inset|outset|double)$/i);
    }
  }
});

it("rejects unknown CSS, escaped values, prototype names and misplaced groups", () => {
  for (const value of ["1px;color:red", "3px</style>", "-10%", "calc(2px)", "auto", "fill", "100000px", null, Infinity]) {
    expect(validStyles({ "part-button": { root: { width: value } } }, "part")).toBe(false);
  }
  for (const key of ["__proto__", "constructor", "a,body"]) {
    expect(validStyles({ "part-button": { [key]: { width: "173px" } } }, "part")).toBe(false);
  }
  expect(validStyles({ "part-button": { root: { background: { hex: "red", alpha: 1 } } } }, "part")).toBe(false);
  expect(validStyles({ "theme-frame": { page: { opacity: 20 } } }, "part")).toBe(false);
});

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser | undefined;
let page: Page | undefined;
let live: Page, measures: Page;
const makes = [448, 474, 513].map((make_id, i) => ({ make_id, name: ["Toyota", "Honda", "Sample"][i]!, slug: "m" + make_id }));
const snapshot = "2020-01-01";
let renderLive: Awaited<ReturnType<typeof openRenderer>>;

beforeAll(async () => {
  db = await openCatalogue();
  const files: Data = { [VEHICLE_LIVE_KEY]: { snapshot }, [vehicleMakesKey(snapshot)]: { snapshot, makes } };
  resetVehicleStoreMemo();
  Object.assign(db.environment.MEDIA, { get: async (key: string) => files[key] ? { text: async () => JSON.stringify(files[key]) } : null });
  for (const make of makes) db.db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES (?,?,?)")
    .run("vehicle-logo-" + make.slug + ".png", make.slug + ".png", "image/png");
  await db.request("PUT", db.routes.frame!, {
    frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" } },
  });
  if (!existsSync(chromium.executablePath())) return;
  browser = await chromium.launch({ args: ["--single-process"] });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  live = await context.newPage();
  renderLive = await openRenderer(live);
  const packs = new Map(Object.values(LG_DYN_PACKS).map(pack => [pack.file, pack.js]));
  packs.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
  await live.route("**/lg/runtime/dyn/*", route => {
    const js = packs.get(route.request().url().split("/").at(-1)!);
    return js ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
  });
  await live.route("**/api/admin/leadgen/sections/preview", async route => {
    const body = route.request().postDataJSON();
    await route.fulfill({ json: await db.request("POST", "/sections/preview", body) });
  });
  await live.route("**/api/admin/leadgen/dyn/r6-p10/exact.js", route =>
    route.fulfill({ contentType: "text/javascript", body: LG_DYN_PACKS["l6-exact"]!.js }));
  measures = await context.newPage();
  await measures.route("**/*", r => r.abort());
  await measures.emulateMedia({ reducedMotion: "no-preference" });
  page = await context.newPage();
  await page.route("**/*", r => r.abort());
  await page.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: Object.keys(STYLE_TARGETS) }));
  await page.addScriptTag({ content: "var CHOICE_EMOJI_PALETTE = [];" + studioDynClient(true)!.script });
  await page.addScriptTag({ content: inspectorClientScript() });
}, 30000);
afterAll(async () => { await browser?.close(); db?.close(); resetVehicleStoreMemo(); });

it("gives each stored style property one row, including alternate paths and grouped widget inputs", () => {
  for (const entry of styleCatalogue) {
    const owners = new Map<string, string>();
    function claim(row: string, path: string) {
      const other = owners.get(path);
      if (other && other !== row) throw Error([path, other, row].join(" — "));
      owners.set(path, row);
    }
    for (const c of labels(entry.controls)) {
      if (c.t === "note" || c.inline) continue;
      if (c.tab !== "Style" && !entry.id.startsWith("theme-") && entry.id !== "part-defaults" &&
          !(entry.id === "screen-settings" && c.tab === "Look")) continue;
      expect(c.label.trim().split(/\s+/).length, c.id).toBeLessThanOrEqual(3);
      if (c.t === "group") continue;
      for (const option of c.options ?? []) {
        expect((option.caption ?? option.label).trim().split(/\s+/).length, c.id).toBeLessThanOrEqual(3);
      }
      expect(c.label, c.id).not.toMatch(/^Exact |^Corner radius$|^Minimum answer height$|^Height on desktop$|^Side picture (width|height)$/i);
      expect(c.options?.filter(o => o.label.startsWith("Custom")).length ?? 0, c.id).toBeLessThanOrEqual(1);
      for (const input of [c, ...c.items ?? []]) {
        const binding = bindings[input.id];
        if (binding?.kind === "scalar") {
          const paths = [binding.path, ...Object.values(binding.typePaths ?? {}),
            ...(binding.valueMap ?? []).flatMap(v => v.path ? [v.path] : [])];
          for (const path of paths) claim(c.id, binding.owner + "/" + path);
        } else if (binding?.kind === "widget") {
          // These widgets collect a complete object but edit one member of it.
          const { widget, config } = binding;
          for (const path of binding.owns) {
            let leaf = path;
            if (widget === "r6-m04") leaf = "design_overrides.size.height";
            if (widget === "r6-p05-2" && input.inline) leaf = "design_overrides.size." + input.inline;
            if (widget === "r6-p14-2") leaf += "." + config!.key;
            if (widget === "flow-screen" || widget === "progress-steps") leaf += "." + config!.field;
            if (["r6-p01","r6-p04","r6-p09-2","r6-p09-3"].includes(widget)) leaf += "." + config!.use;
            claim(c.id, (binding.owner ?? "part") + "/" + leaf);
          }
        }
      }
    }
    for (const target of styleControls[entry.id]?.targets ?? []) {
      for (const group of target.groups) {
        for (const [name, key] of Object.entries(group.links)) {
          const id = presetId(entry.id, name);
          expect(catalogue.find(c => c.id === id)?.inline, id).toBeUndefined();
          const keys = key === "dimensions" ? ["width","height"] : [key];
          for (const prop of keys) claim(id, stylePath(entry.id) + "." + entry.id + "." + target.role + "." + prop);
        }
      }
    }
  }
});

it("keeps units next to their fields and a single Custom chip at inspector width", async () => {
  if (!page) throw Error("Chromium is required for style layout checks");
  const surface = await page.context().newPage();
  try {
    const examples = [
      ["part-text", "TextBlock"], ["part-picture", "ImageBlock"], ["part-picture-answers", "ImageCardAnswerGrid"],
      ["part-email", "EmailInputQuestion"], ["part-button", "ContinueButton"],
    ] as const;
    const entries = styleCatalogue.filter(e => e.kind === "part" || e.id.startsWith("theme-") ||
      e.id === "part-defaults" || e.id === "screen-settings").map(e => e.id);
    await surface.setContent(renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries }));
    await surface.addScriptTag({ content: inspectorClientScript() });
    await surface.addStyleTag({ content: '[data-insp-root]{width:245px}.form-input,.form-help{display:block;width:100%}' });
    const panels = entries.map(entry => {
      const part = styleCatalogue.find(e => e.id === entry)!.kind === "part";
      const type = part && parts(entry, {})[0];
      return { entry, record: type ? sample(type, entry) : {}, owner: part ? "part" : entry === "screen-settings" ? "section" : "theme" };
    });
    const issues = await surface.evaluate(({ examples, panels }) => {
      const w = globalThis as Data, doc = w.document, api = w.__LG_INSPECTOR__;
      const issues: string[] = [];
      const units = (root: any, checkLayout: boolean) => {
        for (const unit of root.querySelectorAll(".form-help")) {
          if (!/^(?:px|%|s|ms)$/.test(unit.textContent.trim())) continue;
          const parent = unit.closest(".lg-insp-number");
          const input = parent?.querySelector('input[type="number"]');
          const id = unit.closest("[data-insp-control]")?.dataset.inspControl;
          if (!input) { issues.push(id + " detached unit"); continue; }
          if (!checkLayout || !input.getClientRects().length) continue;
          const a = input.getBoundingClientRect(), b = unit.getBoundingClientRect();
          if (!b.width || b.top >= a.bottom || b.bottom <= a.top || b.left <= a.left) issues.push(id + " wrapped unit");
        }
      };
      units(doc, false);
      for (const { entry, record, owner } of panels) {
        const before = JSON.stringify(record);
        api.populate(entry, record, { owner });
        const untouched = api.collect(record);
        if (untouched.changed || JSON.stringify(untouched.record) !== before || JSON.stringify(record) !== before) {
          issues.push(entry + " wrote on open");
        }
        const host = doc.querySelector('[data-insp-entry="' + entry + '"]');
        const panel = owner === "part" ? host.querySelector('[data-insp-tab="Style"]') :
          owner === "section" ? host.querySelector('[data-insp-tab="Look"]') : host;
        if (!panel) continue;
        for (const row of panel.querySelectorAll("[data-insp-control]")) {
          const custom = [...row.querySelectorAll("button")].filter(b => b.closest("[data-insp-control]") === row && b.textContent.startsWith("Custom"));
          if (custom.length > 1 || custom.some(b => b.textContent.includes("drag"))) issues.push(row.dataset.inspControl + " duplicates");
        }
        units(panel, false);
      }
      for (const [entry, record] of examples) {
        api.populate(entry, record, { owner: "part" });
        const host = doc.querySelector('[data-insp-entry="' + entry + '"]');
        host.querySelector('[data-insp-tab-btn="Style"]').click();
        const panel = host.querySelector('[data-insp-tab="Style"]');
        for (const group of panel.querySelectorAll("details")) group.open = true;
        for (const row of panel.querySelectorAll("[data-insp-control]")) {
          const buttons = [...row.querySelectorAll("button")].filter(b => b.textContent.startsWith("Custom"));
          if (buttons.length > 1 || buttons.some(b => b.textContent.includes("drag"))) issues.push(row.dataset.inspControl + " duplicates");
          const custom = row.querySelector("[data-exact-custom]");
          if (custom && custom.getClientRects().length) custom.click();
        }
        units(panel, true);
      }
      return issues;
    }, { panels, examples: examples.map(([entry, type]) => [entry, sample(type, entry)] as const) });
    expect(issues).toEqual([]);
  } finally {
    await surface.close();
  }
});

it("opens saved pixels in the owning row and clears only the dimensions a preset replaces", async () => {
  if (!page) throw Error("Chromium is required for merged controls");
  const surface = await page.context().newPage();
  try {
    const entries = ["part-text", "part-picture-answers", "part-picture", "part-button", "part-email"];
    await surface.setContent(renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries }));
    await surface.addScriptTag({ content: inspectorClientScript() });
    const result = await surface.evaluate(() => {
      const w = globalThis as Data, doc = w.document, api = w.__LG_INSPECTOR__;
      function open(entry: string, record: Data) {
        api.populate(entry, record, { owner: "part" });
        const panel = doc.querySelector('[data-insp-entry="' + entry + '"]');
        const initial = api.collect(record);
        if (initial.changed || JSON.stringify(initial.record) !== JSON.stringify(record)) throw Error("Dirty open " + entry);
        function row(name: string) { return panel.querySelector('[data-insp-control="' + entry + '/style/' + name + '"]'); }
        function value(name: string, axis: string) {
          const field = row(name);
          const input = field.querySelector('[data-inline-key="' + axis + '"]');
          if (!input || input.closest("[data-exact-editor]")?.hidden) throw Error("Missing " + name + "/" + axis);
          return input.value;
        }
        return {
          row, value, record: () => api.collect(record).record,
          pick: (name: string, option: string) => row(name).querySelector('[data-insp-option="' + option + '"]').click(),
        };
      }
      const text = open("part-text", { type: "TextBlock", props: { text: "Example", dyn: {
        text_look: { size_px: 14.5, line_height_pct: 135 }, exact_style: { "part-text": { root: { weight: 425, align: "right" } } },
      } } });
      const textValues = [text.value("size", "size"), text.value("line-height", "lineHeight"), text.value("weight", "weight"),
        text.row("alignment").querySelector('[aria-pressed="true"]').textContent];
      const textMenu = [...doc.querySelectorAll('[data-insp-entry="part-text"] select[aria-label="Property"] option')].map(el => el.value);
      text.pick("size", "Small");
      text.pick("line-height", "Auto");
      text.pick("alignment", "Left");
      const editedText = text.record();
      const cards = open("part-picture-answers", { type: "ImageCardAnswerGrid", props: {
        choice_text: { size_px: 17 }, dyn: {
          choice_look: { card_width: 120, card_height: 87, min_height: 76, corner_radius: 0, picture_width: 67, picture_height: 55 },
          answer_media: { tile_width: 130, tile_height: 89 },
        },
      } });
      const media = "pictures-and-icons-on-the-answers/size";
      const cardValues = [cards.value("answer-height","width"), cards.value("answer-height","height"), cards.value("answer-height","minHeight"),
        cards.value("corners","corners"), cards.value("answer-text-size","size"), cards.value("tile-size","width"),
        cards.value("tile-size","height"), cards.value(media,"width"), cards.value(media,"height")];
      cards.pick("answer-height","Small");
      const editedCards = cards.record();
      const photo = open("part-picture", { type: "ImageBlock", props: { dyn: {
        picture: { column_width: "edge", column_inset: 11, desktop_height_px: 190 },
      } } });
      const photoValues = [photo.row("width").querySelector('[aria-pressed="true"]').textContent,
        photo.value("width","inset"), photo.value("height","heightDesktop")];
      photo.pick("width","Medium");
      const editedPhoto = photo.record();
      const picture = (settings: Data) => open("part-picture", { type: "ImageBlock", props: { dyn: { picture: settings } } });
      const storedChoice = (settings: Data) => picture(settings).row("width").querySelector('[aria-pressed="true"]').textContent;
      const savedWidths = [storedChoice({ edge_to_edge: true }), storedChoice({ column_width: "content" })];
      const framed = open("part-picture", { type: "ImageBlock", props: { dyn: {
        picture: { extend_to_frame: true, shadow: "soft" },
      } }, design_overrides: { size: { width: { custom_px: 311, exact: true }, height: "small" } } });
      const frameWidth = [framed.value("width","width"), framed.row("width").querySelector(".lg-exact-length select").value];
      framed.pick("width","Small");
      const editedFrame = framed.record();
      const button = open("part-button", { type: "ContinueButton", props: { label: "Next", dyn: {
        button_look: { width: "fit" }, exact_style: { "part-button": { root: { width: "60%", widthDesktop: "235px", height: "67px" } } },
      } } });
      button.pick("size","Full width");
      const editedButton = button.record();
      const email = open("part-email", { type: "EmailInputQuestion", props: { dyn: {
        exact_style: { "part-email": { root: { width: "75%", widthDesktop: "391px" } } },
      } } });
      const widths = [email.value("width","width")];
      email.row("width").querySelector('[data-exact-property] button').click();
      widths.push(email.value("width","widthDesktop"));
      email.pick("width","Large");
      return { textValues, textMenu, editedText, cardValues, editedCards, photoValues, editedPhoto, savedWidths, frameWidth,
        editedFrame, editedButton, widths, editedEmail: email.record() };
    });
    expect(result.textValues).toEqual(["14.5","135","425","Right"]);
    for (const key of ["size","lineHeight","weight","align","width","height"]) expect(result.textMenu).not.toContain(key);
    expect(result.editedText.props.dyn.text_look).not.toHaveProperty("size_px");
    expect(result.editedText.props.dyn.text_look).not.toHaveProperty("line_height_pct");
    expect(result.editedText.props.dyn.exact_style["part-text"].root).toEqual({ weight: 425 });
    expect(result.cardValues).toEqual(["120","87","76","0","17","130","89","67","55"]);
    expect(result.editedCards.props.dyn.choice_look).toEqual({ corner_radius: 0, picture_width: 67, picture_height: 55 });
    expect(result.editedCards.props.dyn.answer_media).toEqual({ tile_width: 130, tile_height: 89 });
    expect(result.editedCards.design_overrides.size.height).toBe("small");
    expect(result.photoValues).toEqual(["Edge to edge","11","190"]);
    expect(result.editedPhoto.props.dyn.picture).toEqual({ desktop_height_px: 190 });
    expect(result.editedPhoto.design_overrides.size.width).toBe("m");
    expect(result.savedWidths).toEqual(["Edge to edge","Full"]);
    expect(result.frameWidth).toEqual(["311","frame"]);
    expect(result.editedFrame.props.dyn.picture).toEqual({ shadow: "soft" });
    expect(result.editedFrame.design_overrides.size).toEqual({ width: "s", height: "small" });
    expect(result.editedButton.props.dyn.exact_style["part-button"].root).toEqual({ height: "67px" });
    expect(result.editedButton.props.dyn.button_look.width).toBe("full");
    expect(result.widths).toEqual(["75","391"]);
    expect(result.editedEmail.props.dyn?.exact_style).toBeUndefined();
    expect(result.editedEmail.design_overrides.size.width).toBe("l");
  } finally {
    await surface.close();
  }
});

it("shows saved button choices in their owning rows and preserves retired borders until replaced", async () => {
  if (!page) throw Error("Chromium is required for merged controls");
  const surface = await page.context().newPage();
  try {
    const entry = "part-button";
    const root = { position: "sticky", align: "right", capitals: "lowercase", borderStyle: "ridge" };
    const record = { type: "ContinueButton", props: { label: "Next", dyn: {
      stick: { to: "bottom" }, button_style: { align: "left", shadow: "soft" }, button_look: { letters: "caps_spaced" },
      exact_style: { [entry]: { root } },
    } } };
    expect(validStyles(record.props.dyn.exact_style, "part")).toBe(true);
    await surface.setContent(renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
    await surface.addScriptTag({ content: inspectorClientScript() });
    const result = await surface.evaluate(({ entry, record }) => {
      const w = globalThis as Data, doc = w.document, api = w.__LG_INSPECTOR__;
      api.populate(entry, record, { owner: "part" });
      const row = (name: string) => doc.querySelector('[data-insp-control="' + entry + '/style/' + name + '"]');
      const pressed = (name: string) => [...row(name).querySelectorAll('[aria-pressed=true]')].map(el => el.textContent);
      const state = ["position", "more-style/alignment", "letters"].map(pressed);
      const choices = ["position", "letters"].map(name => row(name).querySelector("[data-inline-key]").value);
      const menu = [...doc.querySelectorAll('select[aria-label="Property"] option')].map(el => el.value);
      const border = doc.querySelector('select[aria-label="Border style"]');
      const saved = [border.value, border.selectedOptions[0].textContent, border.selectedOptions[0].disabled];
      const offered = [...border.options].filter(o => !o.disabled).map(o => o.value);
      const initial = api.collect(record);
      const pick = (name: string, label: string) => row(name).querySelector('[data-insp-option="' + label + '"]').click();
      pick("position", "Stuck to the top");
      pick("more-style/alignment", "Centre");
      pick("letters", "Aa");
      const edited = api.collect(record).record.props.dyn;
      border.value = "dotted";
      border.dispatchEvent(new w.Event("change", { bubbles: true }));
      return { state, choices, menu, saved, offered, initial, edited, replaced: api.collect(record).record.props.dyn };
    }, { entry, record });
    expect(result.state).toEqual([["Custom"], ["Right"], ["Custom"]]);
    expect(result.choices).toEqual(["sticky", "lowercase"]);
    for (const key of ["position", "align", "capitals"]) expect(result.menu).not.toContain(key);
    expect(result.saved).toEqual(["ridge", "Saved style", true]);
    expect(result.offered).toEqual(["", "none", "solid", "dashed", "dotted"]);
    expect(result.initial).toEqual({ changed: false, record });
    expect(result.edited).toEqual({
      stick: { to: "top" }, button_style: { shadow: "soft" }, button_look: { letters: "as_typed" },
      exact_style: { [entry]: { root: { borderStyle: "ridge" } } },
    });
    expect(result.replaced.exact_style[entry].root).toEqual({ borderStyle: "dotted" });
  } finally {
    await surface.close();
  }
});

const widgetVM = new Script(inspectorClientScript());
let panelVM: { entry: string; window: Data } | undefined;
function headless(entry: string) {
  if (panelVM?.entry === entry) return panelVM.window;
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window: Data = { document };
  widgetVM.runInNewContext({ window, document });
  panelVM = { entry, window };
  return window;
}

type Edit = Pick<Row, "entry" | "owner" | "role"> & {
  action?: "preset" | "reset" | "repeat"; record: Data; values: Data; controls: Record<string, string>; sectionId: string; providers: Record<string, Data>;
  merged?: { role: string; peer: string; controls: Record<string, string> };
};
function drive({ action, entry, owner, record, role, values, controls, sectionId, providers, merged }: Edit, w: Data = globalThis as Data): Data {
  const api = w.__LG_INSPECTOR__;
  api.studio = owner === "section" ? { state: () => ({ public_id: sectionId }), selected: () => null } : undefined;
  for (const [key, value] of Object.entries(providers)) api.records(key, { read: () => value });
  api.populate(entry, record, { owner });
  const panel = w.document.querySelector('[data-insp-entry="' + entry + '"]');
  const slot = panel.querySelector('[data-insp-widget-slot="exact-style"]');
  function pick(host: any, name: string) { return host.querySelector('[aria-label="' + name + '"]'); }
  function set(el: any, value: unknown) {
    if (!el || el.disabled) throw Error("No enabled input for " + value);
    el.value = String(value);
    if (el.value !== String(value)) throw Error("No choice " + value);
    if (el.dispatchEvent) el.dispatchEvent(new w.Event("change", { bubbles: true }));
    else {
      el.onchange?.();
      el.fire("change");
    }
  }
  function show(field: any) {
    const tab = field.closest("[data-insp-tab]")?.getAttribute("data-insp-tab");
    if (tab) panel.querySelector('[data-insp-tab-btn="' + tab + '"]')?.click();
    for (let el = field; el && el !== panel; el = el.parentNode) if (el.tagName === "DETAILS") el.open = true;
  }
  show(slot);
  // Drive the two original routes while both are exposed. After a merge,
  // follow the remaining visible control, whose binding we audit separately.
  if (merged && ![...pick(slot, "Element").querySelectorAll("option")].some(o => o.value === merged.peer)) {
    role = merged.role;
    controls = merged.controls;
  }
  set(pick(slot, "Element"), role);
  if (api.collect(record).changed) throw Error("Opening the picker changed the record");
  for (const [key, v] of Object.entries(values)) {
    const base = key.replace(/Desktop$/, ""), wide = key.endsWith("Desktop");
    const id = controls[key];
    const field = id ? panel.querySelector('[data-insp-control="' + id + '"]') : null;
    if (id && !field) throw Error("Missing row " + id);
    const menu = pick(slot, "Property");
    const listed = [...menu.querySelectorAll("option")].some(el => el.value === base);
    const available = field && !field.hidden && !field.hasAttribute("data-insp-pending") && !field.hasAttribute("data-insp-unavailable");
    const custom = available ? field.querySelector("[data-exact-custom]") : null;
    // A conditional or secondary-owner control can be unavailable on this
    // record. A visible preset must own the edit, even if its link broke.
    const preset = available && field.querySelector("[data-insp-option]");
    if (listed && (custom || preset && !preset.disabled)) throw Error("Unmerged preset " + id + "/" + key);
    if (!listed && !available) throw Error("No owner for " + role + "/" + key);
    const host = listed ? slot : field;
    show(host);
    if (action === "preset" && id) {
      // A separate group may keep its own colour selector or position
      // radios. Exercise that real control even when More style is visible.
      if (listed) {
        const radio = available && field.querySelector('input[type="radio"]:not([disabled])');
        const select = available && field.querySelector("select");
        if (radio) {
          const choice = field.querySelector('input[type="radio"][value="top"]') ?? radio;
          choice.click();
        } else if (select && !select.disabled) {
          const option = [...select.options].find(o => !o.disabled && o.value && !o.value.startsWith("own_"));
          if (!option) throw Error("No alternative preset " + id);
          set(select, option.value);
        } else {
          // For example, a pop-up without a selected rule has only the
          // local picker. Changing it cannot require creating a rule.
          set(menu, base);
          const reset = [...slot.querySelectorAll("button")].find(b => b.textContent === "Reset");
          if (reset && !reset.hidden) reset.click();
        }
        continue;
      }
      // Exercise the panel's own buttons, select or number, including rows
      // delegated to another widget (timeline, drag handle, colour group).
      const chips = [...field.querySelectorAll("[data-insp-option]")].filter(b =>
        !b.disabled && !b.hidden && !b.closest("[data-exact-editor]") && !b.hasAttribute("data-exact-custom"));
      const chip = chips.find(b => b.getAttribute("data-insp-option") === "× top right") ??
        chips.find(b => ["Medium", "Centre", "Theme", "Auto", "None"].includes(b.dataset.inspOption)) ?? chips[0];
      if (chip) chip.click();
      else {
        const input = field.querySelector("[data-insp-input]");
        if (input?.tagName === "SELECT") {
          const opts = [...input.options].filter(o => !o.disabled && !o.hasAttribute("data-insp-picked") && !o.value.startsWith("own_"));
          const inherited = opts.find(o => o.value === "" || o.value.startsWith("Theme:"));
          set(input, (inherited ?? opts[0])!.value);
        }
        else if (input) {
          const device = [...field.querySelectorAll("button")].find(b => b.textContent === "Desktop");
          if (device && (device.getAttribute("aria-pressed") === "true") !== wide) device.click();
          set(input, "");
        } else throw Error("Missing preset " + id);
      }
      continue;
    }
    if (listed) set(menu, base);
    else if (base === "align") {
      const chip = field.querySelector('[data-exact-choice="' + v + '"]') ??
        (entry === "part-contact" && field.querySelector('[data-insp-option="Right"]'));
      if (!chip) throw Error("Missing alignment " + id);
      if (chip.getAttribute("aria-pressed") !== "true") chip.click();
      continue;
    } else if (custom) {
      if (custom.disabled || custom.hidden || custom.getClientRects && !custom.getClientRects().length) throw Error("Unavailable Custom " + id);
      if (custom.getAttribute("aria-expanded") !== "true") custom.click();
      if (custom.getAttribute("aria-expanded") !== "true") throw Error("Closed Custom " + id);
    } else if (field.getAttribute("data-insp-type") === "color") {
      const own = field.querySelector("[data-insp-own]");
      own.open = true;
      set(own.querySelector("[data-insp-hex]"), (v as Data).hex);
      set(pick(own, "Colour opacity"), (v as Data).alpha);
      continue;
    } else if (field.getAttribute("data-insp-type") !== "num") throw Error("Missing Custom " + id);
    const device = [...host.querySelectorAll("[data-exact-property] button")].find(el => el.textContent === "Desktop");
    if (device && (device.getAttribute("aria-pressed") === "true") !== wide) device.click();
    if (!device && wide) throw Error("Missing Desktop " + id);
    const inline = custom && host.querySelector('[data-inline-key="' + key + '"]');
    if (custom && (!inline || inline.closest("[data-exact-editor]")?.hidden)) throw Error("Missing inline " + id + "/" + key);
    const group = inline?.closest("[data-exact-property]") ?? host.querySelector("[data-exact-property]") ?? host;
    if (action === "reset") {
      const reset = [...group.querySelectorAll("button")].find(b => b.textContent === "Reset");
      if (reset) {
        if (reset.hidden) throw Error("Hidden Reset for " + role + "/" + key);
        reset.click();
      } else set(inline || group.querySelector("input"), "");
      continue;
    }
    if (typeof v === "object") {
      const data = v as Data;
      if ("x" in data) { set(pick(group, "Horizontal"), data.x); set(pick(group, "Vertical"), data.y); }
      if ("blur" in data) { set(pick(group, "Blur"), data.blur); set(pick(group, "Spread"), data.spread); set(pick(group, "Shadow"), "inner"); }
      if ("hex" in data) {
        if (pick(group, "Border colour")?.tagName === "SELECT") {
          set(pick(group, "Border colour"), "own");
          set(pick(group, "Custom colour"), data.hex);
          set(field.querySelector('[data-inline-key="alpha"]'), data.alpha);
        } else {
          set(pick(group, "Hex colour"), data.hex);
          set(pick(group, "Colour opacity"), data.alpha);
        }
      }
    } else if (typeof v === "number") {
      if (inline && base === "lineHeight") set(inline.closest(".lg-exact-length").querySelector("select"), "px");
      set(inline || group.querySelector("input"), v);
    } else if (typeof v === "string" && /(?:px|%)$/.test(v)) {
      const length = inline?.closest(".lg-exact-length") ?? group;
      set(length.querySelector("select"), v.endsWith("%") ? "%" : "px");
      set(length.querySelector("input"), parseFloat(v));
    } else set(inline || group.querySelector("select"), v);
  }
  const result = api.collect(record);
  if (!result.changed && !action) throw Error("No edits collected");
  // Deselecting runs the engine's applyEdits against the original
  // component. Save that actual component, including any binder clears.
  api.select(null);
  return record;
}

function controlId(row: Row, key: string) {
  const cell = row.cells[key];
  if (cell && "after" in cell && cell.after !== "HOLE" && cell.after.id !== cell.after.bindingId) return cell.after.id;
}

async function edit(row: Row, record: Data, values: Data, browserPage: Page | null = page ?? null, action?: Edit["action"], merged?: Edit["merged"]) {
  const { entry, owner, role } = row;
  const controls = Object.fromEntries(Object.keys(values).map(key => [key, controlId(row, key) ?? ""]));
  const providers: Record<string, Data> = {};
  if (owner === "theme") providers.frame = { template: "centered", version: 1 };
  if (owner === "section") {
    for (const key of ["quote-area:flow", "quote-area:popup-rule", "quote-area:popups", "quote-area:progress"] as const) {
      providers[key] = db.initial(key, "");
    }
  }
  const input = { action, entry, owner, role, record, values, controls, sectionId: db.section.public_id, providers, merged };
  return browserPage ? browserPage.evaluate(drive, input) : drive(input, headless(entry));
}

it("drives the production widget without a browser, including desktop, ink and shadow", async () => {
  const row = STYLE_MATRIX.find(r => r.entry === "part-button" && r.role === "root")!;
  const { entry, role } = row;
  const values = Object.fromEntries(coveredKeys(row).map(key => [key, probe(row, key)[0]]));
  const result = await edit(row, initial(row), values, null);
  const { padding, ...individual } = values;
  const group = stylePath(entry) + "." + entry + "." + role;
  expect(get(result, group)).toEqual(individual);
  const resetEdges = await edit(row, result, { padding }, null);
  const next = get(resetEdges,group);
  expect(next.padding).toBe(padding);
  for (const side of ["Left","Right","Top","Bottom"]) expect(next["padding" + side]).toBeUndefined();
});

function initial(row: Row): Data {
  if (row.owner !== "part") {
    const record = db.initial(row.owner, stylePath(row.entry));
    if (row.role === "continueArea") record.content_json.components.pop(); // use the generated Continue
    if (row.role === "pinnedButton") record.content_json.components.at(-1).props = { dyn: { stick: { to: "bottom" } } };
    if (row.entry === "part-create-account" || row.entry === "part-popup" || row.entry === "part-exit-offer") {
      const list = record.content_json.components;
      list.splice(2, 2, { type: "TextBlock", question_id: "legal", props: { role: "legal", text: "Terms" } });
      if (row.entry === "part-create-account") list.splice(2, 0,
        { type: "EmailInputQuestion", internal_field: "email", question_id: "email", props: { label: "Email", helper: "Used to sign in", icon: "shield", dyn: { answer_motion: { valid: "tick_appears" } } } },
        { type: "FreeTextQuestion", internal_field: "password", question_id: "password", props: { label: "Password", dyn: { secret: true, hidden_typing: { show_hide: true } } } });
      if (row.role === "decline") list.at(-1).props = { label: "Skip", dyn: { button_action: { do: "popup_close" } } };
      if (row.role === "price") list.at(-1).props = { label: "Claim", dyn: { button_action: { do: "price_list", list: "extra" } } };
    }
    return record;
  }
  // Select the grid that really draws the literal checkmark, including
  // the database-backed icon card variant.
  const mark = row.role === "marker" && ["part-choice", "part-answers-table", "part-car"].includes(row.entry);
  if (row.entry === "part-legal" && row.role === "root") {
    return { type: "LegalNote", question_id: "legal", props: { html: "Read terms" } };
  }
  const part = representative(mark ? { ...row, role: "badge" } : row);
  // A named switch also renders in the production script-free preview.
  if (row.entry === "part-number" && part.props.dyn.units) part.props.dyn.units.switch_label_b = "Feet";
  if (mark) {
    delete part.choices[0].badge;
    part.props.selected_marker = "mark";
  }
  if (row.role === "root" && ["part-text", "part-trust"].includes(row.entry)) {
    part.props.dyn.text_look = { background: "soft_box_theme_colour" };
  }
  if (row.entry === "part-tick-box" && row.role === "tick") part.props.dyn.tick_box.look = "switch";
  if (row.role === "toast") part.props.dyn.answer_toast = { height: "custom", height_px: 56 };
  if (row.role === "strip" && row.entry === "part-slides") part.props.dyn.show_as = { mode: "slides", nav: "tabs", labels: ["A", "B"] };
  return part;
}

const chrome = new Map<boolean, string>();
function baseSheet(framed: boolean) {
  if (!chrome.has(framed)) chrome.set(framed, funnelChromeCss(getFunnelDesign(), "#lg-funnel-root", { frameRegions: framed }));
  return chrome.get(framed)!;
}

// A timer or pop-up needs the full Play session, including its quote data.
// Run Studio's actual assembler over Play responses only. In particular an
// exit offer needs its own preceding plan, never the visitor's HTML.
const assemble = playModule.script.slice(playModule.script.indexOf("function assemble("), playModule.script.indexOf("function quoteVariables("));
async function playSession(html: string, popup: boolean, plan?: string) {
  return page!.evaluate(({ assemble, html, popup, plan }) => {
    const w = globalThis as Data;
    const units = (plan ? [plan, html] : [html]).map(source => {
      const doc = new w.DOMParser().parseFromString(source, "text/html");
      const config = JSON.parse(doc.getElementById("lg-config").textContent);
      return { doc, config, section: config.sections[0], el: doc.querySelector("[data-lg-section]") };
    });
    const id = units.at(-1)!.section.section_public_id;
    const quote = popup ? { popups: { rules: [] } } : { variables: { timers: [{ id: "t1", seconds: 65, start: id }] } };
    return w.eval("(" + assemble + ")")(units, quote, popup && id) as string;
  }, { assemble, html, popup, plan });
}

async function outputs(row: Row, saved: Data, published?: ReturnType<typeof publishedStyles>) {
  const render = published ?? { getFunnelDesign, renderVariantSectionsHtml, renderQuoteFrame, dynamicPageCss };
  async function preview(body: Data) {
    if (!published) return db.request("POST", "/sections/preview", body);
    const { ctx, promises } = ctxCapture();
    const response = await published.admin.request("/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, db.environment, ctx);
    await Promise.all(promises);
    if (!response.ok) throw Error("Published preview " + response.status + " " + (await response.text()).slice(0,200));
    return response.json() as Promise<Data>;
  }
  const content = row.owner === "part" ? { components: [saved] } :
    row.owner === "section" ? saved.content : { components: [sample("TextBlock", "part-text")] };
  const design_overrides = row.owner === "section" ? saved.design_overrides : {};
  if (row.entry === "theme-popups") content.components = db.initial("section", "").content_json.components.concat({ type: "TextBlock", question_id: "legal", props: { role: "legal", text: "Terms" } });
  if (row.entry === "part-plan-stages" && row.role === "next") content.components.push({ type: "ContinueButton", question_id: "next" });
  const section = {
    public_id: db.section.public_id, headline_text: "Sample", subheadline_text: "Caption",
    continue_mode: row.entry === "part-car" ? "auto_advance" : "button",
    content_json: JSON.stringify(content), design_overrides_json: JSON.stringify(design_overrides)
  };
  const stored = db.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(section.public_id) as LeadgenSectionRow;
  const slot = row.role === "continueArea" || row.role === "pinned";
  const frame = slot ? effectiveFrame("centered", { section_slot: { continue_placement: "below_unit" } }).frame : null;
  const config = { sections: [{ components: projectSectionComponents(content.components, true), section_public_id: section.public_id }] } as LeadgenPublicConfig;
  const design = render.getFunnelDesign();
  const vehicles = {
    snapshot, makes,
    logos: { m448: "/one.svg", m474: "/two.svg" }, default_featured: [448, 474], sample: null
  };
  const rich = row.owner === "theme" || row.entry === "screen-settings" || row.entry === "part-story" || row.entry === "part-plan-stages" || row.entry === "part-popup" || row.entry === "part-exit-offer";
  const style = ["step", "stepLabel", "selected", "label"].includes(row.role) ? "numbered" : row.role === "marker" ? "icon_on_track" : "bar";
  const full = effectiveFrame("centered", {
    header: {
      enabled: true, tagline: "Sample line", secure_badge: { enabled: true, text: "Secure" },
      cta: { enabled: true, label: "Start", href: "/start" }
    },
    back: { style: "button", position: "in_header" },
    progress: { style, show_label: row.role === "label", ...(row.role === "marker" && { icon: "site_logo" }) }, background: { image_media_id: "hero.webp" },
    disclosure: { enabled: true, location: "top_bar", text: "Terms apply", link_label: "More" },
    trust_strip: { enabled: true, source: "manual", logos: [{ media_id: "hero.webp", alt: "Example partner" }], placement: "between_progress_and_unit", mobile: "scroll" },
    footer: { enabled: true, description: "Terms apply", trust_text: "Sample", show_logo: true },
    ...(slot && { section_slot: { continue_placement: "below_unit" } }),
  }).frame;
  const sectionsHtml = render.renderVariantSectionsHtml([{ section: { ...stored, ...section, continue_mode: row.entry === "part-car" ? "auto_advance" : "button" }, position: 0 }],
    design, rich ? full : frame, undefined, row.role === "next" ? null : vehicles, null);
  const paywall = row.entry === "part-exit-offer" && row.role === "price" ? render.renderVariantSectionsHtml([{
    section: { ...stored, public_id: "before", content_json: JSON.stringify({ components: [exitPlan()] }) }, position: 0
  }], design, full) : "";
  // Studio mounts each independently rendered unit in the frame selected
  // for Play and the editable canvas. A bare unit has no header or footer.
  const compose = (unit: string) => render.renderQuoteFrame({
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    frame: full, effectiveTokens: resolveTokens(design, row.owner === "theme" ? saved : null), sectionsHtml: unit, sectionCount: 2, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    progressCounter: { place: "header", format: "number", side: "right", hide_on: [] },
    siteBranding: { site_name: "Sample", logo_url: row.role === "brand" ? null : "/logo.svg", tagline: null, legal_links: [{ label: "Terms", href: "/terms" }], trust_logos: null }
  });
  const html = rich ? compose(paywall + sectionsHtml) : '<div id="lg-funnel-root" data-funnel-design="' + design.id +
    '"><main class="lg-content" data-lg-mount>' + sectionsHtml + '</main></div>';
  const visitor = row.entry === "part-story" ? await shell(content.components, { header: { enabled: true } }, {}, {}, published?.serveFunnelShell) :
    !rich && !["part-car", "part-timer"].includes(row.entry)
    ? await shell(content.components, row.entry === "part-older" ? null : {}, {}, design_overrides, published?.serveFunnelShell)
    : html + "<style>" + (published ? published.funnelChromeCss(design, "#lg-funnel-root", { frameRegions: rich }) :
      baseSheet(rich) + screenLayoutCss(sectionsHtml)) + render.dynamicPageCss(config, row.owner === "theme" ? saved as any : null, resolveTokens(design).roles) + "</style>";
  const context = slot ? { frame_context: { funnel_public_id: db.quote.funnels[0].public_id, variant_public_id: db.variant.public_id } } : {};
  const popup = ["theme-popups","part-popup","part-exit-offer"].includes(row.entry);
  const body = { ...section, ...(popup && { display_mode: "popup" }), section_public_id: section.public_id, ...context, viewport: "mobile", design_overrides, ...(row.owner === "theme" && { theme_id: "thm_inspector" }) };
  // The fallback text input gets its own Continue only when the live
  // make list is unavailable in an auto-advancing section.
  const media = db.environment.MEDIA, getFile = media.get;
  if (row.entry === "part-car" && row.role === "next") {
    resetVehicleStoreMemo();
    Object.assign(media, { get: async () => null });
  }
  let canvas: Data, play: Data;
  try {
    canvas = (await preview({ ...body, studio_canvas: true })).preview;
    play = (await preview({
      ...body, frame_context: undefined, theme_from: context.frame_context, studio_play: true, runtime: true,
    })).preview;
  } finally {
    if (media.get !== getFile) { resetVehicleStoreMemo(); Object.assign(media, { get: getFile }); }
  }
  let editable: string = canvas.html, interactive: string = play.events_html;
  // Page card is editable without a surrounding frame. In particular the
  // composer must not supply missing unit layout rules in this check.
  const withFrame = rich && !(row.role === "card" && row.owner !== "part");
  if (withFrame && !slot) {
    const inside = editable.match(/<div class="lg-content">([\s\S]*)<\/div><\/div>$/)![1]!;
    editable = compose(popup ? inside : '<section data-lg-section data-lg-index="0" data-lg-section-id="' + section.public_id + '">' + inside + '</section>');
  }
  if (withFrame || slot) {
    const mount = interactive.match(/<main class="lg-content" data-lg-mount>([\s\S]*?)<div class="lg-banners"/)![1]!;
    interactive = interactive.replace(/<div id="lg-funnel-root"[\s\S]*?<\/main><\/div>/,
      () => compose(mount).replace('id="lg-funnel-root"', 'id="lg-funnel-root" data-lg-preview="1"'));
  }
  if (page && (popup || row.entry === "part-timer")) {
    const prior = paywall && (await preview({
      ...body, section_public_id: "before", display_mode: "screen", runtime: true, studio_play: true,
      content_json: JSON.stringify({ components: [exitPlan()] }), design_overrides: {}, design_overrides_json: "{}",
    })).preview.events_html;
    interactive = await playSession(interactive, popup, prior);
  }
  return { visitor, canvas: editable + "<style>" + canvas.css + "</style>", play: interactive };
}

// Independently pin the native output, including the dynamic page sheet.
// A constant already present elsewhere in the theme is not evidence.
function nativeOutput(row: Row, key: string, path: string, value: unknown) {
  const px = value + "px";
  switch (key) {
    case "align":
      if (path === "layout.align") return value === "end" ? "margin-left:auto;margin-right:0" : "margin-left:0;margin-right:auto";
      if (row.entry === "part-iconlist") return 'data-p05-align="' + value + '"';
      if (row.entry === "part-contact") return 'data-align="' + value + '"';
      if (row.entry === "part-rating") return "justify-content:center";
      if (row.entry === "part-table") return "lg-dyn-table--" + value;
      return "text-align:" + value;
    case "gap": return "gap:" + px;
    case "above": return "margin-block:" + px;
    case "below": return "margin-block:var(--lg-space-md) " + px;
    case "corners": return (row.entry === "part-picture" ? "--lg-dyn-shape-radius:" : "border-radius:") + px;
    case "borderWidth": return (row.entry === "part-card" ? "border:" : "border-width:") + px;
    case "lineHeight": return "line-height:" + value + "%";
    case "size": {
      const sizes: Record<string, string> = {
        "part-highlight": "--lg-dyn-number-size", "part-foldout": "--lg-fold-title-size",
        "part-dropdown": "--lg-box-text", "part-beforeafter": row.role === "label" ? "--lg-compare-label-size" : "--lg-compare-caption-size",
      };
      return (sizes[row.entry] ?? (row.role === "suffix" ? "--lg-unit-size" : "font-size")) + ":" + px;
    }
    default: throw Error("No native probe for " + path);
  }
}

async function checkNative(row: Row, key: string, id: string, path: string) {
  const binding = bindings[id]!;
  if (binding.kind !== "scalar") throw Error(id);
  const source = initial(row);
  const value = probe(row, key)[0];
  const before = await outputs(row, source);
  const saved = await db.save(row.owner, await edit(row, source, { [key]: value }), path);
  expect(get(saved, path), id).toEqual(value);
  const result = await outputs(row, saved);
  const declaration = nativeOutput(row, key, path, value);
  for (const name of ["visitor", "canvas", "play"] as const) {
    if (result[name].split(declaration).length <= before[name].split(declaration).length) {
      throw Error(name + " missing " + id + " " + declaration);
    }
  }
}

type Output = Awaited<ReturnType<typeof outputs>>;

// This list is independent of selector lookup. In an offline run a missing
// static target must still fail. Runtime-only controls remain unverified,
// even though the widget, DB, and all three CSS checks still run for them.
function needsRuntime({ entry, role }: Row) {
  if (role === "root") return entry === "part-tick-box";
  if (["part-ring-loader", "part-line-chart", "part-bars-chart", "part-cycle", "part-scale",
    "part-beforeafter", "part-in-page-progress", "theme-popups"].includes(entry)) return true;
  if (entry === "part-addon-offer" && role === "total") return true;
  if (entry === "part-car" && role === "answerIcon") return true;
  if (["part-plan-cards", "part-checkout", "part-addon-offer"].includes(entry)) {
    return !["list", "card", "chosen", "payment", "name", "renewal", "summary", "item", "itemLabel", "total", "amount", "guarantee"].includes(role);
  }
  if (["part-choice", "part-car", "part-multi-select", "part-picture-answers", "part-answers-table"].includes(entry)) {
    return ["units", "unit", "pickedUnit"].includes(role);
  }
  if (["part-popup", "part-exit-offer"].includes(entry)) return ["shade", "close", "decline", "price"].includes(role);
  if (entry === "part-timer") return ["slot", "digit", "separator"].includes(role);
  if (entry === "part-tick-box") return ["copy", "link", "tick"].includes(role);
  return ["rankValue", "valid", "reveal", "complete", "country", "more"].includes(role) ||
    entry === "part-date" && ["option", "skip"].includes(role) || entry === "part-story" && role === "logo";
}

// Roles that a shared template used to offer even though the renderer
// does not draw that feature. Check for the feature itself, independently
// of the target registry, on a saved root with working styles.
const absentSelectors: Record<string, string> = {
  link: "a, [data-l2-link], .lg-legal-link, [data-lg-clamp] button",
  other: "[data-lg-other-trigger]", otherList: "[data-lg-other-panel]",
  secondary: ".lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub",
  badge: ".lg-card-badge", icon: ".lg-field-icon,.lg-amount-icon", valid: "[data-l2-valid-tick]",
  picture: "img,video", summary: "[data-l9-summary],[data-l9-preview-part=summary]",
  item: "[data-l9-line],[data-l9-daily],.l9-preview-pair", itemLabel: "[data-l9-label]",
  amount: "[data-l9-amount]", discount: "[data-l9-discount],[data-l9-save]",
  secure: "[data-l9-secure]", guarantee: "[data-l9-guarantee],[data-l9-preview-part=guarantee]",
};

function checkShape(row: Row, element: MiniNode, selector: string) {
  const tag = element.tagName, { surface, role } = row;
  const excluded = (key: string) => "reason" in row.cells[key]!;
  const shapes: Record<string, string[]> = {
    rect: ["RECT"], glyph: ["TEXT"], point: ["CIRCLE"], area: ["POLYGON", "PATH"],
    progress: ["CIRCLE", "PATH"], line: ["LINE", "CIRCLE", "PATH"], icon: ["SVG"],
  };
  if (shapes[surface] && !shapes[surface]!.includes(tag)) throw Error("Wrong SVG geometry " + tag);
  if (tag === "RECT" && excluded("corners")) throw Error("Rectangle with no corners control");
  const media = ["IMG", "VIDEO", "CANVAS"].includes(tag) || element.hasAttribute("data-l2-media") &&
    element.getAttribute("data-l2-media") === "picture" || element.hasAttribute("data-studio-layout-cover") ||
    element.hasAttribute("data-lg-exact-cover") || element.hasAttribute("data-lg-rating-avatar") && !!element.querySelector("img");
  if (media && ["fit", "ratio", "place"].some(excluded)) throw Error("Media target lacks picture controls");
  if (!excluded("fit") && !media && !element.querySelector("img,video") && !(role === "marker" && selector.endsWith("::after"))) {
    throw Error("No media on picture target " + element.tagName);
  }
  const text = element.childNodes.some(n => n.nodeType === 3 && /\S/u.test(n.text));
  // A pseudo-element owns the mark or fill. The label belongs to its host.
  if (text && excluded("size") && (!selector.includes("::") || element.className.includes("lg-card-check"))) throw Error("Text run without type controls");
  if (surface === "illustration" && role === "cover" && !text && !element.querySelector("canvas[data-lg-scratch-cover]")) throw Error("Missing scratch caption");
  if (excluded("gap") && element.children.some(e => ["LI", "TR"].includes(e.tagName)) && element.children.length > 1) {
    throw Error("Repeated rows without spacing controls");
  }
}

const surfaces = ["visitor", "canvas", "play"] as const;
type SurfaceName = typeof surfaces[number];

function paintSelector(row: Row, selector: string, key: string) {
  const target = row.target!;
  const lettering = row.role === "cover" && ["colour","size","lineHeight","weight","spacing","capitals","align","fit","place"].includes(key);
  const property = lettering ? target.effects : key === "fit" || key === "place" ? target.backgroundImage :
    ["opacity", "motion", "duration", "delay", "distance", "easing"].includes(key) ? target.effects : undefined;
  if (!property) return selector;
  const scope = row.owner === "theme" ? ":is(#lg-funnel-root,.lg-preview)" :
    selector.match(/\[data-lg-exact(?:-screen)?="[^"]+"\]/)![0];
  return property.replaceAll("&", scope);
}

// Use the same cross-frame painter as Studio. Scripts in the editable
// document are inert. The helper obtains its own projection via the admin API.
async function drawCanvas(saved: Data, markup: string, selector: string, painter: string) {
  await live.goto("https://matrix.invalid/");
  await live.evaluate(({ saved, markup, id }) => {
    const w = globalThis as Data;
    w.__LG_INSPECTOR__ = { studio: {
      draftSection: () => ({ content: { components: [saved] } }), state: () => ({ public_id: id, content: { components: [saved] } }),
    } };
    const frame = w.document.createElement("iframe");
    frame.id = "lg-studio-canvas-frame";
    w.document.body.appendChild(frame);
    frame.contentDocument.body.innerHTML = '<div id="lg-studio-canvas-render">' + markup + '</div>';
  }, { saved, markup, id: db.section.public_id });
  await live.addScriptTag({ content: painter });
  const element = live.frameLocator("#lg-studio-canvas-frame").locator(selector.replace(/::(before|after)/g, "")).first();
  return element.evaluate(el => ({ rendered: el.outerHTML, html: el.ownerDocument.documentElement.innerHTML }),
    undefined, { timeout: 3000 });
}

// Accept one surface only. The editable document never boots the runtime.
// The two Studio painters below operate on its own draft and preview route.
async function hydrate(row: Row, saved: Data, markup: string, name: SurfaceName, selector: string) {
  if (name === "canvas") {
    if (["Visual", "Rating", "InPageProgress"].includes(saved.type)) {
      return drawCanvas(saved, markup, selector, bindChartCanvas);
    }
    if (row.entry === "part-beforeafter") {
      return drawCanvas(saved, markup, selector, "var inspector = window.__LG_INSPECTOR__;" + valueCanvasScript);
    }
    throw Error("canvas has no element for " + selector);
  }
  const rendered = await renderLive(row, saved, markup, selector, name).catch(error => {
    throw Error(name + " " + String(error), { cause: error });
  });
  if (!rendered) throw Error(name + " has no element for " + selector);
  const html = await live.evaluate(() => {
    const document = (globalThis as Data).document;
    for (const input of document.querySelectorAll("input")) input.toggleAttribute("checked", input.checked);
    const copy = document.documentElement.cloneNode(true);
    copy.querySelectorAll("script").forEach((s: any) => s.remove());
    return copy.innerHTML as string;
  });
  return { html, rendered };
}

// Resolve the probes in Chromium, including the cascade, actual element,
// pseudo-element and desktop media query. A declaration in another rule or
// a second surface can never satisfy this surface's assertion.
type PresetReading = { keys: string[]; values: Record<string, string[]> };

async function verifyComputed(row: Row, saved: Data, output: Partial<Output>, selector: string, keys: string[], preset?: PresetReading,
  goals: Record<string, string> = {}) {
  const probes = keys.concat(preset?.keys ?? []).map(key => {
    const declaration = goals[key] ?? expected(row, key);
    return { key, read: !!preset?.keys.includes(key), selector: paintSelector(row, selector, key), declaration,
      properties: longhands(declaration.split(":")[0]!) };
  });
  return measures.evaluate(({ output, probes, role, entry, saved, paint, width, css }) => {
    const w = globalThis as Data;
    const credit: Record<string, string[]> = {};
    const frames: any[] = [];
    try {
      for (const [surface, html] of Object.entries(output)) {
        const frame = w.document.createElement("iframe");
        frame.width = "390";
        frame.height = "750";
        frames.push(frame);
        w.document.body.appendChild(frame);
        const doc = frame.contentDocument, view = frame.contentWindow;
        doc.documentElement.innerHTML = html;
        // Measure settled styles at both widths, without interpolating
        // dimensions between media queries. Keep animation values intact.
        doc.head.appendChild(doc.createElement("style")).textContent =
          "*,*::before,*::after{transition-property:none!important}";
        if (surface === "canvas" && saved.type && !doc.querySelector("[data-studio-layout-cover],[data-lg-slide-track],[data-lg-rank]")) {
          w.eval("(" + paint + ")")(doc, [saved], {}, w.eval("(" + width + ")"), css);
        }
        if (role === "disabled") doc.querySelector("[data-lg-continue]")?.setAttribute("disabled", "");
        if (role === "picked") doc.querySelector("[data-lg-choice]")?.setAttribute("aria-checked", "true");
        const reference = doc.body.appendChild(doc.createElement("div"));
        for (const desktop of [false, true]) {
          if (desktop) frame.width = "1280";
          // A delayed Fade starts at zero even when its final opacity is
          // correct. Finish it without disabling the authored animation.
          if (probes.some(p => p.declaration === "animation-name:lg-exact-fade")) {
            for (const animation of doc.getAnimations()) {
              if (animation.animationName === "lg-exact-fade" && Number.isFinite(animation.effect.getComputedTiming().endTime)) animation.finish();
            }
          }
          const tests = probes.filter(p => desktop ? p.key.endsWith("Desktop") || !probes.some(other => other.key === p.key + "Desktop")
            : !p.key.endsWith("Desktop"));
          reference.style.cssText = tests.filter(p => !p.read).map(p => p.declaration).join(";");
          const compare = reference.computedStyleMap();
          for (const { key, selector, properties, read } of tests) {
            const node = doc.querySelector(selector);
            const pseudo = node ? "" : selector.match(/::(?:before|after)/)?.[0];
            const element = node ?? doc.querySelector(selector.replace(/::(?:before|after)/g, ""));
            if (!element) throw Error(surface + " has no element for " + key + " " + selector);
            // Chromium lacks typed OM on pseudo-elements. Read computed
            // units before used-size clamping by the containing block.
            if (pseudo) doc.documentElement.style.display = "none";
            for (const name of properties) {
              const target = view.getComputedStyle(element, pseudo);
              let actual = String(element.computedStyleMap().get(name)), goal = String(compare.get(name));
              if (pseudo || name.startsWith("--")) {
                actual = target.getPropertyValue(name);
                goal = view.getComputedStyle(reference).getPropertyValue(name);
              }
              if (key === "background" && element.dataset.lgExactCover === "paint") {
                // The scratch painter consumes this colour and clears its host
                // so that removing the bitmap also removes the cover.
                actual = target.getPropertyValue("--lg-dyn-role-exact-cover").trim();
              }
              if (goal.endsWith("%") && ["screen-settings", "theme-frame"].includes(entry)) {
                if (["page", "column", "content"].includes(role) && name.endsWith("height")) {
                  goal = parseFloat(goal) * view.innerHeight / 100 + "px";
                }
                if (role === "pinned" && name.endsWith("width")) {
                  const column = element.closest(".lg-frame-slot");
                  if (column && view.getComputedStyle(column).containerType === "inline-size") {
                    const style = view.getComputedStyle(column);
                    const width = column.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
                    const value = parseFloat(goal) * width / 100;
                    if (Math.abs(parseFloat(actual) - value) < 0.51 && actual.endsWith("px")) goal = actual;
                  }
                }
              }
              if (read) {
                // The published canvas draws a stroked tick, whereas the
                // hydrated media box uses color. Compare the visible ink
                // on both surfaces, not the SVG's inherited text color.
                if (key === "colour" && element.matches(".lg-text-li > svg[stroke]")) actual = target.stroke;
                // Before separate fill and track layers the ring was a
                // single conic gradient. Read the corresponding colour stop.
                if (key === "background" && element.matches(".lg-range-radial-outer") && target.backgroundImage.startsWith("conic-gradient(")) {
                  const stops = target.backgroundImage.match(/rgba?\([^)]+\)/g);
                  if (stops?.length !== 2) throw Error("Unrecognised dial fill " + target.backgroundImage);
                  actual = stops[role === "fill" ? 0 : 1];
                }
                if (actual === "undefined") throw Error(surface + " has no computed " + name);
                (credit["preset." + key] ??= []).push([surface, frame.width, name, actual].join(" "));
                continue;
              }
              if (actual !== goal || !goal || goal === "undefined") {
                throw Error([surface, key, name, JSON.stringify(actual), "expected", JSON.stringify(goal), element.tagName, pseudo].join(" "));
              }
            }
            if (pseudo) doc.documentElement.style.display = "";
            if (!read && key === "gap" && role === "card" && ["screen-settings", "theme-frame"].includes(entry)) {
              const children = [...element.children].filter(n => !n.hidden && !n.matches("script,style,[data-lg-part-space]"));
              if (!/flex|grid/.test(view.getComputedStyle(element).display) ||
                  children.some(n => view.getComputedStyle(n).marginBlock !== "0px")) throw Error(surface + " inactive page card gap");
            }
            if (desktop || probes.some(other => other.key === key + "Desktop")) (credit[key] ??= []).push(surface);
          }
        }
      }
      return credit;
    } finally { frames.forEach(f => f.remove()); }
  }, { output, probes, role: row.role, entry: row.entry, saved, paint: paintLayoutCanvas.toString(), width: rankBarWidth.toString(), css: rankBarCss });
}

async function match(row: Row, saved: Data, output: Output, selector: string, keys: string[] = [], preset?: PresetReading,
  goals?: Record<string, string>) {
  const found: Partial<Record<SurfaceName, MiniNode>> = {};
  const pages = { ...output };
  if (page) {
    const hits = await staticMatches(page, row, saved, output, selector);
    for (const name of surfaces) if (hits[name]) found[name] = parseHtml(hits[name]).children[0]!;
  } else {
    for (const name of surfaces) {
      found[name] = renderedElement(output[name], selector, row.role, name === "canvas" && row.owner === "part" ? saved : undefined);
    }
  }
  if (row.absent) {
    if (surfaces.some(name => found[name])) throw Error("NA hides a rendered element " + selector + " " + surfaces.filter(name=>found[name]).join(","));
    if (page) for (const name of ["visitor","play"] as const) {
      if (await renderLive(row, saved, output[name], selector, name)) throw Error("NA hides a rendered element on " + name + " " + selector);
    }
    return [];
  }
  const deck = row.role === "track" && selector.includes("slide-track");
  const radial = row.entry === "part-slider" && ["track", "fill"].includes(row.role);
  for (const name of surfaces) {
    const required = row.family === "buttons" || radial || name === "canvas" && (deck || row.role === "cover");
    if (!found[name] && (required || row.role === "root" && !needsRuntime(row))) throw Error(name + " has no element for " + selector);
    if (page && (!found[name] || name === "play" && deck || name !== "canvas" &&
        (row.role === "cover" || row.entry === "part-iconlist" && row.role === "icon" ||
         goals && (row.entry === "part-foldout" || row.entry === "part-dropdown")))) {
      const drawn = await hydrate(row, saved, output[name], name, selector);
      pages[name] = drawn.html;
      found[name] = parseHtml(drawn.rendered).children[0]!;
    }
    // A preset-only read can be the published editor's fallback (such
    // as its SVG icon). The new media controls must match the current
    // target's shape on every visit, including the return to the preset.
    if (found[name] && (!preset || keys.length)) checkShape(row, found[name], selector);
  }
  if (!page) {
    if (surfaces.every(name => !found[name]) && !needsRuntime(row)) throw Error("No rendered element for " + selector);
    return [];
  }
  const credit = await verifyComputed(row, saved, pages, selector, keys, preset, goals);
  if (preset) for (const key of preset.keys) {
    const values = credit["preset." + key];
    if (!values || values.length < 6) throw Error("Incomplete preset " + key);
    preset.values[key] = values;
  }
  return keys.filter(key => surfaces.every(name => credit[key]?.includes(name)));
}

async function checkAbsent(row: Row) {
  const child = absentSelectors[row.role];
  if (!child) throw Error("No absence probe for " + row.role);
  const record = await edit({ ...row, role: "root" }, initial(row), { opacity: 50 });
  const saved = await db.save(row.owner, record, stylePath(row.entry));
  const output = await outputs(row, saved);
  const scope = "[" + output.visitor.match(/ data-lg-exact="([^"]+)"/)![0].trim() + "]";
  if (!renderedElement(output.visitor, scope, "root")) throw Error("Missing parent for absence probe");
  const beside = row.role === "valid" ? ",[data-l2-valid-box]:has(" + scope + ") > [data-l2-valid-tick]"
    : row.role === "icon" ? ",.lg-field-box:has(" + scope + ") > .lg-field-icon" : "";
  await match(row, saved, output, scope + " :is(" + child + ")" + beside);
}

for (const family of FAMILIES) if (counts(family.rows).covered) it(family.name + " saves, reloads and renders every covered cell on visitor, canvas and Play", async () => {
  let submitted = 0, kept = 0, styled = 0, edited = 0, drawn = 0;
  const pending: Row[] = [];
  const errors: Error[] = [];
  for (const variant of family.rows) {
    const row = await ownerRow(variant);
    const tag = variant.entry + "/" + variant.role;
    try {
      if (row.absent) {
        await checkAbsent(row);
        continue;
      }
      const exact: string[] = [];
      for (const key of coveredKeys(row)) {
        const cell = row.cells[key]!;
        if (!("after" in cell) || cell.after === "HOLE") throw Error(key);
        if (cell.after.native) {
          await checkNative(row, key, cell.after.id, cell.after.path);
          const source = await edit(row, initial(row), { [key]: probe(row, key)[0] });
          const native = await db.save(row.owner, source, cell.after.path);
          expect(get(native, cell.after.path)).toEqual(probe(row, key)[0]);
          const markup = await outputs(row, native);
          const attr = nativeOutput(row, key, cell.after.path, probe(row, key)[0]);
          const selector = ".lg-stack[" + attr + "]";
          for (const name of surfaces) if (!markup[name].includes(attr)) throw Error("Missing " + attr + " on " + name);
          const credit = await match(row, native, markup, selector, [key]);
          submitted++; kept++; styled++;
          edited += credit.length; drawn += credit.length;
        } else exact.push(key);
      }
      // Complement I3's base-first and shorthand-first passes. Start at
      // Desktop, reload, edit the base, then overwrite the edges with
      // the shorthand. Derive collisions from CSS, not a property list.
      let source = initial(variant);
      const { shorthand, rest, edges } = collisionGroups(row, exact);
      const wide = exact.filter(k => k.endsWith("Desktop"));
      if (wide.length) {
        source = await commit(row, source, Object.fromEntries(wide.map(k => [k, probe(row, k)[0]])));
      }
      for (const keys of [rest, shorthand]) {
        if (!keys.length) continue;
        const values = Object.fromEntries(keys.map(key => [key, probe(row, key)[0]]));
        const changes = Object.fromEntries(Object.entries(values).filter(([k]) => !wide.includes(k)));
        submitted += keys.length;
        const saved = await commit(row, source, changes);
        source = saved;
        if (keys === shorthand) for (const key of edges) {
          expect(get(saved,[stylePath(row.entry),row.entry,row.role,key].join("."))).toBeUndefined();
        }
        for (const key of keys) {
          const cell = row.cells[key]!;
          if (!("after" in cell) || cell.after === "HOLE") throw Error("Missing " + key);
          expect(get(saved, cell.after.path), tag + "." + key).toEqual(values[key]);
          kept++;
        }
        const output = await outputs(row, saved);
        let emitted = "";
        for (const [name, html] of Object.entries(output)) {
          const sheets = parseHtml(html).querySelectorAll("style").map(node => node.textContent);
          const layer = "@layer lg-" + row.owner + "{";
          // A row-share sizing sheet can precede the part. The exact sheet
          // declares the layer order before its scoped mobile/desktop pair.
          const css = sheets.find(sheet => sheet.includes("@layer lg-part,lg-section,lg-theme;" + layer))?.split(layer)[1];
          if (!css) throw Error("Missing style layer on " + name);
          const base = css.split("}")[0]!;
          const wide = css.split("@media(min-width:640px){")[1]?.split("}")[0];
          const actual = base.split("{")[0]!;
          if (emitted && emitted !== actual) throw Error("Disagreeing selectors on " + name);
          if (wide && !wide.startsWith(actual + "{")) throw Error("Misdirected desktop rule on " + name);
          emitted = actual;
          const selector = row.target!.selector;
          const marker = html.match(row.owner === "part" ? / data-lg-exact="([^"]+)"/ : / data-lg-exact-screen="([^"]+)"/);
          if (row.owner !== "theme" && (!marker || !base.includes(marker[1]!))) throw Error("Missing scope on " + name);
          const scope = row.owner === "theme" ? ":is(#lg-funnel-root,.lg-preview)" : "[" + marker![0].trim() + "]";
          const compiled = selector.includes("&") ? selector.replaceAll("&", scope) : scope + " " + selector;
          if (actual !== compiled) throw Error("Wrong target for " + tag + " on " + name);
          const rules = css.split("@media")[0]!.split("}");
          for (const key of keys) {
            const declaration = expected(row, key) + "!important;";
            const target = paintSelector(row, compiled, key);
            const rule = key.endsWith("Desktop") ? wide : rules.find(r => r.startsWith(target + "{"));
            if (!rule?.split("{").at(-1)?.split(";").includes(declaration.slice(0, -1))) {
              throw Error(name + " missing " + key + " " + declaration);
            }
          }
        }
        styled += keys.length;
        const credit = await match(row, saved, output, emitted, keys);
        drawn += credit.length;
        edited += credit.length;
        if (!page && !pending.includes(row)) pending.push(row);
      }
    } catch (error) {
      errors.push(new Error(tag + " " + String(error), { cause: error }));
      console.error(errors.at(-1)!.message.split("\n")[0]);
    }
  }
  if (errors.length) throw new AggregateError(errors, errors.map(e => e.message.split("\n")[0]).join("\n"));
  const stats = counts(family.rows);
  const unverified = counts(pending).covered;
  // Preserve the full widget/save/stylesheet gate even when the browser
  // is absent. Only verified computed values earn cross-surface credit.
  expect([submitted, kept, styled]).toEqual([stats.covered, stats.covered, stats.covered]);
  if (page) expect(unverified).toBe(0);
  expect([edited, drawn]).toEqual([stats.covered - unverified, stats.covered - unverified]);
  console.log(family.name, { ...stats, submitted, kept, styled, edited, drawn, unverified, browser: !!page });
}, 600000); // Desktop-first adds a complete editor, PATCH and reload for each responsive target.

it("rejects a valid declaration and scope that hit no radial fill, even without Chromium", async () => {
  const row = STYLE_MATRIX.find(r => r.entry === "part-slider" && r.role === "fill")!;
  const draft = await edit(row, initial(row), { background: ink });
  const saved = await db.save(row.owner, draft, stylePath(row.entry));
  const output = await outputs(row, saved);
  const actual = output.visitor.split("@layer lg-part{")[1]!.split("{")[0]!;
  const stale = actual.split(" ")[0] + " .lg-range-fill";
  expect(output.visitor).toContain(actual + "{background-image:none!important;background-color:" + rgba);
  expect(renderedElement(output.visitor, actual, "fill")?.className).toBe("lg-range-radial-fill");
  expect(renderedElement(output.visitor, stale, "fill")).toBeUndefined();
  await expect(match(row, saved, output, stale)).rejects.toThrow("has no element");
});

it("cannot fabricate an offline edit when the widget loses its change handlers", async () => {
  const row = STYLE_MATRIX.find(r => r.entry === "part-button" && r.role === "root")!;
  const { entry } = row;
  const w = headless(entry);
  const create = w.document.createElement;
  w.document.createElement = (tag: string) => {
    const el = create(tag);
    if (tag === "input") el.fire = () => {};
    return el;
  };
  try {
    const record = initial(row);
    await expect(edit(row, record, { above: 7 }, null)).rejects.toThrow("No edits collected");
    expect(get(record, stylePath(entry))).toBeUndefined();
  } finally { panelVM = undefined; }
});

const matrixRow = (entry: string, role: string) => STYLE_MATRIX.find(r => r.entry === entry && r.role === role)!;
async function shell(components: Data[], frame: Data | null = {}, theme: Data = {}, overrides: Data = {}, serve = serveFunnelShell) {
  const resolved = makeResolved([{ public_id: db.section.public_id, content_version: 1 }]);
  resolved.funnel.public_id = db.quote.funnels[0].public_id;
  resolved.variant.public_id = db.variant.public_id;
  resolved.quote.public_id = db.quote.public_id;
  resolved.funnel.frame_config_json = frame && JSON.stringify({ version: 1, template: "centered", ...frame });
  resolved.site_branding = { site_name: "Example", logo_url: "/logo.svg", tagline: null, legal_links: [], trust_logos: null };
  resolved.funnel.theme_json = JSON.stringify(theme);
  Object.assign(resolved.sections[0]!.section, { content_json: JSON.stringify({ components }),
    continue_mode: "button", design_overrides_json: JSON.stringify(overrides) });
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "matrix.invalid",
      status: "active", vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serve(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}

async function withPage(run: (p: Page) => Promise<void>) {
  if (!page) throw Error("Chromium is required for computed style checks");
  const probe = await page.context().newPage();
  const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
  scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
  await probe.route("**/*", r => {
    const source = scripts.get(r.request().url().split("/").at(-1)!);
    return source ? r.fulfill({ contentType: "text/javascript", body: source }) : r.abort();
  });
  probe.setDefaultTimeout(2500);
  try { await run(probe); } finally { await probe.close(); }
}

it("keeps the scratch prize opaque before and after revealing a transparent cover", async () => {
  const row = matrixRow("part-scratch", "cover"), node = initial(row);
  node.props.dyn.scratch = { cover: "accent", how_opens: "tap_open", text: "Open" };
  node.props.dyn.exact_style = { [row.entry]: { cover: { opacity: 0 } } };
  node.children = [{ type: "TextBlock", question_id: "prize", props: { text: "Surprise", role: "body" } }];
  const saved = await db.save("part", node, stylePath(row.entry));
  const output = await outputs(row, saved);
  await withPage(async p => {
    for (const html of [output.play, await shell([saved])]) {
      await p.goto("about:blank");
      await p.setContent('<base href="https://matrix.invalid/">' + html);
      const cover = p.locator("canvas[data-lg-scratch-cover]");
      const opacity = () => cover.evaluate((el: any) => {
        const view = el.ownerDocument.defaultView;
        return [view.getComputedStyle(el).opacity, view.getComputedStyle(el.parentNode).opacity];
      });
      expect(await opacity()).toEqual(["0", "1"]);
      await cover.dispatchEvent("click");
      expect(await cover.getAttribute("data-lg-scratch-revealed")).toBe("");
      expect(await opacity()).toEqual(["0", "1"]);
      expect(await p.getByText("Surprise").isVisible()).toBe(true);
    }
  });
});

it("paints a funnel's own exact frame on a classic visitor without switching engines", async () => {
  const components = [sample("TextBlock", "part-text")];
  const plain = await shell(components);
  expect(await shell(components, {}, { dyn: { exact_frame: {} } })).toBe(plain);
  const padding = { dyn: { exact_frame: { "theme-frame": { card: { padding: 37 } } } } };
  const only = await shell(components, {}, padding);
  expect(only).not.toEqual(plain);
  expect(only).toContain("padding:37px!important;");
  const theme = { dyn: { exact_frame: { "theme-frame": { card: { padding: 37, gap: 23 } } } } };
  const html = await shell(components, {}, theme);
  expect(html).toContain("/lg/runtime/23.js");
  expect(html).not.toContain(LG_DYN_ENGINE_FILE);
  await withPage(async p => {
    await p.setContent(html);
    expect(await p.locator(".lg-question-card").evaluate((el: any) => {
      const s = el.ownerDocument.defaultView.getComputedStyle(el);
      return [s.padding, s.display, s.gap];
    })).toEqual(["37px", "flex", "23px"]);
  });
});

it("measures the stored Page card gap between paragraphs in the unit canvas, Play and visitor", async () => {
  const row = matrixRow("screen-settings", "card"), record = initial(row);
  record.content_json.components = ["First", "Second"].map(text => ({
    type: "TextBlock", question_id: text.toLowerCase(), props: { text, role: "body" },
  }));
  record.design_overrides = { exactStyle: { "screen-settings": { card: { gap: 37 } } } };
  const saved = await db.save(row.owner, record, stylePath(row.entry));
  const output = await outputs(row, saved);
  await withPage(async p => {
    for (const name of ["canvas", "play", "visitor"] as const) {
      await p.goto("about:blank");
      await p.setContent(output[name]);
      const distance = await p.locator(".lg-question-card > p").evaluateAll(([a, b]) =>
        b!.getBoundingClientRect().top - a!.getBoundingClientRect().bottom);
      expect(distance, name).toBeCloseTo(37);
    }
  });
});

it("fits and positions the actual logo over the marker disc, for screen and theme", async () => {
  const marker = { fit: "cover", place: { x: 27, y: 81 }, background: ink };
  await withPage(async p => {
    for (const icon of ["custom", "site_logo"]) {
      const theme = icon === "custom" ? { dyn: { exact_frame: { "theme-progress": { marker } } } } : {};
      const overrides = icon === "site_logo" ? { exactStyle: { "screen-settings": { marker } } } : {};
      const progress = { style: "icon_on_track", icon, icon_media_id: "hero.webp" };
      const html = await shell([sample("TextBlock", "part-text")], { progress }, theme, overrides);
      await p.setContent(html);
      const actual = await p.locator(".lg-progress-fill").first().evaluate((el: any) => {
        const view = el.ownerDocument.defaultView;
        const picture = view.getComputedStyle(el, "::before"), disc = view.getComputedStyle(el, "::after");
        return [picture.backgroundImage, picture.backgroundSize, picture.backgroundPosition, disc.backgroundColor];
      });
      expect(actual).toEqual([expect.stringContaining("url("), "cover", "27% 81%", "rgba(58, 123, 92, 0.6)"]);
    }
  });
});

it("counts the literal image answer check as text and draws its saved type", async () => {
  const row = matrixRow("part-picture-answers", "marker");
  const node = sample("ImageCardAnswerGrid", row.entry);
  node.props.selected_marker = "mark";
  node.props.dyn = { exact_style: { [row.entry]: { marker: { size: 31, weight: 550, lineHeight: 35, colour: ink } } } };
  expect(coveredKeys(row)).toEqual(expect.arrayContaining(["size", "weight", "lineHeight", "colour", "spacing", "capitals"]));
  const saved = await db.save(row.owner, node, stylePath(row.entry));
  const output = await outputs(row, saved);
  await withPage(async p => {
    for (const [name, html] of Object.entries(output)) {
      await p.goto("about:blank");
      await p.setContent(html);
      const style = await p.locator(".lg-card-check").first().evaluate((el: any) => {
        el.parentNode.setAttribute("aria-checked", "true");
        const s = el.ownerDocument.defaultView.getComputedStyle(el);
        return [el.textContent, s.fontSize, s.fontWeight, s.lineHeight, s.color];
      });
      expect(style, name).toEqual(["✓", "31px", "550", "35px", "rgba(58, 123, 92, 0.6)"]);
    }
  });
});

it("only includes the frame helper in Play documents that need it", async () => {
  const helper = LG_DYN_PACKS["l3-exact-frame"]!.js;
  const preview = async (node: Data, design_overrides = {}) => (await db.request("POST", "/sections/preview", {
    content_json: { components: [node] }, design_overrides, studio_play: true, runtime: true,
  })).preview.events_html as string;
  const plain = sample("TextBlock", "part-text");
  expect(playModule.script).not.toContain(jsonForScriptTag(helper).slice(1, -1));
  expect(await preview(plain)).not.toContain(helper);
  const card = initial(matrixRow("part-scratch", "cover"));
  card.props.dyn.exact_style = { "part-scratch": { cover: { opacity: 65 } } };
  expect((await preview(card)).split(helper)).toHaveLength(2);
  const pinned = sample("ContinueButton", "part-button");
  pinned.props.dyn = { stick: { to: "bottom" } };
  expect((await preview(pinned, { exactStyle: { "screen-settings": { pinned: { padding: 15 } } } })).split(helper)).toHaveLength(2);
});

it("uses three words or fewer on Button Position without changing the stored options", () => {
  const row = catalogue.find(c => c.id === "part-button/style/position")!;
  expect(row.options!.map(o => o.caption ?? o.label)).toEqual(["In flow", "Bottom", "Top", "Bottom after first"]);
});

it("rejects a valid rule when only one surface loses its matching node", async () => {
  const row = matrixRow("part-text", "root");
  const saved = await db.save(row.owner, await edit(row, initial(row), { opacity: 57 }), stylePath(row.entry));
  const output = await outputs(row, saved);
  const selector = output.visitor.split("@layer lg-part{")[1]!.split("{")[0]!;
  expect(await match(row, saved, output, selector, ["opacity"])).toEqual(["opacity"]);
  const missing = { ...output, canvas: output.canvas.replace(' data-lg-exact="', ' data-detached="') };
  await expect(match(row, saved, missing, selector)).rejects.toThrow("canvas");
});

it("rejects a disconnected Custom chip even when the Element picker still works", async () => {
  const row = matrixRow("part-button", "root");
  const record = initial(row);
  const w = headless(row.entry);
  const populate = w.__LG_INSPECTOR__.populate;
  w.__LG_INSPECTOR__.populate = (...args: unknown[]) => {
    populate(...args);
    const chip = w.document.querySelector('[data-insp-control="part-button/style/size"] [data-exact-custom]');
    if (chip) chip.click = () => {};
  };
  try {
    await expect(edit(row, record, { width: "73.25%" }, null)).rejects.toThrow("Closed Custom");
  } finally { panelVM = undefined; }
  if (!page) return;
  await page.evaluate(() => {
    const w = globalThis as Data;
    w.blockChip = (e: any) => {
      if (e.target.closest('[data-insp-control="part-button/style/size"] [data-exact-custom]')) e.stopImmediatePropagation();
    };
    w.document.addEventListener("click", w.blockChip, true);
  });
  try {
    await expect(edit(row, record, { width: "73.25%" })).rejects.toThrow("Closed Custom");
  } finally {
    await page.evaluate(() => {
      const w = globalThis as Data;
      w.document.removeEventListener("click", w.blockChip, true);
      delete w.blockChip;
    });
  }
});

it("withholds credit for a saved value overridden on just one target", async () => {
  if (!page) throw Error("Chromium is required for cascade checks");
  const row = matrixRow("part-text", "root");
  const saved = await db.save(row.owner, await edit(row, initial(row), { opacity: 57 }), stylePath(row.entry));
  const output = await outputs(row, saved);
  const selector = output.visitor.split("@layer lg-part{")[1]!.split("{")[0]!;
  expect(await match(row, saved, output, selector, ["opacity"])).toEqual(["opacity"]);
  for (const name of surfaces) {
    const override = "<style>@layer lg-part{html body " + selector + "{opacity:0.11!important}}</style>";
    const changed = { ...output, [name]: output[name] + override };
    await expect(match(row, saved, changed, selector, ["opacity"])).rejects.toThrow(name + " opacity");
  }
});

// A committed edit always comes back through the admin save and read routes.
// Reopening a row is read-only, even when it has an older competing value.
async function commit(row: Row, source: Data, values: Data, merged?: Edit["merged"], action?: Edit["action"]) {
  // GET omits the default mode. The Studio form sends it on every PATCH.
  if (row.owner === "section") source.display_mode ??= "screen";
  const record = await edit(row, source, values, page, action, merged);
  const saved = await db.save(row.owner, record, stylePath(row.entry));
  const { entry, owner } = row;
  if (!page) throw Error("Chromium is required for I3");
  await page.evaluate(({ entry, owner, saved }) => {
    const api = (globalThis as Data).__LG_INSPECTOR__;
    api.populate(entry, saved, { owner });
    const before = JSON.stringify(saved), opened = api.collect(saved);
    if (opened.changed || JSON.stringify(opened.record) !== before) throw Error("Reopened with changes " + entry);
  }, { entry, owner, saved });
  return saved;
}

it("I3 picture height keeps the last edit at both widths, including the reverse order", async () => {
  const row = matrixRow("part-picture", "root");
  for (const reverse of [false, true]) {
    const base = { height: "201.25px" }, desktop = { heightDesktop: "345px" };
    const first = await commit(row, initial(row), reverse ? desktop : base);
    const both = await commit(row, first, reverse ? base : desktop);
    const look = both.props.dyn.exact_style[row.entry].root;
    expect(look).toMatchObject({ ...base, ...desktop });
    expect(both.props.dyn.picture?.desktop_height_px).toBeUndefined();
    const output = await outputs(row, both);
    await withPage(async p => {
      for (const [name, html] of Object.entries(output)) {
        await p.goto("about:blank");
        await p.setContent(html);
        for (const width of [390, 1280]) {
          await p.setViewportSize({ width, height: 800 });
          const heights = await p.locator(".lg-image-block,.lg-image-block img").evaluateAll((nodes: any[]) =>
            nodes.map(el => el.ownerDocument.defaultView.getComputedStyle(el).height));
          expect(heights, name + width).toEqual(Array(2).fill(width === 390 ? base.height : desktop.heightDesktop));
        }
      }
    });
  }
}, 20000);

it("I3 pop-up width has one desktop source after toggling devices and reloading", async () => {
  const row = matrixRow("theme-popups", "panel");
  const theme = await commit(row, initial(row), { widthDesktop: "420px" });
  const base = await commit(row, theme, { width: "80%" });
  const both = await commit(row, base, { widthDesktop: "500px" });
  expect(both.dyn.exact_frame[row.entry].panel).toEqual({ width: "80%", widthDesktop: "500px" });
  expect(both.dyn.popups?.width_desktop).toBeUndefined();
  const output = await outputs(row, both);
  const selector = ".lg-dyn-popup-host>[data-lg-section]";
  for (const name of surfaces) {
    const drawn = name === "canvas" ? { html: output.canvas } : await hydrate(row, both, output[name], name, selector);
    await measures.setContent(drawn.html);
    for (const width of [390, 1280]) {
      await measures.setViewportSize({ width, height: 800 });
      const actual = await measures.locator(selector).first().evaluate((el: any) => String(el.computedStyleMap().get("width")));
      expect(actual, name + width).toBe(width === 390 ? "80%" : "500px");
    }
  }
}, 20000);

it("I3 Body and Kicker exchange ownership with Size, preserving independent runs", async () => {
  const root = matrixRow("part-text","root");
  for (const role of ["body", "eyebrow"]) {
    const alternate = matrixRow("part-text",role);
    const { merged } = (await elementPairs()).find(p => p.peer === alternate)!;
    const start = await commit(matrixRow("part-text","emphasis"), initial(alternate), { size: 36 });
    const first = await commit(alternate, start, { size: 35 }, merged);
    const second = await commit(root, first, { size: 23.5 });
    const third = await commit(alternate, second, { size: 28 }, merged);
    for (const [record, expected] of [[first, 35], [second, 23.5], [third, 28]] as const) {
      const dyn = record.props.dyn, looks = dyn.exact_style["part-text"];
      expect([dyn.text_look?.size_px, looks.root?.size, looks[role]?.size].filter(n => n !== undefined)).toEqual([expected]);
      expect(looks.emphasis.size).toBe(36);
      const output = await outputs(root, record);
      for (const [name, html] of Object.entries(output)) {
        await measures.setContent(html);
        for (const width of [390,1280]) {
          await measures.setViewportSize({ width, height: 800 });
          const target = measures.locator(role === "body" ? "p.lg-text-body" : ".lg-category").first();
          expect(await target.evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).fontSize), name).toBe(expected + "px");
        }
      }
    }
  }
}, 20000);

it("I3 never supplies a missing editable Valid tick from the interactive document", async () => {
  const row = matrixRow("part-email", "valid");
  const saved = await commit(row, initial(row), { opacity: 57 });
  const output = await outputs(row, saved);
  const selector = output.visitor.split("@layer lg-part{")[1]!.split("{")[0]!;
  expect(await match(row, saved, output, selector, ["opacity"])).toEqual(["opacity"]);
  const missing = { ...output, canvas: output.canvas.replaceAll(" data-l2-valid-tick", " data-detached") };
  await expect(match(row, saved, missing, selector, ["opacity"])).rejects.toThrow("canvas");
});

it("I3 cover lettering belongs to the bitmap and opacity leaves the hand and prize alone", async () => {
  const row = matrixRow("part-scratch","cover");
  const node = initial(row);
  node.props.dyn.scratch = { cover: "accent", how_opens: "tap_open", text: "Open", hint: true };
  node.children = [{ type: "TextBlock", question_id: "prize", props: { text: "You won", role: "body" } }];
  const saved = await commit(row, node, { capitals: "uppercase", opacity: 0 });
  const output = await outputs(row, saved);
  await withPage(async p => {
    for (const [name, html] of Object.entries(output)) {
      await p.goto("about:blank");
      await p.setContent('<base href="https://matrix.invalid/">' + html);
      if (name === "canvas") await p.evaluate(({ paint, saved, bar, css }) => {
        const w = globalThis as Data;
        w.eval("(" + paint + ")")(w.document, [saved], {}, w.eval("(" + bar + ")"), css);
      }, { paint: paintLayoutCanvas.toString(), saved, bar: rankBarWidth.toString(), css: rankBarCss });
      for (const width of [390, 1280]) {
        await p.setViewportSize({ width, height: 800 });
        const result = await p.locator("[data-lg-scratch-hint],[data-studio-layout-hint]").first().evaluate((hint: any) => {
          const doc = hint.ownerDocument, style = (el: any) => doc.defaultView.getComputedStyle(el);
          const cover = doc.querySelector("[data-lg-scratch-cover],[data-lg-scratch-preview],[data-studio-layout-cover]");
          const prize = doc.querySelector('[data-question-id="prize"]');
          let alpha = 1;
          for (let el = hint; el; el = el.parentElement) alpha *= Number(style(el).opacity);
          return [style(cover).opacity, style(cover).textTransform, style(prize).textTransform, alpha];
        });
        expect(result, name + width).toEqual(["0", "uppercase", "none", 1]);
      }
    }
  });
}, 20000);

it("I3 marker motion and opacity apply to the logo and the disc without upscaling artwork", async () => {
  for (const entry of ["theme-progress", "screen-settings"]) {
    const row = matrixRow(entry,"marker");
    const saved = await commit(row, initial(row), { opacity: 0, motion: "rise", fit: "scale-down" });
    const output = await outputs(row, saved);
    for (const [name, html] of Object.entries(output)) {
      await measures.setContent(html);
      for (const width of [390,1280]) {
        await measures.setViewportSize({ width, height: 800 });
        const images = await measures.locator(".lg-progress-fill").first().evaluate((el: any) => {
          const view = el.ownerDocument.defaultView;
          return ["::after","::before"].map(pseudo => {
            const style = view.getComputedStyle(el, pseudo);
            return [style.opacity, style.animationName, style.backgroundSize];
          });
        });
        expect(images.map(i => i.slice(0,2)), name + width).toEqual([["0","lg-exact-rise"],["0","lg-exact-rise"]]);
        expect(images[1]![2]).toBe("auto");
        const art = await measures.locator(".lg-progress-fill > img").first().evaluate((el: any) => {
          const style = el.ownerDocument.defaultView.getComputedStyle(el);
          return [style.objectFit, style.opacity, style.animationName];
        }, undefined, { timeout: 1500 });
        expect(art, name).toEqual(["scale-down", "0", "lg-exact-rise"]);
      }
    }
  }
}, 20000);

// Effects can be the only rule and can paint a different node. Locate
// the target on every independent document before testing its properties.
function targetSelector(row: Row, output: Output) {
  const scopes = surfaces.map(name => {
    if (row.owner === "theme") return ":is(#lg-funnel-root,.lg-preview)";
    const attr = row.owner === "part" ? / data-lg-exact="[^"]+"/ : / data-lg-exact-screen="[^"]+"/;
    const scope = output[name].match(attr)?.[0];
    if (!scope) throw Error("Missing " + name + " scope");
    return "[" + scope.trim() + "]";
  });
  if (new Set(scopes).size !== 1) throw Error("Disagreeing target scopes");
  const selector = row.target!.selector;
  return selector.includes("&") ? selector.replaceAll("&", scopes[0]!) : scopes[0] + " " + selector;
}

// The published DOM predates exact-style markers. A plain button's
// answer and a toast's message are text nodes, which inherit their
// computed type from the button or toast. Named spans still win when
// present. The current DOM must always match its own actual target.
function publishedSelector(row: Row, record: Data) {
  if (row.entry === "part-slider" && row.role === "fill") return ".lg-range-radial-outer";
  if (row.entry === "part-number" && row.role === "suffix") {
    return ".l2-number .l2-unit-label,.l2-number .l2-digits:not(:has(.l2-unit-label))";
  }
  if (row.entry === "part-answer-toast") {
    const toast = ":is([data-l2-toast],[data-r6-toast-preview])";
    return row.role === "toast" || row.role === "toastText" ? toast : row.target!.selector.replaceAll("&","");
  }
  const scope = row.owner === "part" ? `:is([data-component-type="${record.type}"],[data-lg-dyn="${record.type}"])` :
    row.owner === "section" ? ".lg-question-card" : ":is(#lg-funnel-root,.lg-preview)";
  const selector = row.target!.selector;
  const full = selector.includes("&") ? selector.replaceAll("&", scope) : scope + " " + selector;
  if (row.role !== "answerLabel") return full;
  const button = full.slice(0, full.lastIndexOf(" > "));
  return full + "," + button + ":not(:has(> " + full.slice(button.length + 3) + "))";
}

// Check the original member and preset bindings independently of the
// exact widget's collection logic. Never infer uniqueness from CSS alone.
function checkSources(row: Row, saved: Data, key: string) {
  const id = controlId(row,key) ?? controlId(row,key.replace(/Desktop$/, "")) ??
    (key.startsWith("padding") ? controlId(row,"padding") : undefined);
  if (!id) return;
  const members = styleMembers[id] ?? {};
  const paths = new Set<string>();
  const preset = (!key.endsWith("Desktop") || id.endsWith("/width-on-desktop")) && id;
  for (const name of [members[key], key === "border" && members.alpha, key === "width" && members.widthPreset, preset]) {
    if (!name) continue;
    const binding = bindings[name];
    if (!binding || "owner" in binding && binding.owner && binding.owner !== row.owner) continue;
    if (binding.kind === "scalar") {
      const storage = binding.typePaths?.[saved.type] ?? binding.path;
      // cover is required even with an exact overlay, and the dimensions
      // row's height preset does not express a width.
      if (storage === "props.dyn.scratch.cover" || key === "width" && storage.endsWith(".height")) continue;
      paths.add(storage);
    } else if (binding.kind === "widget") {
      if (binding.widget === "r6-m05" && key === "width") paths.add("design_overrides.size.width");
      if (binding.widget === "r6-m04" && key === "height") paths.add("design_overrides.size.height");
      if (binding.widget === "r6-p04" && key === "colour") binding.owns.forEach(p => paths.add(p));
      if (binding.widget === "r6-p10-3" && key === "background") paths.add("props.colour");
    }
  }
  for (const path of paths) {
    if (get(saved,path) !== undefined) throw Error(id + " competes with " + path + " for " + key);
  }
}

// Exercise transitions, not just a fresh edit on an empty node. Several
// properties can share one visible preset (e.g. width, height, min height).
// Each save is a real inspector collection followed by a PATCH and a GET.
for (const family of FAMILIES) it("I3 " + family.name + " replaces every merged look and resets each picker", async () => {
  const errors: string[] = [];
  const exercised = new Set<string>();
  let checks = 0;
  for (const variant of family.rows) {
    if (variant.absent) continue;
    const row = await ownerRow(variant);
    const keys = coveredKeys(row).filter(k => {
      const cell = row.cells[k]!;
      return "after" in cell && cell.after !== "HOLE" && !cell.after.native;
    });
    const linked = keys.filter(k => controlId(row, k) && !k.endsWith("Desktop"));
    const presets = linked.filter((k, i) => linked.findIndex(other => controlId(row, other) === controlId(row, k)) === i);
    const values = (keys: string[]) => Object.fromEntries(keys.map(k => [k, probe(row, k)[0]]));
    const path = stylePath(row.entry), rolePath = [path, row.entry, row.role].join(".");
    const { shorthand, rest: base } = collisionGroups(row, keys.filter(k => !k.endsWith("Desktop")));
    const desktop = keys.filter(k => k.endsWith("Desktop"));
    let current = initial(variant), stage = "";
    async function step(label: string, columns: string[], action?: Edit["action"]) {
      if (!columns.length) return;
      stage = label;
      const draft = await edit(row, current, values(columns), page, action);
      if (row.owner === "section") draft.display_mode ??= "screen";
      current = await db.save(row.owner, draft, path);
    }
    async function check(cols: string[], preset?: PresetReading) {
      const group = get(current,rolePath) ?? {};
      for (const key of cols) {
        expect(group[key], rolePath + "." + key).toEqual(probe(row,key)[0]);
        checkSources(row,current,key);
      }
      const output = await outputs(row, current);
      const selector = targetSelector(row, output);
      const actual = await match(row, current, output, selector, cols, preset);
      expect(actual).toEqual(cols);
      checks += actual.length;
    }
    try {
      // Render the preset-only save with the pinned production code. An
      // unrelated exact setting then keeps the same element addressable
      // in the current inspector while we replace and restore its presets.
      const anchor = presets.length ? ["opacity", "delay", "easing", "distance"].find(k => base.includes(k) && !controlId(row, k)) : undefined;
      const before: PresetReading = { keys: linked, values: {} };
      if (presets.length && !anchor) throw Error("Missing independent setting");
      await step("presets", presets, "preset");
      if (anchor) {
        const published = await outputs(row, current, publishedStyles());
        const selector = publishedSelector(row,current);
        if ((row.entry === "part-tick-box" && /^(root|copy|tick|link)$/.test(row.role)) ||
            (["theme-popups", "part-popup", "part-exit-offer"].includes(row.entry) && row.role === "panel")) {
          // Production creates these controls at runtime. Its
          // visitor paint is the independent expected value for the new
          // canvas. Always measure the actual current canvas in check().
          const visitor = await hydrate(row, current, published.visitor, "visitor", selector);
          const play = await hydrate(row, current, published.play, "play", selector);
          const readings = await verifyComputed(row, current, { visitor: visitor.html, play: play.html }, selector, [], before);
          for (const key of linked) {
            const values = readings["preset." + key]!;
            const live = values.filter(v => v.startsWith("visitor "));
            const interactive = values.filter(v => v.startsWith("play "));
            expect(live.length).toBeGreaterThanOrEqual(2);
            expect(interactive).toHaveLength(live.length);
            before.values[key] = [...live, ...live.map(v => v.replace(/^visitor /, "canvas ")), ...interactive];
          }
        } else await match(row, current, published, selector, [], before);
        await step("anchor", [anchor]);
        await check([anchor]);
      }
      if (shorthand.length) {
        await step("shorthand", shorthand);
        await check(shorthand);
      }
      await step("Custom", base);
      for (const key of shorthand) expect(get(current,rolePath + "." + key)).toBeUndefined();
      await check(base);
      await step("Desktop on", desktop);
      if (desktop.length) await check([...base, ...desktop]);
      await step("Desktop off / reset", desktop, "reset");
      for (const key of desktop) expect(get(current,rolePath + "." + key)).toBeUndefined();
      if (desktop.length) await check(base);
      await step("back to presets", presets, "preset");
      for (const key of linked) {
        const id = controlId(row,key)!;
        const value = get(current,rolePath + "." + key);
        if (value !== undefined) throw Error("stale " + id + " " + key + "=" + JSON.stringify(value));
        exercised.add(id);
      }
      // A restored padding preset also replaces its individual sides.
      if (linked.includes("padding")) for (const key of base.filter(k => k.startsWith("padding"))) {
        expect(get(current,rolePath + "." + key)).toBeUndefined();
      }
      const rest = base.filter(k => k !== anchor && !controlId(row,k) && !(linked.includes("padding") && k.startsWith("padding")));
      await step("reset More style", rest, "reset");
      for (const key of rest) expect(get(current,rolePath + "." + key)).toBeUndefined();
      if (anchor) {
        const after: PresetReading = { keys: linked, values: {} };
        await check([anchor], after);
        for (const key of linked) {
          const mismatch = after.values[key]!.findIndex((value, i) => value !== before.values[key]![i]);
          if (mismatch >= 0) throw Error(key + " restored " + after.values[key]![mismatch] + " expected " + before.values[key]![mismatch]);
        }
        await step("reset last property", [anchor], "reset");
        expect(get(current,rolePath + "." + anchor)).toBeUndefined();
      }
    } catch (error) {
      errors.push([row.entry,row.role,stage,String(error).split("\n")[0]].join(" "));
      console.error(errors.at(-1));
    }
  }
  console.log("I3", family.name, { merged: exercised.size, checks });
  if (errors.length) throw Error(errors.join("\n"));
}, 1200000); // Includes the production build and a separate save and reload for each transition.

// Discover both native number rows and the old numeric inputs now nested
// in a Custom row from the actual catalogue. A fine-grained or percentage
// edit must replace that field, and a subsequent integral edit must win too.
it("I3 drives every numeric binding and its exact alternative in both orders", async () => {
  const failures: string[] = [];
  let checks = 0;
  for (const row of STYLE_MATRIX) {
    const numbers: Record<string, { path: string; value: string | number; goal: string }> = {};
    for (const column of coveredKeys(row)) {
      const id = controlId(row, column);
      if (!id) continue;
      const field = catalogue.find(c => c.id === id)!;
      const member = field.items?.find(c => c.inline === column);
      const binding = bindings[member?.id ?? id];
      if (binding?.kind !== "scalar" || !binding.number || binding.owner !== row.owner) continue;
      if (!member && column.endsWith("Desktop")) continue;
      const key = id.endsWith("/width-on-desktop") ? "widthDesktop" : column;
      const length = STYLE_FIELDS.find(f => f.key === key)!.input === "length";
      const px = key === "lineHeight" ? 125 : key === "borderWidth" ? 4 : key === "widthDesktop" ? 420 :
        key.startsWith("height") ? 89 : key === "width" ? 157 : key === "minHeight" ? 57 : key === "size" ? 35 : 19;
      const amount = String(px) + (key === "lineHeight" ? "%" : "px");
      numbers[key] = { path: binding.path, value: length || key === "lineHeight" ? amount : px,
        goal: expected(row, key).split(":")[0] + ":" + amount };
    }
    const keys = Object.keys(numbers);
    if (!keys.length) continue;
    const native = Object.fromEntries(keys.map(k => [k, numbers[k]!.value]));
    const fine = Object.fromEntries(keys.map(k => [k, probe(row,k)[0]]));
    const goals = Object.fromEntries(keys.map(k => [k, numbers[k]!.goal]));
    for (const first of [native, fine]) {
      let saved = initial(row);
      let stage = "";
      try {
        for (const values of [first, first === fine ? native : fine]) {
          stage = values === fine ? "fine" : "numeric";
          const prior = values === first ? { opacity: 57 } : {};
          const pair = (await elementPairs()).find(p => p.main === row || p.peer === row);
          saved = await commit(row, saved, { ...prior, ...values }, pair?.merged);
          for (const key of keys) {
            const legacy = get(saved, numbers[key]!.path);
            const exact = get(saved, [stylePath(row.entry), row.entry, pair?.main.role ?? row.role, key].join("."));
            expect([legacy, exact].filter(v => v !== undefined), numbers[key]!.path).toHaveLength(1);
            if (exact !== undefined) {
              expect(exact).toEqual(values[key]);
              checkSources(row, saved, key);
            } else expect(legacy).toBe(parseFloat(String(values[key])));
          }
          const output = await outputs(row, saved);
          const actual = await match(row, saved, output, targetSelector(row, output), keys, undefined, values === native ? goals : {});
          expect(actual).toEqual(keys);
          checks += keys.length;
        }
      } catch (error) {
        failures.push([row.entry, row.role, first === native ? "numeric first" : "fine first", stage, String(error).split("\n")[0]].join(" "));
      }
    }
  }
  console.log("I3 numeric edits", checks);
  expect(failures).toEqual([]);
  expect(checks).toBeGreaterThanOrEqual(69 * 4);
}, 300000);

// Find aliases from the catalogue's rendered targets. State-specific rules
// (e.g. the selected plan) must stay distinct from the general rule. Check
// identity with and without the current selection. This deliberately knows
// nothing about the editor's alias table.
type Pair = { main: Row; peer: Row; keys: string[]; selector: string; merged: NonNullable<Edit["merged"]> };
let discovered: Pair[] | undefined;
async function elementPairs() {
  if (discovered) return discovered;
  if (!page) throw Error("Chromium is required for I3");
  const examples = STYLE_MATRIX.filter(r => r.owner === "part" && !r.absent).map(row => {
    const part = representative(row);
    const html = renderSectionComponents([part as any], getFunnelDesign(), { headline_text: "Title", subheadline_text: "Subtitle", continue_mode: "button" });
    const targets = STYLE_MATRIX.filter(r => r.entry === row.entry && !r.absent).map(r => ({ role: r.role, selector: r.target!.selector }));
    return { entry: row.entry, html, targets };
  });
  const matches = await page.evaluate(examples => {
    const w = globalThis as Data;
    const pairs = new Map<string, { entry: string; main: string; peer: string; selector: string }>();
    for (const { entry, html, targets } of examples) {
      const doc = new w.DOMParser().parseFromString(html, "text/html");
      const mark = doc.querySelector("[data-component-type],[data-lg-dyn]");
      if (!mark) continue;
      mark.setAttribute("data-probe", "");
      const sets = () => targets.map(({ role, selector }) => {
        const query = selector.includes("&") ? selector.replaceAll("&", "[data-probe]") : "[data-probe] " + selector;
        return { role, nodes: [...doc.querySelectorAll(query)] };
      });
      const drawn = sets();
      for (const el of doc.querySelectorAll("[aria-checked],[aria-selected],[data-picked]")) {
        for (const key of ["aria-checked", "aria-selected", "data-picked"]) el.removeAttribute(key);
      }
      const ordinary = sets();
      for (const [i, a] of drawn.entries()) for (const [j, b] of drawn.entries()) {
        if (i >= j || !a.nodes.length || ![drawn, ordinary].every(items => {
          const x = items[i]!.nodes, y = items[j]!.nodes;
          return x.length === y.length && x.every((el, at) => el === y[at]);
        })) continue;
        const scope = '[data-component-type="' + mark.getAttribute("data-component-type") + '"]';
        const node = a.nodes[0];
        const selector = mark === node ? scope : scope + " " + node.localName + "." + node.classList[0];
        pairs.set([entry, a.role, b.role].join("/"), { entry, main: a.role, peer: b.role, selector });
      }
    }
    return [...pairs.values()];
  }, examples);
  expect(matches.map(p => [p.entry, p.main, p.peer].join("/"))).toEqual(expect.arrayContaining([
    "part-text/root/body", "part-text/root/eyebrow", "part-number/field/number", "part-amount/field/number",
    "part-older/root/back", "part-older/root/autoAdvance",
  ]));
  discovered = matches.map(({ entry, main, peer, selector }) => {
    const a = matrixRow(entry, main), b = matrixRow(entry, peer);
    const keys = coveredKeys(a).filter(key => coveredKeys(b).includes(key));
    const controls = Object.fromEntries(keys.map(k => [k, controlId(a,k) ?? controlId(b,k) ?? ""]));
    return { main: a, peer: b, keys, selector, merged: { role: main, peer, controls } };
  });
  return discovered;
}

// Keep all original fixture variants and applicable columns. When two
// catalogue targets land on one DOM element the shared row must expose
// the union of their existing controls and save on the primary target.
async function ownerRow(variant: Row): Promise<Row> {
  const pair = (await elementPairs()).find(p => p.peer === variant || p.main === variant);
  if (!pair) return variant;
  const cells = { ...pair.main.cells };
  for (const key of coveredKeys(variant)) {
    const cell = cells[key]!;
    if (!("after" in cell) || cell.after === "HOLE") throw Error("Missing merged property " + key);
    const id = pair.merged.controls[key];
    if (id) cells[key] = { ...cell, after: { ...cell.after, id } };
  }
  return { ...pair.main, cells };
}

async function verifyPair(pair: Pair, saved: Data, values: Data, goals: Record<string, string>) {
  const { main, peer, selector } = pair;
  const output = await outputs(peer, saved);
  const keys = Object.keys(values);
  const credit = await verifyComputed(main, saved, output, selector, keys, undefined, goals);
  const roles = get(saved, stylePath(main.entry) + "." + main.entry);
  for (const key of keys) {
    expect(credit[key], key).toEqual(surfaces);
    expect(roles?.[main.role]?.[key], key).toEqual(values[key]);
    expect(roles?.[peer.role]?.[key], key).toBeUndefined();
    checkSources(main, saved, key);
    checkSources(peer, saved, key);
  }
}

function otherProbe(row: Row, key: string): [unknown, string] {
  const field = STYLE_FIELDS.find(f => f.key === key)!;
  // Keep exact-only choices exact. The chip row has just one added
  // alignment (justify). The preset transition is tested separately.
  if (key === "align" && controlId(row,key)) return probe(row,key);
  if (key === "position") return ["bottom", "position:fixed"];
  if (key === "offset") return [28, "bottom:28px"];
  if (key === "size" || key === "borderWidth") return [12.375, expected(row,key).split(":")[0] + ":12.375px"];
  if (key === "shadow") return [{ ...(probes.shadow![0] as Data), blur: 15 }, "box-shadow:inset -3px 6px 15px 2px " + rgba];
  const choices = [...alternatives(field,row)];
  const alternate = choices.find(({ value }) => value !== probe(row,key)[0] && value !== "none" &&
    !(key.endsWith("Desktop") && String(value).endsWith("px")))!;
  return [alternate.value, alternate.declaration.replace(/!important$/, "")];
}

it("I3 exposes one property control per rendered element including named roles", async () => {
  for (const { main, peer, keys } of await elementPairs()) {
    const record = initial(peer);
    const exposed = await page!.evaluate(({ entry, record, names }) => {
      const w = globalThis as Data;
      w.__LG_INSPECTOR__.populate(entry, record, { owner: "part" });
      const host = w.document.querySelector('[data-insp-entry="' + entry + '"]');
      const select = host.querySelector('select[aria-label="Element"]');
      return [...select.options].filter(o => names.includes(o.value)).map(o => o.value);
    }, { entry: main.entry, record, names: [main.role, peer.role] });
    expect(keys, peer.entry).toEqual(expect.arrayContaining(["width", "widthDesktop", "padding", "paddingTop", "border", "corners", "size"]));
    expect.soft(exposed, main.entry + "." + peer.role).toEqual([main.role]);
  }
});

it("I3 switches every shared property between two controls for the same element", async () => {
  let checks = 0;
  for (const pair of await elementPairs()) {
    const { main, peer, keys, merged } = pair;
    const { shorthand, rest } = collisionGroups(main, keys);
    const groups = [shorthand, rest];
    for (const group of groups) {
      if (!group.length) continue;
      for (const order of [[peer, main], [main, peer]]) {
        let saved = initial(peer);
        for (const [index, row] of order.entries()) {
          const specs = group.map(k => {
            const source = controlId(main,k) ? main : peer;
            const [value, goal]: [unknown,string] = index ? otherProbe(source,k) : [probe(source,k)[0], expected(source,k)];
            return { k, value, goal };
          });
          const values = Object.fromEntries(specs.map(x => [x.k, x.value]));
          saved = await commit(row, saved, values, merged);
          const goals = Object.fromEntries(specs.map(x => [x.k, x.goal]));
          await verifyPair(pair, saved, values, goals);
          checks += group.length;
        }
      }
    }
  }
  console.log("I3 shared columns", checks);
}, 90000);

it("I3 keeps one size source when moving between a named target and its legacy numeric field", async () => {
  const issues: string[] = [];
  let checks = 0;
  for (const { main, peer, selector, merged } of await elementPairs()) {
    const id = merged.controls.size!;
    const field = catalogue.find(c => c.id === id);
    const number = field?.items?.find(c => c.inline === "size") ?? field;
    const binding = number && bindings[number.id];
    if (binding?.kind !== "scalar" || !binding.number) continue;
    const source = binding.path;
    for (const order of [[peer, main], [main, peer]]) {
      let saved = initial(peer);
      const sources = new Set<string>();
      for (const [index, row] of [order[0]!, order[1]!, order[0]!].entries()) {
        const size = index < 2 ? 35 : 28;
        saved = await commit(row, saved, { size }, merged, "repeat");
        const roles = get(saved, stylePath(row.entry) + "." + row.entry);
        const candidates = [source, ...[main, peer].map(r => stylePath(r.entry) + "." + r.entry + "." + r.role + ".size")];
        const stored = candidates.filter(path => get(saved, path) !== undefined);
        if (stored.length !== 1 || get(saved, stored[0]!) !== size || roles?.[peer.role]?.size !== undefined) {
          issues.push([row.entry, row.role, size, ...stored].join(" "));
        }
        stored.forEach(path => sources.add(path));
        const output = await outputs(row, saved);
        await verifyComputed(row, saved, output, selector, ["size"], undefined, { size: "font-size:" + size + "px" });
        checks++;
      }
      if (sources.size !== 1) issues.push(id + " changed storage " + [...sources].join(", "));
    }
  }
  expect(checks).toBeGreaterThanOrEqual(24);
  expect(issues).toEqual([]);
}, 60000);

it("I3 combines every desktop property with its base in either control order", async () => {
  const errors: string[] = [];
  let checks = 0;
  for (const pair of await elementPairs()) {
    const { main, peer, keys, merged } = pair;
    const desktop = keys.filter(k => k.endsWith("Desktop"));
    const base = desktop.map(k => k.slice(0, -7));
    const values = (keys: string[]) => Object.fromEntries(keys.map(k => [k,
      k === "width" ? "240px" : k === "widthDesktop" ? "420px" : probe(main, k)[0]]));
    const goals = { width: "width:240px", widthDesktop: "width:420px" };
    for (const [a, b] of [[main, peer], [peer, main]] as const) for (const wideFirst of [true, false]) {
      const order = wideFirst ? [desktop, base] : [base, desktop];
      const first = await commit(a, initial(peer), values(order[0]!), merged);
      const both = await commit(b, first, values(order[1]!), merged);
      try {
        await verifyPair(pair, both, values([...base, ...desktop]), goals);
        checks += desktop.length;
      } catch (e) { errors.push([main.entry, a.role, b.role, wideFirst, String(e).split("\n")[0]].join(" ")); }
    }
  }
  console.log("I3 desktop pairs", checks);
  expect(errors).toEqual([]);
}, 90000);

it("I3 Desktop alone preserves the base on every width control shared with the canvas", async () => {
  const seen = new Set<string>();
  for (const variant of STYLE_MATRIX) {
    const row = await ownerRow(variant);
    const id = controlId(row, "width");
    const binding = id && bindings[id];
    if (!id || !binding || binding.kind !== "widget" || binding.widget !== "r6-m05" || seen.has(id)) continue;
    seen.add(id);
    const source = initial(variant);
    const before = get(source,"design_overrides.size.width");
    const saved = await commit(row, source, { widthDesktop: "420px" });
    expect.soft(get(saved,"design_overrides.size.width"), id).toEqual(before);
    const group = get(saved,[stylePath(row.entry), row.entry, row.role].join("."));
    expect(group.width, id).toBeUndefined();
    expect(group.widthDesktop, id).toBe("420px");
    const output = await outputs(row, saved);
    const credit = await match(row, saved, output, targetSelector(row, output), ["widthDesktop"], undefined, { widthDesktop: "width:420px" });
    expect(credit).toEqual(["widthDesktop"]);
  }
  expect(seen.size).toBeGreaterThan(1);
}, 90000);

it("I3 expands shorthand and longhand collisions in both directions across named targets", async () => {
  const errors: string[] = [];
  let checks = 0;
  for (const pair of await elementPairs()) {
    const { main, peer, keys, merged } = pair;
    const properties = new Map(keys.map(k => [k, longhands(expected(main, k).split(":")[0]!)]));
    for (const [short, sides] of properties) {
      const edges = keys.filter(k => properties.get(k)!.length === 1 && sides.length > 1 && sides.includes(properties.get(k)![0]!));
      for (const edge of edges) for (const [a, b] of [[main, peer], [peer, main]] as const) {
        let saved = await commit(a, initial(peer), { [short]: 36 }, merged);
        saved = await commit(b, saved, { [edge]: 9 }, merged);
        const values = Object.fromEntries(edges.map(k => [k, k === edge ? 9 : 36]));
        const goals = Object.fromEntries(edges.map(k => [k, properties.get(k)![0] + ":" + values[k] + "px"]));
        try {
          await verifyPair(pair, saved, values, goals);
          for (const r of [a, b]) expect(get(saved, stylePath(r.entry) + "." + r.entry + "." + r.role + "." + short)).toBeUndefined();
        } catch (e) { errors.push([a.entry, a.role, b.role, edge, String(e).split("\n")[0]].join(" ")); }
        saved = await commit(a, saved, { [short]: 18 }, merged);
        try {
          await verifyPair(pair, saved, { [short]: 18 }, { [short]: expected(main, short).split(":")[0] + ":18px" });
          for (const r of [a, b]) for (const k of edges) expect(get(saved, stylePath(r.entry) + "." + r.entry + "." + r.role + "." + k)).toBeUndefined();
        } catch (e) { errors.push([a.entry, a.role, b.role, short, String(e).split("\n")[0]].join(" ")); }
        checks += 2;
      }
    }
  }
  console.log("I3 shorthand pairs", checks);
  expect(checks).toBeGreaterThanOrEqual(96);
  expect(errors).toEqual([]);
}, 90000);

it("I3 uses a short Animation delay caption on every bound part", () => {
  const fields = catalogue.filter(c => c.tab === "Animation" && c.id.endsWith("/extra-wait-before-it-starts"));
  const doc = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null },
    { entries: [...new Set(fields.map(f => f.id.split("/")[0]!))] }));
  expect(fields).toHaveLength(56);
  for (const { id } of fields) {
    const row = doc.querySelector('[data-insp-control="' + id + '"]')!;
    expect(row.querySelector(".form-label")?.textContent.trim(), id).toBe("Start delay");
    expect(row.textContent).not.toContain("Extra wait before it starts");
  }
});

it("I3 gives a new tint control of the active box colour", async () => {
  for (const entry of ["part-text", "part-trust"]) {
    const row = matrixRow(entry, "root");
    const original = await commit(row, initial(row), { background: ink });
    expect(original.props.dyn.text_look.box_strength).toBeUndefined();
    const edited = await page!.evaluate(({ entry, original }) => {
      const w = globalThis as Data;
      w.__LG_INSPECTOR__.populate(entry, original, { owner: "part" });
      const field = w.document.querySelector('[data-insp-control="' + entry + '/style/box-strength"]');
      field.querySelector('[data-insp-option="Light tint"]').click();
      w.__LG_INSPECTOR__.select(null);
      return original;
    }, { entry, original });
    const saved = await db.save("part", edited, stylePath(entry));
    expect(saved.props.dyn.text_look.box_colour).toBe("own_3a7b5c");
    expect(saved.props.dyn.exact_style?.[entry]?.root?.background).toBeUndefined();
    const output = await outputs(row, saved);
    for (const [name, html] of Object.entries(output)) {
      await measures.setContent(html);
      for (const width of [390, 1280]) {
        await measures.setViewportSize({ width, height: 800 });
        const fill = await measures.locator('[data-component-type="TextBlock"]').first().evaluate((el: any) =>
          el.ownerDocument.defaultView.getComputedStyle(el).backgroundColor, undefined, { timeout: 1500 });
        expect(fill, name + width).toMatch(/^color\(srgb /);
      }
    }
  }
}, 20000);
