import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const entries = {
  ButtonAnswerGroup: "part-choice", ImageCardAnswerGrid: "part-picture-answers",
  MultiChoiceCardGroup: "part-multi-select", DropdownQuestion: "part-dropdown",
} as const;
type ChoiceType = keyof typeof entries;
const otherControls: Partial<Record<ChoiceType, string>> = {
  ButtonAnswerGroup: "part-choice/content/other-list-1-50-answers",
  ImageCardAnswerGrid: "part-picture-answers/content/add-an-other-answer-that-opens-a-longer-list",
};
const realInspector = engine.renderInspectorV2;
const widget = "answers-table";
const listSelector = "[data-inspector-choices]";
const otherSelector = "[data-other-editor-block]";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
type SectionRow = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & {
  id: number; public_id: string; content_json: string; address_validation_enabled?: number;
};
const sections: SectionRow[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));

beforeAll(() => {
  // The later catalogue tasks own these bindings. Exercise the production type
  // map, and let production bindings take precedence as they land.
  const bindings: Record<string, WidgetBinding> = {};
  function bind(id: string, use: "answers" | "other", path: string) {
    bindings[id] = { kind: "widget", widget, covers: [id], config: { use }, owns: [path] };
  }
  for (const entry of Object.values(entries)) bind(entry + "/content/answers", "answers", "choices");
  for (const id of Object.values(otherControls)) bind(id, "other", "props.other");
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([
    { lane: "3", entries: Object.values(entries), pending: [], bindings }, ...specs.SPEC_FILES,
  ]);
});
afterAll(() => { vi.restoreAllMocks(); });

function copyPart(id: number, type: ChoiceType) {
  const row = sections.find(item => item.id === id)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const part = content.components.find(node => node.type === type)!;
  expect(part.type).toBe(type);
  return { row, content, part, type };
}

function authoredOther() {
  return {
    choices: [
      { style: { emphasis: "strong" }, analytics_id: "another_option", value: "another_option", label: "Another option" },
      { value: false, analytics_id: "none", label: "None of these" },
    ],
    label: "More answers ", enabled: true,
  };
}

type Client = {
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
};

function openStudio({ row, content, part, type }: ReturnType<typeof copyPart>, v2 = true) {
  const entry = entries[type];
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => realInspector(ctx, { entries: [entry] }));
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Answers", status: row.status ?? "active",
    activity: row.activity ?? "Insurance", vertical: row.vertical ?? "Car", headline_text: row.headline_text ?? "Choose",
    subheadline_text: row.subheadline_text ?? null, continue_mode: row.continue_mode ?? "button",
    address_validation_enabled: !!row.address_validation_enabled, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], v2 ? { live: true, sectionPublicId: row.public_id, quoteId: null } : undefined);
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const list = document.querySelector(listSelector)!;
  const add = document.getElementById("lg-choice-add")!;
  const other = document.querySelector(otherSelector)!;
  // Load the served island through its event wiring, then select the copied part.
  // The subsequent page startup would fetch the preview and ancillary lists.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const window = { location: { search: v2 ? "?inspector=2" : "" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void; __LG_INSPECTOR__?: Client;
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, collectSection: collectSection };
  }());`, { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn() }) as {
    select(id: string): void; selected(): LeadgenComponentNode; collectSection(): { content_json: string };
  };
  island.select(part.question_id);
  if (v2) {
    const slot = (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot="${widget}"]`)!;
    const answers = slot(entry + "/content/answers");
    expect(list.parentNode === answers && add.parentNode === answers).toBe(true);
    expect(answers.closest("[data-insp-entry]")!.hidden).toBe(false);
    if (otherControls[type]) {
      expect(other.parentNode === slot(otherControls[type])).toBe(true);
      expect(other.hidden).toBe(false);
    }
  }
  return {
    list, add, other, selected: island.selected, reselect: () => island.select(part.question_id),
    collect: () => window.__LG_INSPECTOR__!.collect(island.selected()),
    paths: () => window.__LG_INSPECTOR__!.changes().map(change => change.path),
    contentJson: () => island.collectSection().content_json,
  };
}

function edit(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
}

it("registers one legacy widget for the answer rows and the Other list", () => {
  expect(inspectorWidgets().filter(def => def.id === widget)).toEqual([{
    // contract part-multi-select/content/answers, WC-3: the multi use also owns only_this.values.
    id: widget, lane: "3", owns: ["choices", "props.other", "props.dyn.only_this"],
    source: {
      kind: "legacy-dom", selector: listSelector, populate: "renderChoiceEditor", collect: "collectChoices",
      uses: {
        answers: { roots: [listSelector, "#lg-choice-add"], populate: "renderChoiceEditor", collect: "collectChoices" },
        // T330.1 line 3: the same Other rows and missing-ID lines in the Full answers table.
        full: { roots: [listSelector, "#lg-choice-add", otherSelector], populate: "populateFullAnswers", collect: "", direct: true },
        // contract part-dropdown#N1, L3-16
        range: { roots: [listSelector, "#lg-choice-add"], populate: "populateRangeAnswers", fill: ["record", "slot"], collect: "", direct: true },
        other: { roots: [otherSelector], populate: "populateOtherEditor", collect: "collectOther" },
        // contract part-multi-select/content/answers, WC-3
        multi: {
          roots: [listSelector, "#lg-choice-add"], populate: "populateMultiAnswers", fill: ["record", "slot"],
          collect: "collectMultiAnswers", save: ["record", "slot"],
        },
      },
    },
  }]);
});

const liveParts = [
  [17, "ButtonAnswerGroup"], [22, "ImageCardAnswerGrid"], [40, "MultiChoiceCardGroup"], [17, "DropdownQuestion"],
] as const;
for (const withOther of [false, true]) {
  it.each(liveParts)(`round-trips section %i %s byte-for-byte ${withOther ? "with" : "without"} saved Other values`, (id, type) => {
    const copy = copyPart(id, type);
    if (withOther) (copy.part.props ??= {}).other = authoredOther();
    const saved = JSON.stringify(copy.part);
    const ui = openStudio(copy);
    const rows = ui.list.querySelectorAll("[data-choice-row]");
    expect(rows).toHaveLength(copy.part.choices!.length);
    for (const row of rows) {
      expect(row.querySelectorAll("[data-answer-more]")).toHaveLength(1);
      const more = row.querySelector("[data-answer-more]")!;
      expect(more.hasAttribute("open")).toBe(false);
      expect(more.querySelector("summary")!.textContent).toBe("More");
      expect(more.querySelector('[data-choice-field="label"]')).toBeNull();
      expect(more.querySelector('[data-choice-field="value"]')).toBeTruthy();
      const picker = row.querySelector("[data-emoji-picker]");
      if (picker) {
        const palette = row.querySelector(".lg-choice-emoji-palette")!;
        expect(palette.hidden).toBe(true);
        picker.click();
        expect(palette.hidden).toBe(false);
        picker.click();
        expect(palette.hidden).toBe(true);
      }
    }
    if (type === "ImageCardAnswerGrid") {
      const image = copy.part.choices![0]!.imageMediaId;
      expect(image).toMatch(/\.png$/);
      expect(ui.list.querySelector('[data-choice-field="imageMediaId"]')!.value).toBe(image);
    }
    if (otherControls[type]) expect(ui.other.querySelector("[data-other-enabled]")!.checked).toBe(withOther);
    expect(JSON.stringify(ui.selected())).toBe(saved);
    const result = ui.collect();
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(saved);
    expect(ui.paths()).toEqual([]);
    expect(ui.contentJson()).toBe(withOther ? JSON.stringify(copy.content) : copy.row.content_json);
  });
}

it.each([[17, "Construction services"], [41, "Intrusion alarms"]] as const)(
  "saves only the first answer label on copied live section %i", (id, label) => {
    const copy = copyPart(id, "ButtonAnswerGroup");
    const ui = openStudio(copy);
    const first = ui.list.querySelector("[data-choice-row]")!;
    expect(first.querySelector('[data-choice-field="value"]')!.getAttribute("data-auto")).toBe("false");
    expect(first.querySelector('[data-choice-field="analytics_id"]')!.getAttribute("data-auto")).toBe("false");
    // A value in the other slot with no input event must never enter this save.
    ui.other.querySelector("[data-other-enabled]")!.checked = true;
    edit(first.querySelector('[data-choice-field="label"]')!, label);
    copy.part.choices![0]!.label = label;
    expect(ui.collect()).toEqual({ changed: true, record: copy.part });
    expect(ui.paths()).toEqual(["choices"]);
    expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
  },
);

it("edits a stored Other label without renaming it, dropping its style or collecting the base rows", () => {
  const copy = copyPart(17, "ButtonAnswerGroup");
  const other = authoredOther();
  (copy.part.props ??= {}).other = other;
  const ui = openStudio(copy);
  ui.list.querySelector('[data-choice-field="label"]')!.value = "Uncommitted label";
  edit(ui.other.querySelector('[data-other-field="label"]')!, "Another service");
  other.choices[0]!.label = "Another service";
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["props.other"]);
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

it("uses Studio's Other toggle, including its editable starter value and explicit removal", () => {
  const copy = copyPart(17, "ButtonAnswerGroup");
  const ui = openStudio(copy);
  const enabled = ui.other.querySelector("[data-other-enabled]")!;
  enabled.checked = true;
  enabled.fire("change");
  const seed = { label: "Other option", value: "other_option", analytics_id: "other_option" };
  (copy.part.props ??= {}).other = { enabled: true, choices: [seed] };
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["props.other"]);
  edit(ui.other.querySelector('[data-other-field="label"]')!, "A different service");
  Object.assign(seed, { label: "A different service", value: "a_different_service", analytics_id: "a_different_service" });
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
  enabled.checked = false;
  enabled.fire("change");
  expect(ui.contentJson()).toBe(copy.row.content_json);
});

it("auto-slugs a new base row while retaining the saved rows", () => {
  const copy = copyPart(41, "ButtonAnswerGroup");
  const ui = openStudio(copy);
  ui.add.click();
  const added = ui.list.querySelectorAll("[data-choice-row]").at(-1)!;
  edit(added.querySelector('[data-choice-field="label"]')!, "Glass breakage");
  ui.reselect();
  const redrawn = ui.list.querySelectorAll("[data-choice-row]").at(-1)!;
  edit(redrawn.querySelector('[data-choice-field="label"]')!, "Broken glass");
  copy.part.choices!.push({ label: "Broken glass", value: "broken_glass", analytics_id: "broken_glass" });
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

it("preserves typed values, a saved calculation's key order and explicit empty fields on a label edit", () => {
  const copy = copyPart(22, "ImageCardAnswerGrid");
  Object.assign(copy.part.choices![0]!, {
    value: 0, disabled: false, subtitle: "", value_calc: { unit: "months", amount: 6, kind: "date_ago" },
  });
  const ui = openStudio(copy);
  edit(ui.list.querySelector('[data-choice-field="label"]')!, "Six months");
  copy.part.choices![0]!.label = "Six months";
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

it("keeps drawn fields cleared and applies Studio's pending-image rule", () => {
  const copy = copyPart(22, "ImageCardAnswerGrid");
  const choice = copy.part.choices![0]!;
  choice.disabled = true;
  choice.title = "Saved card title";
  const ui = openStudio(copy);
  const first = ui.list.querySelector("[data-choice-row]")!;
  const checkbox = first.querySelector("[data-choice-disabled]")!;
  checkbox.checked = false;
  checkbox.fire("change");
  edit(first.querySelector('[data-choice-field="title"]')!, "");
  edit(first.querySelector('[data-choice-field="imageMediaId"]')!, "");
  delete choice.disabled;
  delete choice.title;
  choice.imageMediaId = "__pending__";
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

it("keeps classic Studio's label-to-value and analytics follow on the same copied section", () => {
  const copy = copyPart(17, "ButtonAnswerGroup");
  const ui = openStudio(copy, false);
  edit(ui.list.querySelector('[data-choice-field="label"]')!, "Construction services");
  Object.assign(copy.part.choices![0]!, {
    label: "Construction services", value: "construction_services", analytics_id: "construction_services",
  });
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});
