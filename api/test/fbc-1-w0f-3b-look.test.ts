import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, std } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { group as buttonAction } from "../src/public/leadgen/dynamic/l4/button-action";
import { miniDocument } from "./helpers/mini-dom";

const sections = fileURLToPath(new URL(
  "../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url,
));
// local-only proof: production-copy data is not committed
const liveCopyIt = it.skipIf(!existsSync(sections) && process.env.REQUIRE_LIVE_COPY !== "1");
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; content_json: string; address_validation_enabled: number;
};
type StudioListener = (detail: { qid: string }) => void;
const choice = "part-choice/";
const look = choice + "style/look";
const pickedLook = choice + "style/picked-answer-looks";
const pickedColour = choice + "style/picked-answer-colour";
const width = choice + "style/more-style/width-in-its-row";
const iconColour = choice + "style/more-style/icon-colour";
const reportName = choice + "action/name-in-reports";
const dropdown = "part-dropdown/";
const closePopup = "part-button/action/settings-for-the-chosen-action/also-close-the-pop-up";

// The Studio's own rule sentence depends on its field/choice labels and the current headline.
// Slice its shipped functions just as the section Studio tests do.
function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf(`function ${name}(`);
  if (start < 0) throw new Error("Missing Studio function " + name);
  let depth = 0;
  for (let i = SECTION_STUDIO_SCRIPT.indexOf("{", start); i < SECTION_STUDIO_SCRIPT.length; i++) {
    if (SECTION_STUDIO_SCRIPT[i] === "{") depth++;
    if (SECTION_STUDIO_SCRIPT[i] === "}" && --depth === 0) return SECTION_STUDIO_SCRIPT.slice(start, i + 1);
  }
  throw new Error("Incomplete Studio function " + name);
}

function openSection(id: number) {
  const rows: Row[] = JSON.parse(readFileSync(sections, "utf8"));
  const row = rows.find(entry => entry.id === id);
  if (!row) throw new Error(`Missing W0/live-copy section ${id}`);
  const view: StudioSectionView = {
    ...row, content: JSON.parse(row.content_json), address_validation_enabled: Boolean(row.address_validation_enabled),
  };
  // At W0 the entry specs are pending. Supply the real standard bindings as the review did,
  // plus a picture, colour and dropdown text binding to exercise those input kinds.
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{
    ButtonAnswerGroup: "part-choice", DropdownQuestion: "part-dropdown", ContinueButton: "part-button",
  }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: ["part-choice", "part-dropdown", "part-button"], pending: [], bindings: {
      ...std("part-choice"), ...std("part-dropdown"),
      [pickedLook]: { kind: "scalar", owner: "part", path: "props.selected_marker", key: "existing:props.selected_marker",
        absentOption: "Funnel default", valueMap: [{ option: "Tick mark", stored: "mark" }, { option: "Filled", stored: "wash" }] },
      [pickedColour]: { kind: "scalar", owner: "part", path: "design_overrides.buttonBackground",
        key: "existing:design_overrides.buttonBackground", colour: "theme-role", absentOption: "Funnel default" },
      [iconColour]: { kind: "scalar", owner: "part", path: "design_overrides.iconColor", key: "existing:design_overrides.iconColor",
        colour: "theme-role", valueMap: [{ option: "Theme: Accent", stored: "accent" }, { option: "Theme: Brand", stored: "brand_primary" }] },
      [dropdown + "content/placeholder"]: { kind: "scalar", owner: "part", path: "props.placeholder", key: "existing:props.placeholder" },
      [closePopup]: { kind: "scalar", owner: "part", path: "props.dyn.button_action.close_popup",
        key: "existing:props.dyn.button_action.close_popup", absentOption: "On", valueMap: [{ option: "Off", stored: false }] },
    },
  }]);

  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
  { sectionPublicId: view.public_id, quoteId: null, live: true });
  const document = miniDocument(html);
  document.readyState = "loading";
  const display = document.querySelector("script[data-insp-display]")!;
  const window = { addEventListener() {}, confirm: () => true } as { addEventListener(): void; confirm(): boolean; __LG_INSPECTOR__: {
    studio: { selected(): LeadgenComponentNode | undefined; state(): StudioSectionView; on(event: string, fn: StudioListener): void };
    select(node: LeadgenComponentNode): void;
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  } };
  const sandbox = { window, document };
  runInNewContext(display.textContent, sandbox);
  runInNewContext(inspectorClientScript(), sandbox);
  const client = window.__LG_INSPECTOR__;
  let selected: LeadgenComponentNode | undefined;
  const events = new Map<string, StudioListener[]>();
  client.studio = {
    selected: () => selected, state: () => view,
    on(event, fn) { events.set(event, [...(events.get(event) ?? []), fn]); },
  };
  document.readyState = "interactive";
  document.root.fire("DOMContentLoaded");
  const ruleFunctions = ["trimStr", "typeMeta", "typeLabel", "isContainerType", "walkTree", "internalFieldsOf",
    "refFieldInfo", "sectionFieldLabels", "currentHeadlineText", "conditionValueLabel", "nodeRequiredWhen",
    "conditionSentence", "renderConditionSentences", "clearChildren", "updateCondValueInputs", "populateConditional"].map(studioFunction);
  const rules = runInNewContext(ruleFunctions.join("\n") + "\n({ renderConditionSentences, populateConditional })", {
    document, state: view, studioMeta: JSON.parse(document.getElementById("lg-studio-meta")!.textContent),
  }) as { renderConditionSentences(node: LeadgenComponentNode): void; populateConditional(node: LeadgenComponentNode): void };
  function select(node: LeadgenComponentNode, populateRulePickers = false) {
    selected = node;
    if (populateRulePickers) rules.populateConditional(node);
    rules.renderConditionSentences(node);
    client.select(node);
    events.get("select")?.forEach(fn => fn({ qid: node.question_id }));
  }
  const panel = (entry: string) => document.querySelector(`[data-insp-entry="${entry}"]`)!;
  const field = (control: string) => panel(control.split("/")[0]!).querySelector(`[data-insp-control="${control}"]`)!;
  const pressed = (control: string) => field(control).querySelector('[aria-pressed="true"]');
  return { view, original: row.content_json, client, document, select, panel, field, pressed };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("catalogue inspector on W0 live-copy records", () => {
  liveCopyIt("shows the Funding part's stored width, its real defaults, and empty pending controls", () => {
    const ui = openSection(12);
    const part = ui.view.content.components.find(node => node.type === "ButtonAnswerGroup")!;
    ui.select(part);
    expect(part.layout?.width).toBe("m");
    expect(ui.pressed(width)?.textContent).toBe("Medium");
    expect(ui.pressed(look)).toBeNull();
    expect(ui.pressed(pickedLook)?.getAttribute("data-insp-option")).toBe("Funnel default");
    expect(ui.field(choice + "content/advanced/part-id").querySelector("input")?.value).toBe(part.question_id);
    expect(ui.field(reportName).querySelector("input[disabled]")?.value).toBe("");
    expect(ui.field(choice + "action/show-when").querySelector("[data-insp-rule-summary]")?.textContent).toBe("Always");

    const panel = ui.panel("part-choice");
    expect(panel.textContent).not.toMatch(/Lose weight|Get firm and toned|Kayaking|main_goal/);
    for (const field of panel.querySelectorAll("[data-insp-pending]")) {
      const id = field.getAttribute("data-insp-control")!;
      expect(field.querySelector("[data-insp-pending-note]")?.textContent, id).toBe("Not available yet");
      for (const input of field.querySelectorAll("input, textarea, select, button")) {
        expect(input.hasAttribute("disabled"), id).toBe(true);
        if (input.tagName === "BUTTON") expect(input.getAttribute("aria-pressed"), id).not.toBe("true");
        else if (input.getAttribute("type") === "checkbox") expect(input.checked, id).toBe(false);
        else expect(input.value, id).toBe("");
      }
    }
    const validationMessage = ui.field(choice + "action/if-it-is-not-answered-say").querySelector("input")!;
    expect(validationMessage.getAttribute("placeholder") ?? "").not.toContain("This field is required.");
    expect(ui.field(choice + "content/answers").querySelector("tbody")?.children).toHaveLength(0);
    expect(ui.field(choice + "content/other-list-1-50-answers").querySelector("ul")?.children).toHaveLength(0);
    const pendingSwatch = ui.field(choice + "style/more-style/answer-text-colour").querySelector("[data-insp-swatch]")!;
    expect(pendingSwatch.getAttribute("style")).toBeNull();
    expect(pendingSwatch.style.backgroundColor).toBe("");
    expect(ui.field(iconColour).querySelector("[data-insp-swatch]")?.style.backgroundColor).toBe("");
    expect(ui.field(choice + "action/must-be-answered").querySelector('input[role="switch"][disabled]')).toBeTruthy();
    expect(ui.client.collect(part).changed).toBe(false);
    expect(JSON.stringify(ui.view.content)).toBe(ui.original);
  });

  liveCopyIt("renders catalogue drawings, open groups and styles for the selected picture, chip and tab", () => {
    const ui = openSection(12);
    const part = ui.view.content.components.find(node => node.type === "ButtonAnswerGroup")!;
    ui.select(part);
    const panel = ui.panel("part-choice");
    const styleTab = panel.querySelector('[data-insp-tab-btn="Style"]')!;
    styleTab.click();
    expect(styleTab.getAttribute("aria-selected")).toBe("true");
    expect(panel.querySelector('[data-insp-tab-btn="Content"]')?.getAttribute("aria-selected")).toBe("false");
    const pictures = ui.field(look);
    const options = pictures.querySelectorAll("button[data-insp-option]");
    const option = (label: string) => options.find(button => button.getAttribute("data-insp-option") === label)!;
    expect(options).toHaveLength(6);
    for (const button of options) expect(button.querySelectorAll('[data-insp-drawing][aria-hidden="true"]')).toHaveLength(1);
    expect(option("Buttons").querySelector(".m-col")?.children.map(child => child.tagName)).toEqual(["SPAN", "SPAN", "SPAN"]);
    expect(option("List with circles").querySelector("[data-insp-drawing]")?.innerHTML)
      .toContain("border-radius:50%");
    expect(panel.querySelector(`[data-insp-group="${choice}style/pictures-and-icons-on-the-answers"]`)?.hasAttribute("open")).toBe(true);
    expect(panel.querySelector(`[data-insp-group="${choice}style/more-style"]`)?.hasAttribute("open")).toBe(false);
    const sheets = ui.document.querySelectorAll("style[data-insp-styles]");
    expect(sheets).toHaveLength(1);
    const css = sheets[0]!.textContent;
    expect(css).toMatch(/\[aria-pressed=["']?true["']?\][^{]*\{[^}]*background(?:-color)?\s*:/i);
    expect(css).toMatch(/\[aria-pressed=["']?true["']?\][^{]*\{[^}]*border(?:-width)?\s*:\s*2px/i);
    expect(css).toMatch(/\[aria-selected=["']?true["']?\][^{]*\{[^}]*background(?:-color)?\s*:/i);
    const nudge = ui.field(choice + "style/more-style/fine-tune-position-up-to-48-px-each-way").querySelector(".lg-insp-buttons")!;
    expect(nudge.children.map(button => button.getAttribute("data-insp-action"))).toEqual(Array(5).fill("nudge"));
    expect(css).toMatch(/\.lg-insp-buttons\s*>\s*:first-child\s*(?:,[^{}]+)?\{[^}]*background:\s*var\(--insp-navy\)/);

    const legacy: LeadgenComponentNode = { ...part, question_key: "funding_copy", layout: { width: { custom_px: 332 } },
      design_overrides: { ...part.design_overrides, iconColor: "accent" },
      props: { ...part.props, selected_marker: "wash" } };
    ui.select(legacy);
    expect(ui.pressed(width)?.textContent).toBe("Custom (kept)");
    expect(ui.pressed(pickedLook)?.getAttribute("data-insp-option")).toBe("Filled");
    expect(ui.field(reportName).querySelector("input[disabled]")?.value).toBe("funding_copy");
    const roles = JSON.parse(ui.document.getElementById("lg-studio-meta")!.textContent).roles;
    expect(ui.field(iconColour).querySelector("[data-insp-swatch]")?.style.backgroundColor).toBe(roles.accent);
    expect(ui.client.collect(legacy)).toEqual({ changed: false, record: legacy });
    const retiredColour = { ...legacy, design_overrides: { ...legacy.design_overrides, iconColor: "retired-role" } };
    ui.select(retiredColour);
    expect(ui.field(iconColour).querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
    expect(ui.field(iconColour).querySelector("[data-insp-swatch]")?.style.backgroundColor).toBe("");
    expect(ui.client.collect(retiredColour).changed).toBe(false);
    ui.select(part);
    expect(ui.pressed(width)?.textContent).toBe("Medium");
    expect(ui.field(width).querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(ui.field(reportName).querySelector("input[disabled]")?.value).toBe("");
    expect(JSON.stringify(ui.view.content)).toBe(ui.original);
    const markers = ui.field(pickedLook).querySelectorAll("button[data-insp-option]");
    const tick = markers.find(button => button.getAttribute("data-insp-option") === "Tick mark")!;
    tick.querySelector("[data-insp-drawing]")!.click();
    expect(ui.pressed(pickedLook)?.getAttribute("data-insp-option")).toBe("Tick mark");
    expect(markers.find(button => button.getAttribute("data-insp-option") === "Funnel default")?.getAttribute("aria-pressed")).toBe("false");
    expect(ui.client.collect(part)).toEqual({ changed: true, record: {
      ...part, props: { ...part.props, selected_marker: "mark" },
    } });
  });

  liveCopyIt("inherits the section's mapped button colour again after clearing an explicit part colour", () => {
    const ui = openSection(12);
    const part = ui.view.content.components.find(node => node.type === "ButtonAnswerGroup")!;
    const roles = JSON.parse(ui.document.getElementById("lg-studio-meta")!.textContent).roles;
    const section = Object.assign(ui.view, { design_overrides: { palette: { button_primary_bg: "accent" } } });
    // Both saved palette forms use the real Section drawer producer, which paints the remap
    // onto its own swatch. The V2 reader must preserve an explicit part role and the absent path.
    const paintSection = runInNewContext([studioFunction("isHexColor"), studioFunction("renderSectionOverrideSwatches"),
      "renderSectionOverrideSwatches"].join("\n"), { document: ui.document, state: section, ROLE_VALUES: roles }) as () => void;
    const field = ui.field(pickedColour);
    const select = field.querySelector("select")!;
    const swatch = field.querySelector("[data-insp-swatch]")!;
    for (const remap of ["accent", "#0F2440"]) {
      section.design_overrides.palette.button_primary_bg = remap;
      paintSection();
      ui.select(part);
      const expected = remap === "accent" ? roles.accent : remap;
      expect(ui.document.querySelector('[data-section-role-swatch="button_primary_bg"]')?.style.background).toBe(expected);
      expect(swatch.style.backgroundColor).toBe(expected);
      expect(select.value).toBe("Funnel default");
      expect(ui.client.collect(part)).toEqual({ changed: false, record: part });

      select.value = "button_primary_bg";
      select.fire("change");
      // An explicit role also resolves through the section palette (presets.ts, ovColor).
      expect(swatch.style.backgroundColor).toBe(expected);
      expect(ui.client.collect(part).record.design_overrides?.buttonBackground).toBe("button_primary_bg");
      select.value = "brand_primary";
      select.fire("change");
      expect(swatch.style.backgroundColor).toBe(roles.brand_primary);
      expect(ui.client.collect(part).record.design_overrides?.buttonBackground).toBe("brand_primary");
      select.value = "Funnel default";
      select.fire("change");
      expect(swatch.style.backgroundColor).toBe(expected);
      expect(ui.client.collect(part)).toEqual({ changed: false, record: part });
      expect(JSON.stringify(ui.view.content)).toBe(ui.original);
    }
  });

  liveCopyIt("shows the saved dropdown value and names the saved visibility rule using the section's own question and answer", () => {
    const ui = openSection(58);
    const make = ui.view.content.components.find(node => node.question_id === "q_make2")!;
    ui.select(make);
    expect(ui.field(dropdown + "content/placeholder").querySelector("input")?.value).toBe("Make");
    const summary = ui.field(dropdown + "action/show-when").querySelector("[data-insp-rule-summary]")!;
    expect(summary.textContent).toContain("Insuring another car? is Yes, add a car");
    expect(ui.client.collect(make).changed).toBe(false);
    const unconditional = { ...make };
    delete unconditional.conditional;
    ui.select(unconditional);
    expect(summary.textContent).toBe("Always");
    ui.select(make);
    expect(summary.textContent).toContain("Insuring another car? is Yes, add a car");
    const secondCar = ui.view.content.components.find(node => node.question_id === "q_second")!;
    ui.select(secondCar);
    expect(ui.pressed(width)?.textContent).toBe("Auto");
    expect(ui.field(choice + "action/show-when").querySelector("[data-insp-rule-summary]")?.textContent).toBe("Always");
    expect(JSON.stringify(ui.view.content)).toBe(ui.original);
  });

  liveCopyIt("updates Show when on raw Apply and retains the new sentence when the same question is selected again", () => {
    const ui = openSection(58);
    const make = ui.view.content.components.find(node => node.question_id === "q_make2")!;
    ui.select(make, true);
    const summary = ui.field(dropdown + "action/show-when").querySelector("[data-insp-rule-summary]")!;
    expect(summary.textContent).toContain("Insuring another car? is Yes, add a car");
    const raw = ui.field(dropdown + "content/advanced/raw-part-data");
    raw.querySelector("[data-raw-edit]")!.click();
    const editor = raw.querySelector("[data-raw-editor]")!;
    const draft = JSON.parse(editor.value) as LeadgenComponentNode;
    expect(draft.conditional).toEqual({ when: "car_second", op: "eq", value: "yes" });
    draft.conditional!.value = "no";
    editor.value = JSON.stringify(draft);
    editor.fire("input");
    expect(summary.textContent).toContain("Insuring another car? is Yes, add a car");
    raw.querySelector("[data-raw-apply]")!.click();
    expect(JSON.parse(raw.querySelector("[data-raw-preview]")!.textContent).conditional).toEqual(draft.conditional);
    expect(summary.textContent).toContain("Insuring another car? is No, just one car");
    // Studio paints its old inspector first. The next engine select flushes the pending raw edit.
    ui.select(make, true);
    expect(make.conditional).toEqual(draft.conditional);
    expect(summary.textContent).toContain("Insuring another car? is No, just one car");
  });

  liveCopyIt("shows the price list button's real default-on switch and preserves an explicit off value", () => {
    const ui = openSection(58);
    const button = ui.view.content.components.find(node => node.type === "ContinueButton")!;
    const priceList = { do: "price_list", list: "standard_prices" };
    const withAction = (action: typeof priceList & { close_popup?: boolean }) => {
      const part = { ...button, props: { ...button.props, dyn: { button_action: action } } };
      expect(buttonAction.validate(action, part)).toEqual([]);
      return part;
    };
    // dynamic/l4/client/nav.ts:167 closes the popup unless the stored flag is false.
    const inherited = withAction(priceList);
    const explicit = withAction({ ...priceList, close_popup: false });
    const originals = JSON.stringify([inherited, explicit]);
    const control = ui.field(closePopup).querySelector('input[role="switch"]')!;
    for (const part of [inherited, explicit, inherited]) {
      ui.select(part);
      expect(control.checked).toBe(part === inherited);
      expect(ui.client.collect(part)).toEqual({ changed: false, record: part });
    }
    expect(JSON.stringify([inherited, explicit])).toBe(originals);
  });

  it("accepts picture fragments from the compiled catalogue and treats other option content as text", () => {
    const control = CATALOGUE.find(entry => entry.id === "part-choice")!.controls.find(entry => entry.id === look)!;
    const label = "A <b>caption</b>";
    const doc = miniDocument(renderControl({ ...control, options: [
      { label, isNew: false, html: "<span data-caller-art>Other artwork</span>" },
    ] }, undefined));
    expect(doc.querySelector("[data-insp-drawing]")?.children).toHaveLength(0);
    expect(doc.querySelector("[data-caller-art], b")).toBeNull();
    expect(doc.querySelector("button")?.textContent).toBe(label);
  });
});
