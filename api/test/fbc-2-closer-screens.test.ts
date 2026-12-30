import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { autoAdvanceEligibility, validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { call, createDb, env, page } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Section = {
  content: { components: DynamicComponentNode[] }; continue_mode: string; continue_timing?: Record<string, unknown>;
  design_overrides?: { palette?: Record<string, string>; columnsDefault?: number; gapDefault?: string };
  dyn?: { reveal?: { reveal: string; gap_s?: number }; [key: string]: unknown };
};
type Client = {
  studio: { state(): Section };
  populate(entry: string, record: Part | Section, target: { owner: "part" | "section" }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
};
const outline = "fn-outline", settings = "section-settings";
const hide = "Hidden on this screen (its text is kept)";
const name = "Name in the outline", appear = "Parts appear", gap = "Gap between parts";
const fill = "Button fills while it waits; a tap skips the wait";
const textPart: Part = { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Keep <this> text" } };
const next: Part = { type: "ContinueButton", question_id: "next", props: { label: "Continue to details" } };
const second: Part = { ...next, question_id: "other" };
const choice: Part = { type: "TwoButtonYesNo", question_id: "insured", internal_field: "insured", answer_type: "boolean" };
const visual: DynamicComponentNode = { type: "Visual", question_id: "progress" };
const makeSection = (components: DynamicComponentNode[], fields: Partial<Section> = {}): Section =>
  ({ content: { components }, continue_mode: "button", ...fields });

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function field(document: MiniDocument, entry: string, label: string) {
  const id = CATALOGUE.find(e => e.id === entry)!.controls.find(c => c.label === label)!.id;
  const row = document.querySelector(`[data-insp-control="${id}"]`);
  if (!row) throw new Error(`Missing ${id}`);
  return row;
}

function open(record: Section, node?: Part) {
  const group = dynInspectorGroups().find(item => item.key === "continue_timing")!;
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [outline, settings] }));
  const registry: Record<string, unknown> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: registry, group(key: string, value: unknown) { registry[key] = value; } } };
  const client: Client = runInNewContext(group.script + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
    document, window, setContinueMode: (mode: string) => { record.continue_mode = mode; },
    sectionAutoAdvanceEligibility: () => autoAdvanceEligibility(record.content.components.filter(
      (p): p is Part => Object.hasOwn(COMPONENT_CATALOG, p.type) && typeof p.question_id === "string")),
  });
  client.studio = { state: () => record };
  const entry = node ? outline : settings;
  client.populate(entry, node ?? record, { owner: node ? "part" : "section" });
  const row = (label: string) => field(document, entry, label);
  const input = (label: string) => row(label).querySelector("[data-insp-input]")!;
  function edit(label: string, value: string | boolean) {
    const control = input(label);
    if (typeof value === "boolean") control.checked = value;
    else control.value = value;
    control.fire("input");
    control.fire("change");
  }
  function pick(label: string, option: string) {
    row(label).querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === option)!.click();
  }
  return { client, row, input, edit, pick };
}

it("binds every drawn row exactly once, including the section provider fields", () => {
  expect(spec.pending).toEqual([]);
  const claims = Object.entries(spec.bindings).flatMap(([id, b]) => b.kind === "widget" ? b.covers : [id]);
  expect(claims.sort()).toEqual(allControlsOf(spec.entries).sort());
});

describe("Outline", () => {
  it("trims, clears and hides a part without editing its visitor text or identifiers", () => {
    const section = makeSection([textPart, next]);
    const ui = open(section, textPart);
    expect(ui.client.collect(textPart)).toEqual({ record: textPart, changed: false });
    ui.edit(name, "  Editor title  ");
    ui.edit(hide, true);
    const changed = ui.client.collect(textPart).record;
    expect(changed).toEqual({ ...textPart, props: { ...textPart.props, dyn: { name: "Editor title", hidden: true } } });
    expect(validateSectionContent({ components: [changed, next] }).errors).toEqual([]);
    const reopened = open(makeSection([changed, next]), changed);
    expect(reopened.input(hide).checked).toBe(true);
    reopened.edit(name, " ");
    expect(reopened.client.collect(changed).record.props).toEqual({ ...textPart.props, dyn: { hidden: true } });
  });

  it("refuses hiding the last Continue, including its parent or a screen with hidden and non-Continue buttons", () => {
    const group: Part = { type: "Stack", question_id: "actions", children: [next] };
    const alreadyHidden: Part = { ...second, props: { dyn: { hidden: true } } };
    const link: Part = { ...second, question_id: "link", props: { dyn: { button_action: { do: "link" } } } };
    const section = makeSection([group, alreadyHidden, link]);
    for (const target of [next, group]) {
      const ui = open(section, target);
      ui.edit(hide, true);
      expect(ui.row(hide).querySelector('[role="alert"]')?.textContent).toMatch(/only Continue button/);
      expect(ui.row(hide).querySelector('[role="alert"]')?.hidden).toBe(false);
      expect(ui.input(hide).checked).toBe(false);
      expect(ui.client.collect(target)).toEqual({ record: target, changed: false });
    }
  });

  it.each([
    ["another Continue", makeSection([next, { type: "Stack", question_id: "more_actions", children: [second] }]), true],
    ["last answer", makeSection([choice, next], { continue_mode: "auto_advance" }), true],
    ["no answer to advance on", makeSection([next], { continue_mode: "auto_advance" }), false],
    ["timer", makeSection([next], { continue_timing: { mode: "timer", seconds: 2 } }), true],
    ["nested answer gate", makeSection([next], { continue_timing: { mode: "timer", seconds: 2 }, dyn: { continue_timing: { mode: "valid_answers" } } }), false],
    ["picked visual", makeSection([visual, next], { continue_timing: { mode: "visual", part: "progress" } }), true],
    ["missing visual", makeSection([next], { continue_timing: { mode: "visual", part: "progress" } }), false],
    ["visual unlock", makeSection([next], { continue_timing: { mode: "visual", after: "unlock" } }), false],
    ["valid answers unlock", makeSection([next], { continue_timing: { mode: "valid_answers" } }), false],
  ] as const)("uses the screen's actual advance setting (%s)", (_label, section, allowed) => {
    const ui = open(section, next);
    ui.edit(hide, true);
    expect(ui.client.collect(next).changed).toBe(allowed);
  });
});

describe("Section settings", () => {
  it("saves a complete reveal group and removes it when All at once is chosen", () => {
    const section = makeSection([textPart, next], { dyn: { other: { keep: 1 } } });
    const ui = open(section);
    // INT-M18b ruling: int/order's section-reveal binding keeps the gap row drawn; its choice is off until One after another.
    expect(ui.row(gap).hidden).toBe(false);
    expect(ui.row(gap).querySelector("select")!.disabled).toBe(true);
    expect(ui.client.collect(section)).toEqual({ record: section, changed: false });
    ui.pick(appear, "One after another");
    expect(ui.row(gap).querySelector("select")!.disabled).toBe(false);
    expect(ui.input(gap).value).toBe("0.4");
    expect(ui.client.collect(section).record.dyn?.reveal).toEqual({ reveal: "one_by_one" });
    // INT-M18b ruling: the binding's gap is a choice list (1.2 s is not one of its choices).
    const gapChoice = ui.row(gap).querySelector("select")!;
    gapChoice.value = "1.5";
    gapChoice.fire("change");
    const saved = ui.client.collect(section).record;
    expect(saved.dyn).toEqual({ ...section.dyn, reveal: { reveal: "one_by_one", gap_s: 1.5 } });
    const validator = dynSectionFields().find(field => field.key === "reveal")!;
    expect(validator.validate(saved.dyn!.reveal)).toEqual([]);
    const reopened = open(saved);
    expect(reopened.row(gap).querySelector("select")!.value).toBe("1.5");
    reopened.pick(appear, "All at once");
    expect(reopened.client.collect(saved).record).toEqual(section);
  });

  it("keeps a custom gap and colour while changing one of the 14 theme roles", () => {
    const section = makeSection([textPart, next], { dyn: { reveal: { reveal: "one_by_one", gap_s: 0.45 } },
      design_overrides: { palette: { text_primary: "#123456" }, columnsDefault: 2 } });
    const ui = open(section);
    expect(ui.input(gap).querySelector("[data-insp-custom-kept]")!.textContent).toBe("Custom (kept)");
    const roles = ui.row("Section colours").querySelectorAll("[data-screen-role]");
    expect(roles.map(el => el.getAttribute("data-screen-role")).sort()).toEqual([...FUNNEL_TOKEN_ROLES].sort());
    expect(ui.row("Section colours").querySelector("summary")!.textContent).toBe("All 14 colours");
    expect(roles.find(el => el.getAttribute("data-screen-role") === "text_primary")!.value).toBe("#123456");
    expect(ui.client.collect(section).changed).toBe(false);
    ui.pick(appear, "One after another");
    roles[0]!.value = "accent";
    roles[0]!.fire("change");
    expect(ui.client.collect(section).record).toEqual({ ...section, design_overrides: {
      ...section.design_overrides, palette: { text_primary: "#123456", brand_primary: "accent" },
    } });
  });

  it("A2 reopens a custom section colour and leaves the remaining roles alone", () => {
    const section = makeSection([textPart, next], { design_overrides: { palette: { text_primary: "#123456" } } });
    const ui = open(section);
    const cell = ui.row("Section colours").querySelector('[data-screen-role="brand_primary"]')!.parentNode!;
    const toggle = cell.querySelector('[aria-expanded="false"]')!;
    expect(toggle.textContent).toBe("Off theme");
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(ui.client.collect(section).changed).toBe(false);
    const code = cell.querySelector("[data-insp-hex]")!;
    code.value = "#005CAB";
    code.fire("change");
    const saved = ui.client.collect(section).record;
    expect(saved).toEqual({ ...section, design_overrides: { palette: { text_primary: "#123456", brand_primary: "#005cab" } } });
    const reopened = open(saved);
    const role = reopened.row("Section colours").querySelector('[data-screen-role="brand_primary"]')!;
    expect(role.parentNode!.querySelector("[data-insp-hex]")!.value).toBe("#005CAB");
    expect(reopened.client.collect(saved).changed).toBe(false);
  });

  it("drives the native timer from both catalogue rows and preserves an implicit fill", () => {
    const section = makeSection([next], { continue_timing: { mode: "timer", seconds: 7 } });
    const ui = open(section);
    expect(ui.input(fill).checked).toBe(true);
    ui.edit("Move on after", "2.5");
    expect(ui.client.collect(section).record.continue_timing).toEqual({ mode: "timer", seconds: 2.5 });
    ui.edit(fill, false);
    expect(ui.client.collect(section).record.continue_timing).toEqual({ mode: "timer", seconds: 2.5, fill: false });
  });

  it("shows Custom (kept) for a stored timing outside the panel's choices until the operator selects On tap", () => {
    const section = makeSection([next], { continue_timing: { mode: "valid_answers" } });
    const ui = open(section);
    const when = ui.row("When to move on");
    expect(when.querySelector("[data-insp-custom-kept]")!.hidden).toBe(false);
    expect(ui.client.collect(section)).toEqual({ record: section, changed: false });
    const tap = when.querySelector('[data-l4="move-on"][value="tap"]')!;
    tap.checked = true;
    tap.fire("change");
    expect(ui.client.collect(section).record).toEqual(makeSection([next]));
  });

  it("keeps the chosen visual and its waiting style when changing its finish action", () => {
    const timing = { mode: "visual", part: "chart", until: "dimmed" };
    const section = makeSection([next], { continue_timing: timing });
    const ui = open(section);
    expect(ui.row("When the visual finishes").hidden).toBe(false);
    ui.pick("When the visual finishes", "Turn on Continue");
    expect(ui.client.collect(section).record.continue_timing).toEqual({ ...timing, after: "unlock" });
  });
});

it("shows an escaped, dimmed edit-canvas placeholder and keeps it off visitor and preview pages", () => {
  const part = { ...textPart, props: { ...textPart.props, dyn: { hidden: true } } };
  const group: Part = { type: "Stack", question_id: "box", props: { dyn: { hidden: true } }, children: [next] };
  const content = { components: [part, group] };
  const design = getFunnelDesign("default");
  const canvas = miniDocument(studioCanvasDocument(content, design, { headline_text: "", subheadline_text: null, studio_hidden_buttons: true }));
  const placeholders = canvas.querySelectorAll("[data-lg-studio-hidden]");
  expect(placeholders.map(el => el.getAttribute("data-question-id"))).toEqual(["intro", "box"]);
  expect(placeholders[0]!.textContent).toContain("Hidden on this screen");
  expect(placeholders[0]!.textContent).toContain("Keep <this> text");
  expect(placeholders[0]!.getAttribute("style")).toContain("opacity:");
  expect(canvas.querySelector('[data-question-id="next"]')).toBeNull();
  expect(renderSectionComponents(content.components, design)).not.toContain("Hidden on this screen");
  expect(studioCanvasDocument(content, design)).not.toContain("Keep &lt;this");
});

it("opens the shipped panels without writing, then saves each Studio edit to its own record", async () => {
  const db = createDb();
  try {
    const inserted = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Contact", headline_text: "Details", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [textPart, next] },
    });
    expect(inserted.status).toBe(201);
    const id = inserted.json.public_id as string;
    const path = "/api/admin/leadgen/sections/" + id;
    const quote = await call(db, "POST", "/api/admin/leadgen/quotes", {
      quote_name: "Quote with two names", activity: "quote_funnel", verticals: ["finance"],
    });
    expect(quote.status).toBe(201);
    const funnels = quote.json.funnels as { variants: { public_id: string }[] }[];
    const variant = funnels[0]!.variants[0]!.public_id;
    const pages = [{ name: "Original screen", slots: [{ kind: "fixed", section_id: id }] }];
    expect((await call(db, "PUT", "/api/admin/leadgen/variants/" + variant, { pages })).status).toBe(200);
    const route = "/admin/leadgen/sections/" + id + "/edit?inspector=2&quote_id=" + quote.json.public_id;
    const document = miniDocument(await page(db, route));
    const root = document.querySelector("[data-insp-root]")!;
    for (const panel of root.querySelectorAll("[data-insp-entry]")) {
      if (![outline, settings].includes(panel.getAttribute("data-insp-entry")!)) root.removeChild(panel);
      else Object.assign(panel, { insertBefore(node: MiniNode, before: MiniNode | null) {
        if (!before) return panel.appendChild(node);
        node.parentNode?.removeChild(node);
        panel.childNodes.splice(panel.childNodes.indexOf(before), 0, node);
        node.parentNode = panel;
        return node;
      } });
    }
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("(function () {\n  var dataEl ="), end = script.indexOf("  // --- first paint", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const bindings = env(db);
    const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
    // FULL-X11: the page's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
    const chunk = await servedWidgetChunk(document, bindings);
    const ui = runInNewContext(chunk + "\n;" + script.slice(start, end) +
      "mountStudioModule('outline'); return { client: inspectorApi, submit: submitInspectorSection }; }());", {
      document, fetch, URL, URLSearchParams, crypto, TextEncoder, setTimeout() {}, clearTimeout() {},
      window: { document, location: new URL("https://studio.test" + route), addEventListener() {} },
    }) as { client: Client; submit(url: string, init: RequestInit): Promise<Response> };
    const subject = ui.client.studio.state().content.components[0]!;
    const save = () => ui.submit(path, { method: "PATCH", headers: { "Content-Type": "application/json" } });
    const writes = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
    const count = db.prepare("SELECT total_changes() AS writes");
    const before = count.get();
    for (const [entry, trigger] of [[outline, "data-outline-settings"], [settings, "data-outline-current-section"]]) {
      document.querySelector(`[${trigger}]`)!.click();
      expect(root.querySelector(`[data-insp-entry="${entry}"]`)!.hidden).toBe(false);
      expect(ui.client.collectOwners()).toEqual([]);
      expect(ui.client.collect(subject).changed).toBe(false);
    }
    expect((await save()).status).toBe(200);
    expect(writes()).toEqual([]);
    expect(count.get()).toEqual(before);
    await markNewerEngine(db); // CR-S2-6: showing answers one by one (section dyn) is a newer-engine feature; the panels above opened on a classic funnel
    field(document, settings, appear).querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === "One after another")!.click();
    const columns = field(document, settings, "Answers per row on this section").querySelector("select")!;
    columns.value = "3"; columns.fire("change");
    const answerGap = field(document, settings, "Gap between answers on this section").querySelector("select")!;
    answerGap.value = "l"; answerGap.fire("change");
    expect(ui.client.collectOwners().map(change => (change as { owner: string }).owner)).toEqual(["section"]);
    // INT-M19 gate fix: the section settings panel edits the registered section record, and the
    // real Save button sends exactly the changed section fields (a lost edit sent nothing).
    const saveButton = document.getElementById("lg-section-save")! as MiniNode & { disabled: boolean };
    const writesBeforeSave = writes().length;
    saveButton.click();
    await vi.waitFor(() => expect(writes()).toHaveLength(writesBeforeSave + 1));
    await vi.waitFor(() => expect(saveButton.disabled).toBe(false));
    expect([writes().at(-1)![1].method, writes().at(-1)![0]]).toEqual(["PATCH", path]);
    expect(JSON.parse(String(writes().at(-1)![1].body))).toEqual({
      dyn: { reveal: { reveal: "one_by_one" } }, design_overrides: { columnsDefault: 3, gapDefault: "l" },
    });
    expect(db.prepare("SELECT dyn_json, design_overrides_json FROM leadgen_sections WHERE public_id = ?").get(id)).toEqual({
      dyn_json: '{"reveal":{"reveal":"one_by_one"}}', design_overrides_json: '{"columnsDefault":3,"gapDefault":"l"}',
    });
    expect(ui.client.collectOwners()).toEqual([]);
    const screenRow = (label: string) => document.querySelectorAll('[data-outline-row="screen"]').find(el => el.textContent === label);
    // Layers lists only the open section (D-02); the funnel's screens open from the top bar's ⋯ until they move to Quote › Screens.
    expect(screenRow("Original screen")).toBeUndefined();
    const entry = document.querySelectorAll("button").find(button => button.textContent === "Funnel screens");
    expect(entry, "Funnel screens in the top bar's ⋯").toBeTruthy();
    entry!.click();
    (entry as { onclick?: () => void }).onclick?.(); // the small test page runs listeners only; a browser runs onclick too
    await vi.waitFor(() => expect(screenRow("Original screen")).toBeDefined());
    screenRow("Original screen")!.click();
    document.querySelector("[data-outline-settings]")!.click();
    const pageName = field(document, outline, "Screen name").querySelector("input")!;
    expect(pageName.value).toBe("Original screen");
    pageName.value = "Renamed screen";
    pageName.fire("keydown", { key: "Enter" });
    await vi.waitFor(() => expect(screenRow("Renamed screen")).toBeDefined());
    const [variantPath, request] = writes().at(-1)!;
    expect([request.method, variantPath]).toEqual(["PUT", "/api/admin/leadgen/variants/" + variant]);
    expect(new Headers(request.headers).get("If-Match")).toBeTruthy();
    expect(db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id = ?").get(id)).toEqual({ section_name: "Contact" });
    document.querySelector('[data-outline-qid="intro"]')!.click();
    document.querySelector("[data-outline-settings]")!.click();
    const toggle = field(document, outline, hide).querySelector("input")!;
    const part = () => ui.client.studio.state().content.components[0]!;
    const writesBeforePart = writes().length;
    toggle.checked = true;
    toggle.fire("input");
    expect(part().props?.dyn).toEqual({ hidden: true });
    toggle.checked = false;
    toggle.fire("input");
    expect(part()).toEqual(textPart);
    const partName = field(document, outline, name).querySelector("input")!;
    partName.value = "Intro for editors";
    partName.fire("input");
    await vi.waitFor(() => expect(document.querySelector('[data-outline-qid="intro"] [data-outline-row="part"]')!.textContent).toBe("Text Intro for editors")); // plain name, then the typed name in place of the first words
    expect(writes()).toHaveLength(writesBeforePart);
    expect((await save()).status).toBe(200);
    const partPatch = JSON.parse(String(writes().at(-1)![1].body));
    expect(Object.keys(partPatch)).toEqual(["content_json"]);
    expect(JSON.parse(partPatch.content_json).components).toEqual([
      { ...textPart, props: { ...textPart.props, dyn: { name: "Intro for editors" } } }, next,
    ]);
  } finally { db.close(); }
}, 15_000);
