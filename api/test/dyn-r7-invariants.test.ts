import { existsSync } from "node:fs";
import { Script } from "node:vm";
import { chromium, type Page } from "playwright";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { STYLE_MATRIX } from "../src/admin/leadgen/inspector/style-matrix";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { stylePath } from "../src/public/leadgen/dynamic/exact-style/targets";
import { STYLE_FIELDS } from "../src/public/leadgen/dynamic/exact-style/fields";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { get, type Data } from "./helpers/catalogue-edits";
import { representative } from "./helpers/style-records";
import { editorFields } from "../src/admin/leadgen/inspector/spec/exact-style/groups";
import { openCatalogue } from "./helpers/catalogue-store";
import { miniDocument } from "./helpers/mini-dom";
import { shells, page } from "./helpers/live-shell";
import { probes } from "./helpers/single-style";
import { legacyActions, legacyRecords } from "./helpers/legacy-records";

let render: Awaited<ReturnType<typeof shells>>;
let serial = 0;
beforeAll(async () => {
  render = await shells();
  vi.spyOn(crypto, "randomUUID").mockImplementation(() =>
    `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`);
}, 90000);
afterAll(() => { vi.restoreAllMocks(); });

const base = { type: "TextBlock", question_id: "body", props: { text: "Sample" } };
const classic = "/lg/runtime/23.js";

it("I1 compares every old part and stored preset against the complete production shell", () => {
  const { live, current, catalogue } = render;
  const errors: string[] = [];
  const cases = [...legacyRecords(catalogue)];

  expect(Object.keys(catalogue.typeMap)).toHaveLength(99);
  const labels = new Set(cases.map(row => row.label));
  for (const key of Object.keys(catalogue.typeMap)) expect(labels.has(key), key).toBe(true);
  const types = new Set(cases.flatMap(row => row.parts.map(part => part.type)));
  for (const type of Object.keys(catalogue.COMPONENT_CATALOG)) expect(types.has(type), type).toBe(true);
  const entries = catalogue.CATALOGUE.filter(entry => entry.id.startsWith("part-"));
  const covered = new Set(cases.map(row => row.label.split("/")[0]));
  expect(entries).toHaveLength(62);
  expect(entries.filter(entry => !covered.has(entry.id)).map(entry => entry.id)).toEqual([]);
  expect(cases.length).toBe(36777);
  const actions = [...legacyActions(catalogue)];
  expect(actions.length).toBe(10119);
  cases.push(...actions);
  corpus = cases;
  console.info("I1 records", cases.length, "including", actions.length, "action and quote cases");
  const inlineTheme = new Script(catalogue.themePresetResolveSnippet() + "\ninlineThemeFromPreset;")
    .runInNewContext({}) as (record: Data) => Data;
  let pages = 0, classics = 0, failures = 0;
  for (const row of cases) {
    const problems = catalogue.validateSectionContent({ components: row.parts }).errors;
    if (problems.length) throw Error(row.label + " rejected by production: " + JSON.stringify(problems));
    if (row.frame && !catalogue.validateFrameConfig(row.frame).config) throw Error("Invalid frame for " + row.label);
    const theme = { id: "thm_sample", ...catalogue.savedThemeSample, ...row.theme };
    const inline = inlineTheme(theme);
    if (!catalogue.validateTheme(inline).theme) throw Error("Invalid inline theme for " + row.label);
    serial = 0;
    const prior = render.oldFallback(structuredClone(row.parts), row.section?.design_overrides);
    serial = 0;
    const nextFallback = render.fallback(structuredClone(row.parts), row.section?.design_overrides);
    if (prior !== nextFallback && errors.length < 6) errors.push("Fallback " + row.label);
    for (const dynamic of [false, true]) for (const library of [false, true]) {
      const funnel = legacyPage(row, dynamic, library, inline);
      const label = [row.label, dynamic ? "dynamic" : "plain", library ? "saved" : "inline"].join(" / ");
      try {
        serial = 0;
        const old = live(structuredClone(funnel), library ? structuredClone(theme) : null);
        serial = 0;
        const next = current(funnel, library ? theme : null);
        if (old.includes(classic)) classics++;
        if (dynamic && !old.includes("/lg/runtime/dyn/")) throw Error("Missing dynamic engine");
        if (old !== next) {
          let i = 0;
          while (old[i] === next[i]) i++;
          failures++;
          if (errors.length < 6) errors.push(label + " at " + i + ": " + old.slice(i,i+110) + " -> " + next.slice(i,i+110));
        }
        pages++;
      } catch (cause) { throw Error(label, { cause }); }
    }
  }
  console.info("I1", pages, "pages,", classics, "classic,", pages - classics, "dynamic,", failures, "differences");
  expect(errors).toEqual([]);
  expect(failures).toBe(0);
  expect(classics).toBeGreaterThan(9000);
  expect(pages).toBe(cases.length * 4);
}, 2400000);

type Owner = "part" | "section" | "inline" | "saved";
type Row = typeof STYLE_MATRIX[number];
type Input = {
  entry: string; owner: Row["owner"]; role: string; key: string; id?: string; value: any;
  record: Data; reset?: boolean; restore?: string; initialColour?: string;
};

// Keep every executable script, including inline code, in order. Only the
// JSON config belongs to the page model rather than the script set.
function scripts(html: string) {
  return Array.from(html.matchAll(/<script\b(?![^>]*type="application\/json")[\s\S]*?<\/script>/g), m => m[0]).join("\n");
}

function control(row: Row, key: string, value: unknown, record: Data): Input {
  const { entry, owner, role } = row, cell = row.cells[key];
  if (!cell || !("after" in cell) || cell.after === "HOLE") throw Error([entry, role, key].join("/"));
  const { id, bindingId } = cell.after;
  return { entry, role, owner, key, value, record, id: id !== bindingId ? id : undefined };
}

function setting(record: Data, entry: string, role: string, key: string, value: unknown) {
  return control(STYLE_MATRIX.find(row => row.entry === entry && row.role === role)!, key, value, record);
}

// Runs in Chromium. A catalogue binding names the row, never the destination
// to write. Only populate, actual DOM events and the inspector's own collector
// may produce a draft. In particular, an integer and a fraction on the very
// same input can go to different stores.
function applyControls(edits: Input[]) {
  const w = globalThis as Data;
  const api = w.__LG_INSPECTOR__;
  const set = (el: any, value: unknown) => {
    if (!el || el.disabled) throw Error("Missing input for " + value);
    el.value = String(value);
    if (el.value !== String(value) || !el.validity.valid) throw Error("Invalid input " + value);
    if (el.tagName === "INPUT") el.dispatchEvent(new w.Event("input", { bubbles: true }));
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  const button = (host: any, label: string) => [...host.querySelectorAll("button")].find(b => b.textContent === label);
  const pick = (host: any, key: string) => host.querySelector('[aria-label="' + key + '"]');
  // Consecutive More style properties can share an open panel. Reset
  // each through the real UI and prove that its draft is clean before
  // moving on. Native or merged controls are reopened on the saved GET.
  let panelRecord: Data | undefined;
  return edits.map(({ entry, owner, role, key, id, value, record, reset, restore, initialColour }) => {
    try {
      api.studio = owner === "section" ? { state: () => ({ public_id: w.sectionId }), selected: () => null } : undefined;
      const reuse = panelRecord && !id && !reset;
      const before = JSON.stringify(record);
      record = reuse ? panelRecord! : structuredClone(record);
      if (!reuse) api.populate(entry, record, { owner });
      panelRecord = undefined;
      const panel = w.document.querySelector('[data-insp-entry="' + entry + '"]');
      const picker = panel.querySelector('[data-insp-widget-slot="exact-style"]');
      const field = id && panel.querySelector('[data-insp-control="' + id + '"]');
      const base = key.replace(/Desktop$/, ""), desktop = key !== base;
      const open = (host: any) => {
        const tab = host.closest("[data-insp-tab]")?.getAttribute("data-insp-tab");
        if (tab) panel.querySelector('[data-insp-tab-btn="' + tab + '"]')?.click();
        for (let el = host; el && el !== panel; el = el.parentNode) if (el.tagName === "DETAILS") el.open = true;
      };
      if (!reuse) {
        open(picker);
        set(pick(picker, "Element"), role);
      }
      const initial = api.collect(record);
      if (initial.changed || JSON.stringify(initial.record) !== before) throw Error("Untouched open+Save");
      const property = pick(picker, "Property");
      const listed = [...property.options].some(o => o.value === base);
      const host = listed ? picker : field;
      if (!host || host.hidden || host.hasAttribute("data-insp-unavailable")) throw Error("No visible owner");
      if (!reuse) open(host);
      const custom = listed ? null : field.querySelector("[data-exact-custom]");
      if (listed) set(property, base);
      else if (custom && custom.getAttribute("aria-expanded") !== "true") custom.click();
      if (custom && custom.getAttribute("aria-expanded") !== "true") throw Error("Closed Custom chip");
      const device = button(host, "Desktop");
      if (desktop && !device) throw Error("Missing desktop switch");
      if (device && (device.getAttribute("aria-pressed") === "true") !== desktop) device.click();
      const inline = custom && host.querySelector('[data-inline-key="' + key + '"]');
      const group = inline?.closest("[data-exact-property]") || host.querySelector("[data-exact-property]") || host;
      const input = inline || group.querySelector("[data-insp-input]") || group.querySelector("input");
      const ink = host.querySelector(".lg-insp-colour select");
      const original = ink?.value;
      if (reset && restore) {
        const choice = field.querySelector('[data-insp-option="' + restore + '"]');
        if (!choice) throw Error("Missing preset " + restore);
        choice.click();
      } else if (!listed && base === "align") {
        const choice = entry === "part-contact" ? field.querySelector(reset ? '[data-insp-option="Stretch"]' : '[data-insp-option="Right"]')
          : field.querySelector('[data-exact-choice="' + value + '"]');
        if (!choice) throw Error("Missing alignment");
        choice.click();
      } else if (!listed && host.getAttribute("data-insp-type") === "color") {
        const own = host.querySelector("[data-insp-own]");
        own.open = true;
        if (reset) set(ink, initialColour ?? "");
        else if (value === "preset") {
          const option = [...ink.options].find(o => !o.disabled && o.value && o.value !== original && !o.value.startsWith("own_"));
          if (!option) throw Error("No colour preset");
          set(ink, option.value);
        }
        else {
          set(own.querySelector("[data-insp-hex]"), value.hex);
          set(pick(own, "Colour opacity"), value.alpha);
        }
      } else if (reset) {
        const clear = button(group, "Reset");
        if (clear && !clear.hidden) clear.click();
        else set(input, "");
      } else if (typeof value === "object") {
        if ("x" in value) {
          set(pick(group, "Horizontal"), value.x);
          set(pick(group, "Vertical"), value.y);
        }
        if ("blur" in value) {
          set(pick(group, "Blur"), value.blur);
          set(pick(group, "Spread"), value.spread);
          set(pick(group, "Shadow"), value.inset ? "inner" : "outer");
        }
        if ("hex" in value) {
          if (pick(group, "Border colour")?.tagName === "SELECT") {
            set(pick(group, "Border colour"), "own");
            set(pick(group, "Custom colour"), value.hex);
            set(host.querySelector('[data-inline-key="alpha"]'), value.alpha);
          } else {
            set(pick(group, "Hex colour"), value.hex);
            set(pick(group, "Colour opacity"), value.alpha);
          }
        }
      } else if (typeof value === "number") {
        if (inline && base === "lineHeight") set(inline.closest(".lg-exact-length").querySelector("select"), "px");
        set(input, value);
      } else if (/(px|%)$/.test(value)) {
        const row = inline?.closest(".lg-exact-length") || group;
        set(row.querySelector("select"), value.endsWith("%") ? "%" : "px");
        set(row.querySelector("input"), parseFloat(value));
      } else if (base === "shadow") set(pick(group, "Shadow"), value);
      else set(inline || group.querySelector("select"), value);
      const result = api.collect(record);
      if (!result.changed) throw Error("No change collected");
      if (!reset && !id && listed && edits.length > 1) {
        const clear = button(group, "Reset");
        if (!clear || clear.hidden) throw Error("Missing Reset");
        clear.click();
        const cleared = api.collect(record);
        if (JSON.stringify(cleared.record) !== before || cleared.changed) throw Error("Reset did not return to the original record");
        panelRecord = record;
        return { draft: result.record as Data, restored: cleared.record as Data };
      }
      return { draft: result.record as Data, initialColour: original as string | undefined };
    } catch (error) { return { error: String(error) }; }
  });
}

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Awaited<ReturnType<typeof chromium.launch>>;
let inspector: Page;
async function openInspector() {
  if (inspector) return;
  db = await openCatalogue();
  browser = await chromium.launch({ args: ["--single-process"] });
  inspector = await (await browser.newContext()).newPage();
  await inspector.route("**/*", route => route.abort());
  const entries = [...new Set(STYLE_MATRIX.map(row => row.entry))];
  await inspector.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries }));
  await inspector.addScriptTag({ content: "var CHOICE_EMOJI_PALETTE = [];" + studioDynClient(true)!.script });
  await inspector.addScriptTag({ content: inspectorClientScript() });
  const providers = Object.fromEntries((["frame", "quote-area:flow", "quote-area:popup-rule", "quote-area:popups", "quote-area:progress"] as const)
    .map(key => [key, db.initial(key, "")]));
  await inspector.evaluate(({ providers, id }) => {
    const w = globalThis as Data;
    w.sectionId = id;
    for (const [key, value] of Object.entries(providers)) w.__LG_INSPECTOR__.records(key, { read: () => value });
  }, { providers, id: db.section.public_id });
}

afterAll(async () => { await browser?.close(); db?.close(); });

async function save(edit: Input, draft: Data) {
  if (edit.owner === "section") draft = {
    content_json: draft.content_json, display_mode: draft.display_mode ?? "screen", design_overrides: draft.design_overrides ?? {},
  };
  const saved = await db.save(edit.owner, draft, stylePath(edit.entry));
  return saved;
}
async function submit(edit: Input) {
  const result = (await inspector.evaluate(applyControls, [edit]))[0]!;
  if (!result.draft) throw Error([edit.entry, edit.role, edit.key, result.error].join("/"));
  return save(edit, result.draft);
}

// Real production records, including both the typed (exact) axis and the
// four-pixel drag axis. No new flags or overrides are inserted into samples.
type Shape = ReturnType<typeof legacyRecords> extends Generator<infer T> ? T : never;
let corpus: Shape[];
function oldRecords() {
  return corpus ??= [...legacyRecords(render.catalogue), ...legacyActions(render.catalogue)];
}
function legacyPage(row: Shape, dynamic: boolean, library: boolean, inline: Data) {
  const { catalogue } = render;
  const funnel = page(row.parts, dynamic, library);
  if (row.quote) funnel.dyn = { quote: { ...funnel.dyn?.quote, ...row.quote } };
  if (row.unbranded) delete funnel.site_branding;
  if (row.frame) funnel.funnel.frame_config_json = JSON.stringify(row.frame);
  if (!library) funnel.funnel.theme_json = JSON.stringify(inline);
  if (row.parts.some(node => catalogue.COMPONENT_CATALOG[node.type as keyof typeof catalogue.COMPONENT_CATALOG]?.scope === "frame"))
    funnel.funnel.frame_config_json = null;
  const section = row.section;
  if (section) Object.assign(funnel.sections[0]!.section, {
    ...section, content_json: JSON.stringify({ components: row.parts }),
    design_overrides_json: JSON.stringify(section.design_overrides), dyn_json: JSON.stringify(section.dyn),
    continue_timing_json: JSON.stringify(section.continue_timing),
  });
  if (section?.display_mode === "popup") {
    const popup = funnel.sections[0]!;
    popup.section.public_id = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FB0";
    funnel.popups = [popup];
    funnel.sections = page([base]).sections;
  }
  return funnel;
}

function pictures() {
  return oldRecords().filter(row => !row.unbranded && row.parts.length === 1 && row.parts[0]!.type === "ImageBlock")
    .map(row => row.parts[0]!);
}
function legacyPicture(pick: (size: Data, props: Data) => boolean) {
  const node = pictures().find(p => !p.props?.dyn && pick(p.design_overrides?.size ?? {}, p.props));
  if (!node) throw Error("Missing production picture");
  return node;
}
function pictureTag(html: string, id: string): string {
  const tag = html.match(new RegExp('<div [^<>]*data-component-type="ImageBlock"[^<>]*data-question-id="' + id + '"[^<>]*>[\\s\\S]*?</div>'));
  if (!tag) throw Error("No picture " + id);
  return tag[0];
}
function unmark(html: string) { return html.replace(/ data-lg-exact="[a-z0-9]+-[a-z0-9]+"/g, ""); }
function smallPicture() {
  return legacyPicture((s, p) => s.width === "s" && s.height?.custom_px === 124 && p.logoMediaId);
}

it("I2 text size through the picker and Custom leaves production scripts and legacy siblings intact", async () => {
  await openInspector();
  const picture = smallPicture();
  const errors: string[] = [];
  let cases = 0;
  for (const entry of ["part-text", "part-trust", "part-headline", "part-subheadline"]) {
    const c = render.catalogue;
    const key = c.parts(entry, {}).find(k => entry !== "part-trust" || k.startsWith("TextBlock"))!;
    const source = c.sample(key, entry);
    const copy = { ...source, question_id: "copy" };
    const before = render.live(page([copy, picture]));
    expect(before).toContain(classic);
    const untouched = pictureTag(before, picture.question_id);
    expect(untouched).toContain("max-width:300px");
    expect(untouched).toContain("min-height:124px");
    for (const px of [35, 23.5]) {
      const edit = setting(copy, entry, "root", "size", px);
      const saved = await submit(edit);
      const reset = await submit({ ...edit, record: saved, reset: true });
      const reapplied = await submit({ ...edit, record: reset });
      for (const dynamic of [false, true]) {
        const prod = render.live(page([copy, picture], dynamic));
        const html = render.current(page([saved, picture], dynamic));
        const label = [entry, px, dynamic ? "dynamic" : "classic"].join("/");
        cases++;
        if (scripts(html) !== scripts(prod)) errors.push(label + " switched scripts");
        if (pictureTag(html, picture.question_id) !== pictureTag(prod, picture.question_id)) errors.push(label + " resized sibling");
        if (!html.includes("font-size:" + px + "px")) errors.push(label + " missing size");
        if (render.current(page([reset, picture], dynamic)) !== prod) errors.push(label + " reset");
        if (render.current(page([reapplied, picture], dynamic)) !== html) errors.push(label + " reapply");
      }
    }
  }
  console.info("I2 sizes", cases, errors);
  expect(errors).toEqual([]);
}, 240000);

it("I2 entering the same size through Body and then Custom keeps the original page engine", async () => {
  await openInspector();
  const entry = "part-text", copy = render.catalogue.sample("TextBlock", entry);
  const picture = { ...smallPicture(), question_id: "other" };
  const prod = render.live(page([copy, picture]));
  const role = STYLE_MATRIX.find(r => r.entry === entry && r.role === "body" && "after" in r.cells.size!);
  const first = role ? await submit(control(role, "size", 35, copy)) : copy;
  const edited = await submit(setting(first, entry, "root", "size", 35));
  for (const part of [first, edited]) {
    const html = render.current(page([part, picture]));
    expect(scripts(html)).toBe(scripts(prod));
    expect(pictureTag(html, "other")).toBe(pictureTag(prod, "other"));
  }
  expect(render.current(page([edited, picture]))).toContain("font-size:35px");
}, 240000);

// Use the very same pages as I1. Add an independently addressable paragraph
// to each one, then allow only its font-size to differ. This compares the
// entire document, including the original sections, CSS, config and scripts.
it("I2 keeps every I1 record intact beside a saved Custom edit and after reset", async () => {
  await openInspector();
  const errors: string[] = [];
  const { catalogue } = render;
  const inlineTheme = new Script(catalogue.themePresetResolveSnippet() + "\ninlineThemeFromPreset;")
    .runInNewContext({}) as (record: Data) => Data;
  const copy = { ...catalogue.sample("TextBlock", "part-text"), question_id: "i2paragraph" };
  const edit = setting(copy, "part-text", "root", "size", 35);
  const saved = await submit(edit);
  const restored = await submit({ ...edit, record: saved, reset: true });
  let classics = 0, cases = 0, failed = 0;
  for (const row of oldRecords()) {
    const library = !!(cases % 2), dynamic = (cases % 4) >= 2;
    const theme = { id: "thm_sample", ...catalogue.savedThemeSample, ...row.theme };
    function output(record: Data, live = false) {
      const funnel = legacyPage(row, dynamic, library, inlineTheme(theme));
      const extra = page([record]).sections[0]!;
      extra.section.public_id = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FB1";
      funnel.sections.push(extra);
      serial = 0;
      return (live ? render.live : render.current)(funnel, library ? theme : null);
    }
    const before = output(copy, true);
    const after = output(saved);
    const reset = output(restored);
    if (before.includes(classic)) classics++;
    const normalized = after.replace(/<p [^<>]*data-question-id="i2paragraph"[^<>]*>/, tag =>
      tag.replace(' style="font-size:35px"', '').replace(';font-size:35px', '').replace('font-size:35px;', ''));
    if (normalized === after || normalized !== before || reset !== before) {
      if (++failed <= 4) errors.push(row.label + " " + diff(before, reset === before ? normalized : reset));
    }
    cases++;
  }
  console.info("I2 neighbours", cases, "classic", classics, "failed", failed, errors);
  expect(cases).toBe(46896);
  expect(classics).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
}, 1800000);

it("I2 opacity alone keeps both production axes, fit and source on every legacy picture shape", async () => {
  await openInspector();
  const errors: string[] = [];
  let cases = 0, failed = 0;
  const shapes = new Map<string, Data>();
  for (const node of pictures()) {
    const size = node.design_overrides?.size;
    if (!size || !node.props?.logoMediaId || node.props.source === "auto_logo") continue;
    const axis = (v: Data) => typeof v === "object" ? v.exact ? "typed" : "drag" : v;
    const signature = [axis(size.width), axis(size.height), node.props.image_fit, JSON.stringify(node.props.dyn)].join("/");
    shapes.set(signature, node);
  }
  const small = smallPicture();
  shapes.set("Small/124", small);
  for (const [shape, node] of shapes) for (const role of ["root", "picture"]) {
    const edit = setting(node, "part-picture", role, "opacity", 70);
    const saved = await submit(edit);
    const reset = await submit({ ...edit, record: saved, reset: true });
    for (const dynamic of [false, true]) {
      const before = render.live(page([node], dynamic));
      const html = render.current(page([saved], dynamic));
      const original = pictureTag(before, node.question_id);
      const now = unmark(pictureTag(html, node.question_id));
      cases++;
      if (scripts(html) !== scripts(before) || now !== original || !html.includes("opacity:0.7!important") ||
          render.current(page([reset], dynamic)) !== before) {
        if (++failed <= 4) errors.push(shape + "/" + role + " " + now.slice(0, 250));
      }
    }
  }
  console.info("I2 opacity", cases, "failed", failed);
  expect(cases).toBeGreaterThan(150);
  expect(errors).toEqual([]);
}, 240000);

it("I2 editing and resetting one picture axis never adopts the other legacy axis", async () => {
  await openInspector();
  const errors: string[] = [];
  let cases = 0;
  for (const key of ["width", "height"]) for (const typed of [true, false]) {
    const other = key === "width" ? "height" : "width";
    const node = legacyPicture((s, p) => p.logoMediaId && !s[key] && s[other]?.custom_px ===
      (other === "height" ? 124 : typed ? 206 : 300) && !!s[other]?.exact === typed);
    const edit = setting(node, "part-picture", "root", key, key === "width" ? "206px" : "124px");
    const saved = await submit(edit);
    for (const restore of [undefined, ...(key === "height" ? ["Auto"] : [])]) {
      const reset = await submit({ ...edit, record: saved, reset: true, restore });
      for (const dynamic of [false, true]) {
        const prod = render.live(page([node], dynamic));
        const html = render.current(page([saved], dynamic));
        const mark = pictureTag(html, node.question_id);
        const expected = dynamic ? other + ":" + node.design_overrides.size[other].custom_px + "px"
          : other === "height" ? "min-height:124px" : "max-width:" + (typed ? 208 : 300) + "px";
        const label = [key, typed, restore, dynamic].join("/");
        if (!mark.includes(expected) || !mark.includes(key + ":" + edit.value)) errors.push(label + " axes " + mark.slice(0, 205));
        if (reset.props.dyn?.picture_pixels || render.current(page([reset], dynamic)) !== prod) errors.push(label + " reset");
        cases++;
      }
    }
  }
  console.info("I2 axes", cases, errors);
  expect(errors).toEqual([]);
}, 240000);

it("I2 desktop picture edits keep the production phone layout and crop", async () => {
  await openInspector();
  const picture = smallPicture();
  const tab = await inspector.context().newPage();
  await tab.route("**/*", route => route.request().resourceType() === "image"
    ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="70"/>' })
    : route.abort());
  async function layout(html: string, width: number) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.setContent(html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="script-src 'none'"><base href="https://example.invalid/">`));
    await tab.locator(".lg-image-block img").evaluate((node: any) => node.decode());
    return tab.locator(".lg-image-block,.lg-image-block img").evaluateAll(nodes => nodes.map((node: any) => {
      const css = node.ownerDocument.defaultView!.getComputedStyle(node);
      return { width: css.width, height: css.height, fit: css.objectFit, display: css.display };
    }));
  }
  try {
    for (const axis of ["width", "height"] as const) {
      const edit = setting(picture, "part-picture", "root", axis + "Desktop", "213.5px");
      const saved = await submit(edit);
      const reset = await submit({ ...edit, record: saved, reset: true });
      for (const dynamic of [false, true]) {
        const before = render.live(page([picture], dynamic)), after = render.current(page([saved], dynamic));
        const label = [axis, dynamic ? "dynamic" : "classic"].join("/");
        expect.soft(scripts(after), label).toBe(scripts(before));
        expect.soft(await layout(after, 390), label + " phone").toEqual(await layout(before, 390));
        expect.soft((await layout(after, 1280)).map(box => box[axis]), label + " desktop").toEqual(["213.5px", "213.5px"]);
        expect.soft(render.current(page([reset], dynamic)) === before, label + " reset").toBe(true);
      }
    }
  } finally { await tab.close(); }
}, 240000);

it("I2 stored wordmarks and logos have the same source in a branded canvas and visitor after a real edit", async () => {
  await openInspector();
  const site = (db.db.prepare("SELECT id FROM sites ORDER BY id LIMIT 1").get() as Data).id;
  const set = db.db.prepare("INSERT OR REPLACE INTO site_settings(site_id,key,value) VALUES (?,?,?)");
  set.run(site, "site_name", "Sample");
  set.run(site, "logo_media_id", "mark.svg");
  const errors: string[] = [];
  const marks = pictures().filter(n => !n.design_overrides && !n.props.dyn && n.props.source === "auto_logo" && !n.props.image_fit);
  expect(marks.some(p => p.props.siteName && !p.props.logoUrl)).toBe(true);
  for (const node of marks) {
    const edit = setting(node, "part-picture", "root", "width", "206px");
    const saved = await submit(edit);
    const visitor = page([saved]);
    visitor.site_branding!.logo_url = "/media/mark.svg";
    const canvas = (await db.request("POST", "/sections/preview", {
      content_json: { components: [saved] }, viewport: "mobile", studio_canvas: true, picture_editor: true, picture_site: site,
    })).preview;
    const mark = (html: string) => {
      const tag = pictureTag(html, saved.question_id);
      const image = /<img [^<>]*src="([^"]+)"/.exec(tag)?.[1];
      return image ? image.split("/").at(-1) : tag.replace(/<[^<>]+>/g, "");
    };
    const expected = node.props.logoUrl?.split("/").at(-1) || node.props.siteName || "mark.svg";
    const live = mark(render.current(visitor)), preview = mark(canvas.html);
    if (live !== expected || preview !== expected) errors.push([node.question_id, expected, live, preview].join("/"));
  }
  console.info("I2 branding", marks.length, errors);
  expect(errors).toEqual([]);
}, 240000);


function source(row: Row) {
  if (row.owner !== "part") {
    const record = db.initial(row.owner, stylePath(row.entry));
    if (row.owner === "section") {
      if (row.entry === "part-popup" || row.entry === "part-exit-offer") record.display_mode = "popup";
      if (row.entry === "screen-settings") record.content_json.components = [render.catalogue.sample("TextBlock", "part-text")];
    }
    return record;
  }
  const node = representative(row);
  if (row.entry === "part-scratch" && row.role === "cover") return render.catalogue.sample(render.catalogue.parts(row.entry, {})[0]!, row.entry);
  if (row.entry === "part-button" && row.role === "root") return render.catalogue.sample("ContinueButton", row.entry);
  if (row.entry === "part-sticky" && row.role === "root") delete node.props.dyn.stick;
  return node;
}

// Every currently offered value kind, plus integer and fractional versions
// of the merged controls. Retired line patterns are read-only in the editor.
function* operations(row: Row, record: Data) {
  for (const field of STYLE_FIELDS) {
    const key = field.key, cell = row.cells[key]!;
    if ("reason" in cell) continue;
    if (cell.after === "HOLE") throw Error([row.entry, row.role, key].join("/"));
    const linked = cell.after.id !== cell.after.bindingId;
    const candidates = [...probes(field, row)].filter(({ value }) => {
      if (field.input !== "choice") return true;
      if (linked && key === "align") return value === "stretch";
      return Object.hasOwn(editorFields.find(f => f.key === key)!.choices!, String(value));
    });
    if (!candidates.length) throw Error("No inputs for " + key);
    let probe = candidates[field.input === "shadow" || field.input === "colour" ? 1 : 0]!;
    const nativeSize = key === "size" && (row.entry === "part-answer-toast" ||
      row.role === "root" && ["part-text", "part-headline", "part-subheadline", "part-trust"].includes(row.entry));
    if (linked && field.input === "number" && !nativeSize) {
      probe = { value: 17.25, declaration: probe.declaration.replace(":37", ":17.25") };
    }
    let input = record;
    if (linked && key === "widthDesktop" && row.role === "root" && cell.after.id.endsWith("/style/width") && row.entry !== "part-picture") {
      // Opening these drag rows would otherwise choose a measured mobile width.
      const old = oldRecords().find(r => r.parts[0]?.type === record.type && r.parts[0]?.design_overrides?.size?.width?.custom_px === 300);
      if (old) input = { ...record, design_overrides: { ...record.design_overrides, size: { width: old.parts[0]!.design_overrides.size.width } } };
    }
    yield { ...control(row, key, probe.value, input), declaration: probe.declaration };
  }
}

function diff(a: string, b: string) {
  let i = 0;
  while (a[i] === b[i] && i < a.length) i++;
  return i + " " + a.slice(i, i + 90) + " -> " + b.slice(i, i + 90);
}
function draw(row: Row, record: Data, production: boolean, inline: boolean, witness: Data) {
  const { owner } = row;
  let parts = owner === "part" ? [record, witness] : owner === "section" ? (record.content_json ?? record.content).components : [witness];
  if (owner === "section") parts = [...parts, witness];
  const funnel = page(parts, false, owner === "theme" && !inline);
  if (inline) funnel.funnel.theme_json = JSON.stringify(record.dyn ? { dyn: record.dyn } : {});
  const section = funnel.sections[0]!.section;
  if (owner === "section") {
    section.design_overrides_json = JSON.stringify(record.design_overrides || {});
    if (record.display_mode === "popup") section.display_mode = "popup";
  }
  if (row.entry === "part-older") funnel.funnel.frame_config_json = null;
  serial = 0;
  return (production ? render.live : render.current)(funnel, owner === "theme" && !inline ? { ...record, id: "thm_sample" } : null);
}

// Every key on the listed roles is a look control for a part already
// created by a production dynamic pack. These helpers mount the requested
// styles on the client-created element. None may switch a classic page or
// remove, reorder or modify any pre-existing script.
function helperFor({ entry, role }: Row) {
  // The production L2 answer packs create toasts and unit controls.
  if (entry === "part-answer-toast" || (entry === "part-number" && role === "suffix") ||
      (["part-choice", "part-picture-answers", "part-multi-select", "part-answers-table", "part-car"].includes(entry) &&
       ["unit", "units", "pickedUnit"].includes(role))) return "l2-exact";
  // The production scratch pack draws the cover over the authored prize.
  if (role === "cover" && ["part-scratch", "part-card", "part-group", "part-columns", "part-grid"].includes(entry))
    return "l3-exact-frame";
  // The production visual pack creates or redraws these chart elements.
  const charts: Record<string, string[]> = {
    "part-ring-loader": ["arc"], "part-line-chart": ["plot", "line", "axis", "points"],
    "part-bars-chart": ["name", "value", "track", "fill"], "part-cycle": ["chart", "middle", "word", "lit", "arrow", "head"],
    "part-scale": ["zone", "selected", "activeBlock"],
  };
  if (charts[entry]?.includes(role)) return "l6-exact";
}

function verifyScripts(row: Row, key: string, before: string, after: string) {
  const prior = scripts(before), next = scripts(after);
  if (prior === next) return;
  const allowed = helperFor(row);
  if (!prior.includes(classic) && allowed) {
    const permitted = new Set([allowed]);
    // Production answer_toast uses r6-p11 to paint the bar, tick and
    // message. Each of these native fields can be its first setting.
    if (row.entry === "part-answer-toast" && ["toast/background", "toastIcon/colour", "toastText/size"].includes(row.role + "/" + key))
      permitted.add("r6-p11");
    const remaining = next.split("\n").filter(line => {
      const pack = line.match(/<script src="\/lg\/runtime\/dyn\/([\w-]+)\.[a-f0-9]+\.js" defer><\/script>|<script defer src="\/lg\/runtime\/dyn\/([\w-]+)\.[a-f0-9]+\.js"><\/script>/);
      return !pack || !permitted.delete((pack[1] || pack[2])!);
    });
    if (remaining.join("\n") === prior) return;
  }
  throw Error("script change " + diff(prior, next));
}

// Some lengths release a preset constraint, and box alignment controls the
// surrounding flex/grid item too. No arbitrary sibling declarations.
const companions: Record<string, string> = {
  duration: "transition-duration", ratio: "height",
  width: "min-width max-width flex box-sizing", height: "min-height max-height box-sizing",
  align: "justify-self justify-content margin-left margin-right", vertical: "align-items",
  background: "background-image", borderWidth: "border-style", lineHeight: "appearance",
  fit: "mask-size object-fit", place: "mask-position object-position",
  position: "inset top bottom z-index inset-inline margin-inline",
  motion: "animation-duration animation-timing-function animation-fill-mode animation-iteration-count animation-delay animation",
};

function verifyRule(row: Row, key: string, expected: string, html: string) {
  const layer = "@layer lg-part,lg-section,lg-theme;@layer lg-" + row.owner + "{";
  const start = html.indexOf(layer);
  if (start === -1) throw Error("no style layer");
  const sheet = html.slice(start + layer.length, html.indexOf("</style>", start));
  const desktop = key.endsWith("Desktop");
  const [base, wide] = sheet.split("@media(min-width:640px){");
  const rules = desktop ? wide : base;
  if (!rules) throw Error("missing device rule");
  const allowed = new Set([expected.split(":")[0], ...(companions[key.replace(/Desktop$/, "")] ?? "").split(" ")]);
  for (const match of rules.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const [, selector, properties] = match;
    const list = properties!.split(";");
    if (!list.includes(expected)) continue;
    const marker = selector!.match(/\[(data-lg-exact(?:-screen)?="[a-z0-9]+-[a-z0-9]+")\]/)?.[1];
    if (row.owner === "theme") {
      if (!selector!.includes("#lg-funnel-root") || !html.includes(' id="lg-funnel-root"')) throw Error("missing theme scope");
    } else if (!marker || !html.includes(" " + marker)) throw Error("missing scope " + selector);
    for (const item of list) {
      if (item && !allowed.has(item.split(":")[0]!)) throw Error("unexpected " + item);
    }
    return;
  }
  throw Error("missing " + expected + " in " + rules.slice(0, 180));
}

// Compare the whole rendered tree. CSS and executable scripts are checked
// separately. Undo only the hooks introduced for the selected run or pack,
// retaining the copy, attributes and every other part, including children.
function markup(row: Row, { key, record }: Input, html: string) {
  let content = html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/ data-lg-exact(?:-screen)?="[a-z0-9]+-[a-z0-9]+"/g, "");
  if (helperFor(row)) content = content.replace(/ data-lg-(?:unit-label|exact-(?:chart|plot|cycle|zones|toast|cover="(?:box|paint)"))/g, "");
  // The production L4 pack appends the saved sub-line on mount. Styled
  // buttons already supply the identical line for script-free previews.
  if (row.entry === "part-button" && record.props.dyn?.button_look?.sub_line) {
    content = content.replace(' lg-l4-with-sub-line"', '"')
      .replace('<span class="lg-l4-sub-line">' + record.props.dyn.button_look.sub_line + '</span></button>', "</button>");
  }
  if (row.entry === "part-legal" && row.role === "emphasis") {
    content = content.replace(/<strong class="lg-text-hl" style="color:[^";]+">([^<>]*)<\/strong>/g, "$1");
  }
  if (row.entry === "part-multi-select" && row.role === "badge") {
    content = content.replace('<span class="lg-card-badge">' + record.choices[0].badge + '</span>', "");
  }
  // A two-colour radial gradient becomes separate track and fill paints.
  // Recompose the original from both actual colours and the original sweep.
  if (row.entry === "part-slider" && ["track", "fill"].includes(row.role)) {
    content = content.replace(/;background:([^";]+)"><div class="lg-range-radial-fill" style="position:absolute;inset:0;border-radius:inherit;background:([^";]+);mask-image:conic-gradient\(black var\(--lg-deg\), transparent 0\)"><\/div>/,
      ';background:conic-gradient($2 0deg var(--lg-deg), $1 var(--lg-deg) 360deg)">');
  }
  if (["value", "number", "quote"].includes(row.role)) {
    content = content.replace(/<span data-lg-(?:number|value|quote)>([^<>]*)<\/span>/g, "$1");
  }
  if (row.entry === "part-text" && ["list", "item"].includes(row.role)) {
    content = content.replace(/<span data-lg-list role="list" style="display:grid"><span role="listitem">([\s\S]*?)<\/span><\/span>/g,
      (_, lines: string) => lines.replaceAll('</span><span role="listitem">', "\n"));
  }
  if (row.role === "answerLabel") content = content.replace(/<span class="lg-vlabel">([^<>]*)<\/span>/g, "$1");
  if (row.entry === "part-ring-loader" && row.role === "circle") content = content.replace("min-height:220px", "min-height:0");
  if (row.entry === "part-picture" && row.role === "root") {
    if (key.endsWith("Desktop")) content = content.replace(/ data-lg-picture-wide="(?:width|height)"/, "");
    if (key === "width" || key === "height") content = content
      .replace(' style="box-sizing:border-box"', "")
      .replace(/ style="display:block;width:100%;max-width:100%;box-sizing:border-box(?:;height:100%;max-height:100%;object-fit:cover)?"/, "");
  }
  return content;
}

function verifyStyle(row: Row, edit: Input & { declaration: string }, saved: Data, before: string, html: string) {
  verifyScripts(row, edit.key, before, html);
  if (pictureTag(before, "witness") !== pictureTag(html, "witness")) throw Error("changed sibling");
  // Preserve the complete old sheets. A scoped rule may be added, but an
  // untouched element must also keep the stylesheet it was rendered with.
  for (const [, css] of before.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
    if (css && !html.includes(css)) throw Error("changed existing CSS " + css.slice(0, 90));
  }
  const styles = get(saved, stylePath(row.entry));
  const values = styles?.[row.entry]?.[row.role];
  if (values?.[edit.key] !== undefined) {
    if (Object.keys(styles).length !== 1 || Object.keys(styles[row.entry]).length !== 1 || Object.keys(values).length !== 1)
      throw Error("additional style " + JSON.stringify(styles));
    verifyRule(row, edit.key, edit.declaration, html);
    const prior = markup(row, edit, before), next = markup(row, edit, html);
    if (prior !== next) throw Error("changed markup " + diff(prior, next));
  } else if (row.entry === "part-contact" && edit.key === "align") {
    if (saved.props.align !== "right" && saved.props.align !== "end") throw Error("missing alignment " + saved.props.align);
  } else if (row.entry === "part-answer-toast" && edit.key === "size") {
    if (saved.props.dyn.answer_toast?.text_size_px !== edit.value || !html.includes('"text_size_px":' + edit.value))
      throw Error("missing toast size");
  } else if (edit.key === "size" && ["part-headline", "part-subheadline", "part-text", "part-trust"].includes(row.entry)) {
    if (!html.includes("font-size:" + edit.value + "px")) throw Error("missing native size");
  } else throw Error("missing value " + JSON.stringify(saved.props?.dyn || {}).slice(0, 160));
}

it("I2 saves and resets every catalogue look control against its production page", async () => {
  await openInspector();
  const witness = { ...smallPicture(), question_id: "witness" };
  const errors: string[] = [];
  let count = 0, failed = 0, classicPages = 0, inline = 0;
  const error = (edit: Input, problem: unknown) => {
    const label = [edit.entry, edit.role, edit.key].join("/") + " " + String(problem).replaceAll("\n", " ").slice(0, 255);
    if (++failed <= 8) errors.push(label);
    if (failed <= 30) console.info("I2 failure", label);
  };
  for (const row of STYLE_MATRIX) {
    if (row.absent) continue;
    let original = source(row);
    if (row.entry === "part-beforeafter" && row.role === "handle") {
      // This required selector has no blank option. Start from a saved
      // preset so a user can return to precisely the original selection.
      original = await submit(control(row, "background", "preset", original));
    }
    const list = [...operations(row, original)].sort((a,b) => Number(!!a.id) - Number(!!b.id));
    if (!list.length) throw Error("Empty role " + row.entry + "/" + row.role);
    const drafts = await inspector.evaluate(applyControls, list);
    const resets: { edit: Input; before: string }[] = [];
    const baselines = new Map<string, string>(), restored = new Map<string, string>();
    for (const [i, edit] of list.entries()) {
      const result = drafts[i]!;
      count++;
      try {
        if (!result.draft) throw Error(result.error);
        const saved = await save(edit, result.draft);
        const key = JSON.stringify(edit.record);
        if (!baselines.has(key)) baselines.set(key, draw(row, edit.record, true, false, witness));
        const before = baselines.get(key)!;
        if (before.includes(classic)) classicPages++;
        if (result.restored) {
          // Many controls in this panel return exactly the same clean
          // record. Save and render each distinct result once.
          const reset = JSON.stringify(result.restored);
          if (!restored.has(reset)) restored.set(reset, draw(row, await save(edit, result.restored), false, false, witness));
          if (restored.get(reset) !== before) throw Error("Reset " + diff(before, restored.get(reset)!));
        } else {
          resets.push({ edit: { ...edit, record: saved, reset: true, initialColour: result.initialColour }, before });
        }
        verifyStyle(row, edit, saved, before, draw(row, saved, false, false, witness));
        if (row.owner === "theme") {
          const actual = await db.save("funnel-theme", { dyn: saved.dyn }, "dyn");
          verifyStyle(row, edit, actual, draw(row, edit.record, true, true, witness), draw(row, actual, false, true, witness));
          inline++;
        }
      } catch (problem) { error(edit, problem); }
    }
    if (resets.length) {
      const cleared = await inspector.evaluate(applyControls, resets.map(r => r.edit));
      for (const [i, { edit, before }] of resets.entries()) {
        try {
          const draft = cleared[i]!;
          if (!draft.draft) throw Error(draft.error);
          const after = draw(row, await save(edit, draft.draft), false, false, witness);
          if (after !== before) throw Error("reopened Reset " + diff(before, after));
        } catch (problem) { error(edit, problem); }
      }
    }
    if (count % 2000 < list.length) console.info("I2 controls", count, "failed", failed);
  }
  console.info("I2 controls", count, "inline", inline, "classic", classicPages, "failed", failed);
  expect(errors).toEqual([]);
  expect(count).toBeGreaterThan(30000);
  expect(inline).toBeGreaterThan(1000);
  expect(classicPages).toBeGreaterThan(1000);
}, 3000000);

function editor(node: Data) {
  const entry = "part-picture";
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const api = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({
    document, window: {}, Event, URL, selectedNode: () => node,
    fetch: async () => Response.json({ items: [], choices: {}, groups: [] }),
  });
  const bytes = JSON.stringify(node);
  api.populate(entry, node, { owner: "part" });
  const initial = api.collect(node);
  expect(initial.changed).toBe(false);
  expect(JSON.stringify(initial.record)).toBe(bytes);
  const row = (key: string) => document.querySelector('[data-insp-control="part-picture/style/' + key + '"]')!;
  return { row, collect: () => api.collect(node) };
}

it("keeps typed legacy dimensions on an untouched save and on an unrelated edit", async () => {
  await openInspector();
  const both = (s: Data) => s.width?.custom_px === 206 && s.height?.custom_px === 124 && s.width.exact && s.height.exact;
  const old = legacyPicture((s, p) => both(s) && p.source === "auto_logo");
  const size = old.design_overrides.size;
  const ui = editor(old);
  ui.row("width").querySelector('[data-inline-key="width"]')!.fire("change");
  expect(ui.collect().changed).toBe(false);
  const photo = legacyPicture((s, p) => both(s) && p.source === "media" && p.image_fit === "contain");
  const fit = editor(photo);
  fit.row("fit").querySelector('[data-insp-option="Fill the box"]')!.click();
  const changed = fit.collect();
  expect(changed.changed).toBe(true);
  expect(changed.record.props.dyn?.picture_pixels).toBeUndefined();
  expect(changed.record.design_overrides.size).toEqual(size);
  expect(render.current(page([changed.record])) === render.live(page([changed.record]))).toBe(true);
  const saved = await db.save("part", changed.record, "props.image_fit");
  expect(pictureTag(render.current(page([saved])), saved.question_id)).toBe(
    pictureTag(render.live(page([photo])), photo.question_id).replace("object-fit:contain", "object-fit:cover"));
}, 240000);

it("preserves an old branded picture until a real custom edit, then draws the site logo only on the edited part", async () => {
  await openInspector();
  const logo = (p: Data) => p.source === "auto_logo" && !p.logoUrl && !p.siteName && !p.logoMediaId && !p.image_fit;
  const node = { ...legacyPicture((s, p) => !s.width && !s.height && logo(p)), question_id: "mark" };
  const ui = editor(node), row = ui.row("width");
  row.querySelector("[data-exact-custom]")!.click();
  const input = row.querySelector('[data-inline-key="width"]')!;
  input.value = "206";
  input.fire("input");
  input.fire("change");
  const changed = ui.collect();
  expect(changed.changed).toBe(true);
  expect(validateSectionContent({ components: [changed.record] }).errors).toEqual([]);
  const edited = await db.save("part", changed.record, "props.dyn.picture_pixels");
  expect(edited.props.dyn.picture_pixels).toBe(true);
  const reopened = editor(edited);
  expect(reopened.row("width").querySelector('[data-inline-key="width"]')!.value).toBe("206");
  reopened.row("width").querySelector('[data-insp-option="Small"]')!.click();
  const restored = await db.save("part", reopened.collect().record, "design_overrides.size.width");
  expect(restored.props.dyn?.picture_pixels).toBeUndefined();
  expect(render.current(page([restored])) === render.live(page([restored]))).toBe(true);
  const old = { ...legacyPicture((s, p) => s.width?.custom_px === 206 && s.width.exact && !s.height && logo(p)), question_id: "original" };
  const html = render.current(page([edited, old]));
  expect(pictureTag(html, "original")).toBe(pictureTag(render.live(page([node, old])), "original"));
  expect(html).toContain(classic);
  expect(html).not.toContain("/lg/runtime/dyn/");
  const body = html.split("<body")[1]!.split("</section>")[0]!;
  const mark = body.split('data-question-id="mark"')[1]!.split("</div>")[0]!;
  expect(mark).toMatch(/<img [^>]*src="\/mark.svg"/);
  expect(mark).toContain("width:206px");
  expect(body).toContain("max-width:208px");
  expect(body).toContain('data-placeholder="true"');
});

// Accumulate the real writes for the browser layout checks as well.
async function styled(owner: Owner, styles: Data, node: Data = base, frame?: Data) {
  await openInspector();
  const entry = Object.keys(styles)[0]!;
  let record = owner === "part" ? node : db.initial(owner === "section" ? "section" : "theme", stylePath(entry));
  if (owner === "section") record.content_json.components = [node];
  for (const [role, properties] of Object.entries(styles[entry] as Data))
    for (const [key, value] of Object.entries(properties as Data)) record = await submit(setting(record, entry, role, key, value));
  const funnel = page([owner === "part" ? record : node], false, owner === "saved");
  if (frame) funnel.funnel.frame_config_json = JSON.stringify({ version: 1, template: "centered", ...frame });
  if (owner === "section") funnel.sections[0]!.section.design_overrides_json = JSON.stringify(record.design_overrides);
  if (owner === "inline") funnel.funnel.theme_json = JSON.stringify(await db.save("funnel-theme", { dyn: record.dyn }, "dyn"));
  return render.current(funnel, owner === "saved" ? { ...record, id: "thm_sample" } : null);
}

it("targets the trust logos and their flex gap on screen, saved and inline themes", async () => {
  const roles = { trust: { gap: 37 }, trustLogo: { width: "54px", fit: "fill", ratio: 1.5, place: { x: 23, y: 71 } } };
  const browser = existsSync(chromium.executablePath()) ? await chromium.launch({ args: ["--single-process"] }) : null;
  try {
    const tab = await browser?.newPage({ javaScriptEnabled: false });
    await tab?.route("**/*", route => route.request().resourceType() === "image"
      ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="70"/>' })
      : route.abort());
    for (const owner of ["part", "section", "inline", "saved"] as const) {
      const entry = owner === "part" ? "part-text" : owner === "section" ? "screen-settings" : "theme-frame";
      const target = owner === "part" ? "root" : "card";
      const html = await styled(owner, { [entry]: { [target]: { padding: 37 } } });
      expect(scripts(html)).toContain(classic);
      expect(html.includes("/lg/runtime/dyn/")).toBe(false);
      if (tab) {
        await tab.setContent(html);
        const subject = tab.locator(owner === "part" ? '[data-question-id="body"]' : ".lg-question-card").first();
        expect(await subject.evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).padding)).toBe("37px");
      }
    }
    for (const owner of ["section", "inline", "saved"] as const) for (const source of ["manual", "site_logo_set"]) {
      const entry = owner === "section" ? "screen-settings" : "theme-frame";
      const logos = ["one.webp","two.webp"].map(media_id => ({ media_id, alt: "Partner" }));
      const html = await styled(owner, { [entry]: roles }, base, {
        trust_strip: { enabled: true, source, logos, placement: "between_progress_and_unit", mobile: "scroll" },
      });
      expect(html.includes("lg-frame-trust ")).toBe(true);
      expect(html.includes("object-position:23% 71%!important")).toBe(true);
      expect(html.includes("gap:37px!important")).toBe(true);
      if (!tab) continue;
      await tab.setContent(html.replace("<head>", '<head><base href="https://example.invalid/">'));
      await tab.locator(".lg-frame-trust img").evaluateAll(images => Promise.all(images.map((img: any) => img.decode())));
      for (const width of [390, 1280]) {
        await tab.setViewportSize({ width, height: 850 });
        const strip = tab.locator(".lg-frame-trust .lg-logo-strip");
        const images = strip.locator("img");
        expect(await images.count()).toBe(2);
        expect(await strip.evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).gap)).toBe("37px");
        const boxes = await images.evaluateAll(els => els.map((el: any) => {
          const box = el.getBoundingClientRect();
          return { left: box.left, right: box.right, width: box.width, height: box.height };
        }));
        expect(boxes[1]!.left - boxes[0]!.right).toBeCloseTo(37);
        expect(boxes[0]!.width / boxes[0]!.height).toBeCloseTo(1.5);
        expect(await images.evaluateAll(els => els.map((el: any) => {
          const s = el.ownerDocument.defaultView.getComputedStyle(el);
          return [s.objectFit, s.aspectRatio, s.objectPosition, s.width];
        }))).toEqual(Array(2).fill(["fill", "1.5 / 1", "23% 71%", "54px"]));
      }
    }
  } finally { await browser?.close(); }
}, 90000);
