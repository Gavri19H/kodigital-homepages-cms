import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { evaluateComponents, conditionMet } from "../src/public/leadgen/runtime/dependencies";
import { miniDocument, miniWindow, MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());
function walk17() {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
  const row = rows.find((r: {id: number}) => r.id === 79);
  return { ...row, content: JSON.parse(row.content_json), address_validation_enabled: !!row.address_validation_enabled };
}

function palette() {
  const view = walk17();
  const page = miniDocument(renderSectionStudio(view, { status: "ok", publishable: true, required_missing_total: 0,
    required_mapped_total: 0, required_fields_total: 0 }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: 16 }));
  const document = miniDocument('<html><body><div id="lg-section-editor"></div><script type="application/json" id="lg-section-data">' +
    JSON.stringify(view) + '</script><div class="studio-preview-surface"><iframe class="studio-preview-canvas"></iframe></div>' +
    '<div data-studio-canvas><iframe id="lg-studio-canvas-frame"></iframe></div></body></html>');
  const get = (s: string) => document.querySelector(s)!;
  // T230 initializes both Maps notices when the inspector boots.
  for (const selector of ["[data-studio-maps-banner]", "[data-studio-maps-job-risk-banner]",
    '[data-studio-module="add-part"]', '[data-studio-module="outline"]', '[data-studio-library]',
    '#lg-component-seeds', '#lg-studio-meta', '[data-studio-act="undo"]', '[data-studio-act="redo"]']) {
    get("#lg-section-editor").appendChild(page.querySelector(selector)!);
  }
  const fetch = async () => Response.json({ live_funnels: 1, items: [], funnels: [] });
  const { studio } = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__", {
    ...miniWindow(), document, window: { ...miniWindow(), document, location: {search: "?inspector=2"}, fetch },
    fetch, crypto, URLSearchParams, TextEncoder, setTimeout() {}, clearTimeout() {},
  });
  function drag(id: string, onto: MiniNode, clientY: number) {
    const tile = get('[data-part-group] [data-part-id="' + id + '"]');
    const dataTransfer = { effectAllowed: "", setData: vi.fn(), getData: () => "" };
    const event = { dataTransfer, clientY, defaultPrevented: false };
    tile.fire("pointerdown");
    expect(tile.fire("dragstart", event).defaultPrevented).toBe(false);
    expect(onto.fire("dragover", event).defaultPrevented).toBe(true);
    expect(onto.fire("drop", event).defaultPrevented).toBe(true);
    tile.fire("dragend");
  }
  const components = () => studio.state().content.components as Part[];
  return { get, drag, components, studio, document };
}

it.each([".studio-preview-canvas", "#lg-studio-canvas-frame"])("X4 A4 drops from the palette into %s after a frame reload", selector => {
  const { get, drag, components } = palette();
  const doc = miniDocument("<body>" + renderSectionComponents(components(), getFunnelDesign()) + "</body>");
  const frame = get(selector);
  Object.assign(frame, { contentDocument: doc });
  frame.fire("load");
  const card = components().find(node => node.type === "CardPanel")!;
  const old = card.children!.slice();
  drag("part-text", doc.querySelector('[data-question-id="' + card.question_id + '"]')!, 10);
  expect(card.children).toEqual([...old, expect.objectContaining({ type: "TextBlock" })]);
  expect(validateSectionContent({ components: components() }).errors).toEqual([]);
});

it("X4 A4 drops a Card once in Outline, asks on drop, and distinguishes the two panels", async () => {
  const { get, drag, components, document, studio } = palette();
  const date = components().find(node => node.type === "DateQuestion")!;
  const target = () => get('[data-outline-qid="' + date.question_id + '"]');
  const before = structuredClone(components());
  for (const action of ["cancel", "accept"]) {
    drag("part-card", target(), 2);
    const modal = await vi.waitFor(() => {
      const dialog = document.querySelector("dialog.studio-confirm[open]");
      expect(dialog).not.toBeNull();
      return dialog!;
    });
    expect(modal.textContent).toContain("Live in 1 funnel.");
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
    expect(components()).toEqual(before);
    const buttons = modal.querySelectorAll("button");
    expect(buttons.map(b => b.textContent).sort()).toEqual(["Add card", "Cancel"]);
    buttons.find(b => b.textContent === (action === "cancel" ? "Cancel" : "Add card"))!.click();
    await Promise.resolve();
    expect(modal.parentNode).toBeNull();
    if (action === "cancel") expect(components()).toEqual(before);
  }
  const card = components()[before.findIndex(node => node.type === "DateQuestion")]!;
  expect(card.type).toBe("CardPanel");
  expect(components()).toHaveLength(before.length + 1);
  studio.select(date.question_id);
  const options = get("[data-outline-move-into]").textContent;
  expect(options).toContain("less than 6 weeks");
  drag("part-text", get('[data-outline-qid="' + card.question_id + '"]'), 10);
  expect(card.children!.at(-1)?.type).toBe("TextBlock");
});

it("X4 A4 Play keeps the Walk 17 date input and evaluates the nested default and warning after Yes", async () => {
  const view = walk17();
  const [title, subtitle, choice, date, button, sentence, warning] = view.content.components;
  date.props.dyn = { date_look: { default_weeks: 12 } };
  const panel = { type: "CardPanel", question_id: "q_target_panel", conditional: date.conditional, children: [date, sentence] };
  view.content.components = [title, subtitle, choice, panel, button, warning];
  const db = createDb();
  try {
    const result = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
      content_json: JSON.stringify(view.content), section_public_id: view.public_id, continue_mode: view.continue_mode,
      runtime: true, play_screen: true, viewport: "mobile", sim: { answers: { prior: "sample" } },
    });
    expect(result.status, JSON.stringify(result.json).slice(0, 150)).toBe(200);
    expect(result.json.dependencies).toHaveProperty("blocking_question_ids");
    const html = (result.json.preview as { events_html: string }).events_html;
    const doc = miniDocument(html);
    const root = doc.querySelector("[data-lg-section]")!;
    const config = JSON.parse(doc.getElementById("lg-config")!.textContent);
    const section = config.sections[0];
    expect(root.querySelector('input[type="date"]')).not.toBeNull();
    const projectedDate = section.components.find((p: Part) => p.question_id === date.question_id);
    expect(projectedDate.dyn.date_look.default_weeks).toBe(12);
    const dateInWeeks = (weeks: number) => {
      const today = new Date();
      today.setUTCDate(today.getUTCDate() + weeks * 7);
      return today.toISOString().slice(0, 10);
    };
    expect(projectedDate.default_answer.value).toBe(dateInWeeks(12));
    // Use Walk's real days_between / 7 calculation and the compiled visitor answer resolver.
    const settings = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json", import.meta.url), "utf8"));
    const variables = settings.find((r: { quote_id: number; area: string }) => r.quote_id === 16 && r.area === "variables");
    const calc = JSON.parse(variables.json).calcs.find((row: { id: string }) => row.id === "c7");
    config.dyn = { quote: { variables: { calcs: [{ id: calc.id, tree: calc.tree }] } } };
    for (const el of root.all()) Object.assign(el, { dataset: {} });
    const window = new EventTarget();
    const runtime = runInNewContext([LG_DYN_ENGINE_JS, LG_DYN_PACKS.l1!.js, LG_DYN_PACKS["l1-calc"]!.js, "window.__LG_DYN__"].join("\n;"), {
      // Boot the packs explicitly against Play's section without auto-starting the entire shell.
      window, document: miniDocument("<html><body></body></html>"), Date, CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode,
      queueMicrotask, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    });
    const answers = { targetDateChoice: "", targetDate: projectedDate.default_answer.value };
    runtime.c("boot", { config, current: () => 0, answers: () => answers, sectionEl: () => root });
    vi.stubGlobal("window", window);
    const render = "../src/public/leadgen/runtime/render";
    const { applyComponentVisibility } = await import(/* @vite-ignore */ render);
    vi.stubGlobal("__LG_DYN__", true);
    for (const [pick, weeks, showDate, showText, showWarning, canContinue] of [
      ["yes", 12, true, true, false, true], ["yes", 3, true, false, true, false], ["no", 3, false, false, false, true],
    ] as const) {
      answers.targetDateChoice = pick;
      answers.targetDate = weeks === 12 ? projectedDate.default_answer.value : dateInWeeks(weeks);
      expect(runtime.c("ruleValue", "dyn:l1:calc_c7")).toBe(weeks);
      applyComponentVisibility(root, evaluateComponents(section.components, answers).components);
      for (const [node, expected] of [[date, showDate], [sentence, showText], [warning, showWarning]] as const) {
        const part = root.querySelector('[data-question-id="' + node.question_id + '"]')!;
        expect(!part.closest("[hidden]"), node.question_id).toBe(expected);
      }
      expect(conditionMet(section.continue_visible_when, answers)).toBe(canContinue);
    }
  } finally { db.close(); }
});

it("Y2 Walk 17 Play hides the abandoned Card even with no picture, pin or frame in the draft", async () => {
  const { previewRequestBody } = await import("../src/admin/leadgen/studio/preview");
  const view = walk17();
  const [title, subtitle, choice, date, button, sentence, warning] = view.content.components;
  view.content.components = [title, subtitle, choice,
    { type: "CardPanel", question_id: "date_card", children: [date, sentence] },
    { type: "CardPanel", question_id: "empty_card", children: [] }, button, warning];
  const body = previewRequestBody({ content: view.content, viewport: "mobile", funnelPublicId: null });
  const db = createDb();
  try {
    const result = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
      ...body, section_public_id: view.public_id, continue_mode: view.continue_mode,
      runtime: true, play_screen: true, studio_play: true,
    });
    expect(result.status).toBe(200);
    const html = (result.json.preview as { events_html: string }).events_html;
    expect(html).toContain(".lg-card-panel:empty{display:none");
    const doc = miniDocument(html);
    expect(doc.querySelector('[data-question-id="empty_card"]')?.childNodes).toHaveLength(0);
    expect(doc.querySelector('[data-question-id="date_card"] input[type="date"]')).not.toBeNull();
    expect(doc.querySelector('[data-question-id="' + warning.question_id + '"]')?.textContent).toContain("less than 6 weeks");
  } finally { db.close(); }
});

it("X4 A9 A12 A17 Studio requests the dynamic layout for screens without a picture", async () => {
  const { previewRequestBody } = await import("../src/admin/leadgen/studio/preview");
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
  const content = (id: number) => JSON.parse(fixture.find((row: { id: number }) => row.id === id).content_json);
  const walk06 = content(95);
  const button = walk06.components.at(-1);
  button.props.dyn.stick = { to: "bottom" };
  button.props.dyn.button_look = { inset_px: 20, bottom_px: 16 };
  const row = { components: content(109).components.filter((node: Part) => node.type === "ContinueButton").slice(0, 2) };
  row.components.forEach((node: Part) => { node.layout = { row: "stores", mobile: "keep" }; });
  const db = createDb();
  try {
    for (const [model, designOverrides, marker] of [
      [walk06, {}, "--lg-pin-inset:20px"], [content(95), { verticalAlign: "center" }, "grid-template-rows:1fr auto 1fr"],
      [row, {}, 'class="lg-el-row" data-row-cols="2" data-mobile="keep"'],
    ] as const) {
      const saved = await call(db, "POST", "/api/admin/leadgen/sections", {
        section_name: "Layout " + model.components[0].question_id, activity: "quote_funnel", vertical: "life",
        headline_text: "Ready", content_json: model, design_overrides: designOverrides,
      });
      expect(saved.status, JSON.stringify(saved.json).slice(0, 300)).toBe(201);
      const reopened = await call(db, "GET", "/api/admin/leadgen/sections/" + saved.json.public_id);
      expect(reopened.json.content_json).toEqual(model);
      const opts = { content: reopened.json.content_json, designOverrides: reopened.json.design_overrides_json,
        viewport: "mobile" as const, funnelPublicId: null };
      const body = previewRequestBody(opts);
      const result = await call(db, "POST", "/api/admin/leadgen/sections/preview",
        { ...body, runtime: true, design_overrides: opts.designOverrides, continue_mode: "button" });
      expect(result.status).toBe(200);
      const preview = result.json.preview as { html: string; events_html: string };
      for (const html of [preview.html, preview.events_html]) expect(html).toContain(marker);
    }
  } finally { db.close(); }
});
