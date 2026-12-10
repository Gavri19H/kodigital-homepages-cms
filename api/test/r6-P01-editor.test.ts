import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { studioSectionBootstrap } from "../src/admin/leadgen/inspector/studio-records";
import { part as choice } from "../src/admin/leadgen/inspector/spec/questions/part-choice";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

type Row = Partial<StudioSectionView> & { id: number; public_id: string; content_json: string };
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: Row[] = JSON.parse(readFileSync(existsSync(snapshot) ? snapshot : fixture, "utf8"));
const parts = [
  [5, "ButtonAnswerGroup", "part-choice"],
  [6, "IconCardAnswerGrid", "part-choice"],
  [22, "ImageCardAnswerGrid", "part-picture-answers"],
] as const;
type Part = (typeof parts)[number];

function studio([id, type, entry]: Part, prepare: (node: LeadgenComponentNode) => void, quoteId: number | null = null) {
  const row = rows.find(row => row.id === id)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const node = content.components.find(node => node.type === type)!;
  prepare(node);
  const original = JSON.stringify(content);
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Choice", status: "draft",
    activity: row.activity ?? "", vertical: row.vertical ?? "", headline_text: row.headline_text ?? "Choose",
    subheadline_text: row.subheadline_text ?? null, continue_mode: row.continue_mode ?? "button",
    address_validation_enabled: false, content,
  };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
      required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
    { sectionPublicId: row.public_id, live: false, quoteId });
  } finally { spy.mockRestore(); }
  const data = JSON.stringify({ ...view, ...studioSectionBootstrap({ public_id: row.public_id }) }).replaceAll("<", "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const search = "?inspector=2" + (quoteId === null ? "" : "&quote_id=" + quoteId);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(stop).toBeGreaterThan(0);
  const ui = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return {select: selectComponent, collect: collectSection}; }());`, {
    document, window: { location: { search, href: "https://studio.test/" + search }, addEventListener() {} },
    fetch: async () => Response.json({}), URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
  }) as { select(qid: string): void; collect(): { content_json: string } };
  ui.select(node.question_id);
  expect(ui.collect().content_json).toBe(original);
  return {
    content, node, get: () => JSON.parse(ui.collect().content_json) as LeadgenSectionContent,
    field: (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!,
  };
}

it.each(parts)("shows the stored answer colour on section %i and only replaces its role or saved custom colour", (id, type, entry) => {
  for (const colour of [{ text_color_role: "brand_primary" }, { text_color_hex: "#123456" }]) {
    const ui = studio([id, type, entry] as Part, node => {
      node.props = { ...node.props, choice_text: { ...colour, emphasis: "strong" } };
    });
    const field = ui.field("style/more-style/answer-text-colour");
    expect(field.hasAttribute("data-insp-pending")).toBe(false);
    const input = field.querySelector("select[data-insp-input]")!;
    expect(input.value).toBe(colour.text_color_role ?? "Custom (kept)");
    input.value = "text_primary";
    input.fire("change");
    ui.node.props!.choice_text = { text_color_role: "text_primary", emphasis: "strong" };
    expect(ui.get()).toEqual(ui.content);
    expect(validateSectionContent(ui.content).errors).toEqual([]);
    ui.node.props!.choice_text = { text_color_role: "invalid-role" };
    expect(validateSectionContent(ui.content).errors.length).toBeGreaterThan(0);
  }
});

it.each(parts)("can show the question again on section %i when Hide is its only layout override", (id, type, entry) => {
  const ui = studio([id, type, entry] as Part, node => {
    node.props = { ...node.props, dyn: { choice_look: { label: "hidden" } } };
  });
  const field = ui.field("style/question-label-on-the-page");
  expect(field.hasAttribute("data-insp-pending")).toBe(false);
  expect(field.querySelector('[data-insp-option="Hide"]')!.getAttribute("aria-pressed")).toBe("true");
  field.querySelector('[data-insp-option="Show above the answers"]')!.click();
  const saved = ui.get();
  const updated = saved.components.find(node => node.question_id === ui.node.question_id)!;
  expect((updated.props?.dyn as Record<string, unknown> | undefined)?.choice_look).toBeUndefined();
  expect(validateSectionContent(saved).errors).toEqual([]);
  expect(saved.components.filter(node => node !== updated)).toEqual(ui.content.components.filter(node => node !== ui.node));
});

it.each(parts.slice(0, 2))("enables Other on section %i and seeds a valid editable answer without rewriting main answers", (id, type, entry) => {
  const ui = studio([id, type, entry] as Part, node => { if (node.props) delete node.props.other; });
  const field = ui.field("content/add-an-other-answer-that-opens-a-longer-list");
  expect(field.hasAttribute("data-insp-pending")).toBe(false);
  const box = field.querySelector('input[type="checkbox"]')!;
  expect(box.checked).toBe(false);
  box.checked = true;
  box.fire("change");
  const choices = [{ label: "Other option", value: "other_option", analytics_id: "other_option" }];
  ui.node.props = { ...ui.node.props, other: { enabled: true, choices } };
  expect(ui.get()).toEqual(ui.content);
  const row = ui.field("content/other-list-1-50-answers");
  expect(row.querySelector('[data-other-field="label"]')!.value).toBe("Other option");
  expect(validateSectionContent(ui.content).errors).toEqual([]);
});

it("opens the section's offer mapping from either editor entry point without changing the answer", () => {
  const suffix = "action/where-the-answer-goes";
  for (const quoteId of [null, 1]) {
    const ui = studio(parts[0], () => {}, quoteId);
    const field = ui.field(suffix);
    expect(field.querySelector("[data-studio-inspector-mapping]")).toBeTruthy();
    expect(choice.bindings["part-choice/" + suffix]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"] });
    expect(ui.get()).toEqual(ui.content);
  }
});

it("applies Picture on the right to a saved picture grid and clears only the list-specific circle side", () => {
  const ui = studio(parts[2], node => {
    node.props = { ...node.props, dyn: { choice_look: { look: "list_circles", circle_side: "right", phone_cols: 2 } } };
  });
  const field = ui.field("style/look");
  const right = field.querySelector('[data-insp-option="Picture on the right"]')!;
  expect(right).toBeTruthy();
  expect(right.hasAttribute("disabled")).toBe(false);
  right.click();
  ui.node.props!.dyn = { choice_look: { look: "picture_right", phone_cols: 2 } };
  expect(ui.get()).toEqual(ui.content);
  expect(validateSectionContent(ui.content).errors).toEqual([]);
  const reloaded = studio(parts[2], node => { node.props = ui.node.props; });
  expect(reloaded.field("style/look").querySelector('[data-insp-option="Picture on the right"]')!.getAttribute("aria-pressed")).toBe("true");
});
