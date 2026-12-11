// Full-editor P02. Drive the real inspector on the Walk 07 Multi-select answer record.
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { normalizeAnswers } from "../src/leadgen/answers";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const fixture = new URL("./fixtures/r5a2-walk-multi.json", import.meta.url);
const sections = JSON.parse(readFileSync(existsSync(snapshot) ? snapshot : fixture, "utf8")) as {
  id: number; public_id: string; content_json: string;
}[];
const row = sections.find(s => s.id === 91)!;
const entry = "part-multi-select";
const ruleQuote = "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
const unitGroup = "content/units-for-these-answers/";
const keep = "content/keep-only-this-answer-answers-and-other-last-when-shuffled";
const sub = "style/show-each-answer-s-small-line-under-its-label";
const labels = "style/question-label-on-the-page";
const text = "style/more-style/answer-text-colour";
const icon = "style/more-style/icon-colour";
const picked = "style/picked-answer-looks";
const pickedColour = "style/picked-answer-colour";
const look = "style/look";
const ids = [keep, sub, labels, text, icon, picked, pickedColour, look, ...[
  "custom-pair-first-unit-saved-second-unit", "follow-the-unit-picked-on", "start-in", "countries-that-start-in-the-second-unit",
  "switch-sits", "unit-switch-on-the-page",
].map(suffix => unitGroup + suffix)];

type Bag = Record<string, unknown>;
function walk(): LeadgenComponentNode {
  return (JSON.parse(row.content_json).components as LeadgenComponentNode[]).find(part => part.type === "MultiChoiceCardGroup")!;
}
function seeded(dyn: Bag = {}, props: Bag = {}) {
  const node = walk();
  return { ...node, props: { ...node.props, ...props, dyn: { ...node.props!.dyn as Bag, ...dyn } } };
}
let clientScript: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const groups = dynInspectorGroups().filter(g => ["choice_units", "choice_look", "answer_media", "after_answer"].includes(g.key));
  clientScript = new Script(groups.map(group => "(function(){" + group.script + "}());").join("\n") +
    "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});
function page(node: LeadgenComponentNode, quoteId: number | null = null) {
  const document = miniDocument('<html><body><main data-section-public-id="' + row.public_id + '">' +
    renderInspectorV2({ sectionPublicId: row.public_id, live: true, quoteId }, { entries: [entry] }) + '</main></body></html>');
  const groups: Record<string, unknown> = {};
  const fetch = vi.fn(async (url: string) => {
    const usage = url.endsWith("/usage");
    return Response.json(usage ? { usage: { variants: [{ quote_public_id: "walk" }, { quote_public_id: "walk-fit" }],
      rules: [{ link: "/admin/leadgen/quotes/" + ruleQuote + "/edit" }] } } :
      { groups: [{ items: [{ id: "ready:unitlabel_previous", label: "Weight · unit chosen", example: "kg" }] }] });
  });
  const api = clientScript.runInNewContext({ document, window: {
    location: { search: quoteId === null ? "?inspector=2" : "?inspector=2&quote_id=" + quoteId },
    __LG_STUDIO_DYN__: { _groups: groups, group(k: string, g: unknown) { groups[k] = g; } },
  }, fetch, URLSearchParams }) as {
    select(record: LeadgenComponentNode): void;
    collect(record: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    changes(): unknown[];
    seedNewPart(type: string): Bag;
  };
  api.select(node);
  const field = (suffix: string) => document.querySelector('[data-insp-control="' + entry + '/' + suffix + '"]')!;
  return { field, api, fetch, document, save: () => api.collect(node) };
}
function button(row: MiniNode, option: string) {
  return row.querySelector('[data-insp-option="' + option + '"]')!;
}
function choose(row: MiniNode, value: string) {
  const input = row.querySelector("select")!;
  input.value = value;
  input.fire("change");
}
function checked(row: MiniNode, value: boolean) {
  const input = row.querySelector('input[type="checkbox"]')!;
  input.checked = value;
  input.fire("change");
}
function validEdit(ui: ReturnType<typeof page>, expected: LeadgenComponentNode) {
  const result = ui.save();
  expect(result).toEqual({ changed: true, record: expected });
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
}
it.each(ids)("claims %s, removes both pending reasons and leaves an opened Walk record byte-identical", suffix => {
  const id = entry + "/" + suffix;
  expect(spec.pending).not.toContain(id);
  expect(spec.pendingReasons?.[id]).toBeUndefined();
  expect(PENDING_CONTROLS[id]).toBeUndefined();
  const node = walk();
  const ui = page(node);
  expect(ui.field(suffix).querySelector("[data-insp-option-unavailable]")).toBeNull();
  expect(ui.save().changed).toBe(false);
  expect(JSON.stringify(ui.save().record)).toBe(JSON.stringify(node));
  expect(ui.api.changes()).toEqual([]);
  expect(ui.api.seedNewPart(node.type)).not.toHaveProperty("dyn.multi_style");
});
it("keeps special answers last by default and stores the first explicit Off on its own", () => {
  const node = seeded();
  const ui = page(node);
  expect(ui.field(keep).querySelector("input")!.checked).toBe(true);
  checked(ui.field(keep), false);
  validEdit(ui, seeded({ answer_order: { keep_special_last: false } }));
  const prior = seeded({ answer_order: { order: "shuffled", keep_special_last: false } });
  const other = page(prior);
  expect(other.field(keep).querySelector("input")!.checked).toBe(false);
  checked(other.field(keep), true);
  validEdit(other, seeded({ answer_order: { order: "shuffled", keep_special_last: true } }));
});
it("saves Buttons as multi-select, restores the other looks and preserves the hidden label", () => {
  const ui = page(walk());
  expect(button(ui.field(look), "Icon cards").getAttribute("aria-pressed")).toBe("true");
  const buttons = button(ui.field(look), "Buttons");
  expect(buttons.hasAttribute("disabled")).toBe(false);
  buttons.click();
  const styled = seeded({ multi_style: { buttons: true } });
  validEdit(ui, styled);
  const before = page(styled);
  expect(button(before.field(look), "Buttons").getAttribute("aria-pressed")).toBe("true");
  button(before.field(look), "List with circles").click();
  validEdit(before, seeded({ choice_look: { label: "hidden", look: "list_circles" } }));
});
it("moves from an explicitly ticked picked look to Outline and back to the funnel default", () => {
  const node = seeded({}, { selected_marker: "mark" });
  const ui = page(node);
  expect(button(ui.field(picked), "Tick mark").getAttribute("aria-pressed")).toBe("true");
  button(ui.field(picked), "Outline").click();
  const outline = seeded({ multi_style: { picked_look: "outline" } });
  validEdit(ui, outline);
  const back = page(outline);
  expect(button(back.field(picked), "Outline").getAttribute("aria-pressed")).toBe("true");
  button(back.field(picked), "Funnel default").click();
  validEdit(back, walk());
});
it("shows or hides the label independently of phone columns, including clearing the final layout field", () => {
  for (const lookGroup of [{ label: "hidden", phone_cols: 2 }, { label: "hidden" }]) {
    const ui = page(seeded({ choice_look: lookGroup }));
    expect(button(ui.field(labels), "Hide").getAttribute("aria-pressed")).toBe("true");
    button(ui.field(labels), "Show above the answers").click();
    const next = seeded({ choice_look: { phone_cols: 2 } });
    if (!lookGroup.phone_cols) delete next.props.dyn.choice_look;
    validEdit(ui, next);
  }
});
it("shows legacy subtitles that were already drawn and changes only their explicit override", () => {
  const node = seeded();
  node.choices = node.choices!.map((c, i) => i ? c : { ...c, subtitle: "Afternoons" });
  const ui = page(node);
  expect(ui.field(sub).querySelector("input")!.checked).toBe(true);
  checked(ui.field(sub), false);
  const expected = structuredClone(node);
  expected.props.dyn.multi_style = { subtitles: false };
  validEdit(ui, expected);
});
it.each([[icon, "icon_colour"], [pickedColour, "picked_colour"]])("reads and writes only the chosen theme role for %s", (id, key) => {
  const ui = page(seeded({ multi_style: { [key!]: "brand_secondary", buttons: true } }));
  expect(ui.field(id!).querySelector("select")!.value).toBe("brand_secondary");
  choose(ui.field(id!), "accent");
  validEdit(ui, seeded({ multi_style: { [key!]: "accent", buttons: true } }));
});
it("clears an off-theme text colour only after selecting a role and preserves emphasis", () => {
  const ui = page(seeded({}, { choice_text: { text_color_hex: "#123456", emphasis: "strong" } }));
  expect(ui.field(text).textContent).toContain("Custom (kept)");
  choose(ui.field(text), "accent");
  validEdit(ui, seeded({}, { choice_text: { text_color_role: "accent", emphasis: "strong" } }));
});
const units = { pair: "custom", custom: { a: "kg", b: "lbs" }, start: "country", b_countries: ["GB", "CA"],
  labels: { fatigue: "Tired" }, switch_look: "text_links", switch_place: "under_headline" };
function unitsPage(quoteId: number | null = null) { return page(seeded({ choice_units: units }), quoteId); }
it("places custom names, country and start controls in their catalogue rows with one shared pair draft", () => {
  const ui = unitsPage();
  const names = ui.field(unitGroup + "custom-pair-first-unit-saved-second-unit");
  const first = names.querySelector('[data-l2="units-a"]')!;
  expect(first.value).toBe("kg");
  first.value = "stone";
  first.fire("input");
  validEdit(ui, seeded({ choice_units: { ...units, custom: { ...units.custom, a: "stone" } } }));
  const countries = unitsPage();
  const countryRow = countries.field(unitGroup + "countries-that-start-in-the-second-unit");
  const gb = countryRow.querySelector('[value="GB"]')!;
  const add = countryRow.querySelector('[data-p02-add-country]')!;
  expect(add.textContent).toBe("+ Add a country");
  const ie = countryRow.querySelector('[value="IE"]')!;
  expect(ie.parentNode!.hidden).toBe(true);
  add.click();
  expect(ie.parentNode!.hidden).toBe(false);
  expect(countries.save().changed).toBe(false);
  expect(gb.checked).toBe(true);
  gb.checked = false;
  gb.fire("change");
  validEdit(countries, seeded({ choice_units: { ...units, b_countries: ["CA"] } }));
  const start = unitsPage();
  const radios = start.field(unitGroup + "start-in").querySelectorAll('[data-l2="units-start"]');
  expect(radios.find(r => r.checked)!.value).toBe("country");
  radios.forEach(radio => { radio.checked = radio.value === "b"; });
  radios.find(r => r.checked)!.fire("change");
  const { b_countries: _countries, ...changed } = units;
  validEdit(start, seeded({ choice_units: { ...changed, start: "b" } }));
});
it.each([null, 16])("loads Follow from the section's funnels or the entered funnel (%s) and writes only follow", async quoteId => {
  const ui = unitsPage(quoteId);
  const row = ui.field(unitGroup + "follow-the-unit-picked-on");
  const select = row.querySelector("select")!;
  // From the Sections list the funnels are read when the person reaches the Follow row, never on open.
  if (quoteId === null) {
    expect(ui.fetch.mock.calls.map(([url]) => url).filter(url => String(url).includes("/dyn/variables"))).toEqual([]);
    select.closest('[data-l2="units-follow-row"]')!.fire("focusin");
  }
  await vi.waitFor(() => expect(select.querySelector('option[value="previous"]')?.textContent).toBe("Weight"));
  for (const id of quoteId === null ? ["walk", "walk-fit", ruleQuote] : ["16"]) {
    expect(ui.fetch.mock.calls.map(([url]) => url)).toContain("/api/admin/leadgen/dyn/variables?quote_id=" + id);
  }
  if (quoteId !== null) expect(ui.fetch.mock.calls.map(([url]) => url)).not.toContain("/api/admin/leadgen/dyn/variables?quote_id=" + ruleQuote);
  choose(row, "previous");
  validEdit(ui, seeded({ choice_units: { ...units, follow: "previous" } }));
});
it.each([
  ["switch-sits", "Under the headline", "Above the answers", "switch_place", "above_answers"],
  ["unit-switch-on-the-page", "Text links", "Hidden", "switch_look", "hidden"],
])("reopens %s and edits only its own switch setting", (suffix, initial, next, key, value) => {
  const ui = unitsPage();
  const field = ui.field(unitGroup + suffix);
  expect(button(field, initial!).getAttribute("aria-pressed")).toBe("true");
  button(field, next!).click();
  validEdit(ui, seeded({ choice_units: { ...units, [key!]: value } }));
});
it("validates the multi-only drawing settings, projects them and applies the same styling in a script-free canvas", () => {
  const style = { buttons: true, picked_look: "outline", picked_colour: "success", icon_colour: "accent", subtitles: false };
  const node = seeded({ multi_style: style });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const [publicPart] = projectSectionComponents([node]);
  expect(publicPart).toHaveProperty("dyn.multi_style", style);
  for (const key of Object.keys(style)) {
    const bad = seeded({ multi_style: { ...style, [key]: "bogus" } });
    expect(validateSectionContent({ components: [bad] }).errors.length, key).toBeGreaterThan(0);
  }
  const visitor = renderComponent(node, defaultFunnelDesign);
  const canvas = withPlainMediaUrls(() => renderComponent(node, defaultFunnelDesign));
  expect(visitor).toContain("data-multi-buttons");
  expect(canvas).toContain("data-multi-buttons");
  expect(canvas).toContain("data-multi-outline");
  expect(canvas).toContain("--lg-role-success");
  expect(canvas).toContain("--lg-role-accent");
  expect(canvas).toContain("data-multi-subtitles");
  expect(withPlainMediaUrls(() => renderComponent(walk(), defaultFunnelDesign))).not.toContain("data-multi-buttons");
});

it.each([375, 1280])("draws the unit names, placement and alternate answers on the script-free Studio canvas at %ipx", width => {
  const units = { pair: "custom", custom: { a: "km", b: "mi" }, start: "country", b_countries: ["GB"],
    switch_look: "text_links", switch_place: "under_headline", labels: { burnout: "A mile" } };
  const node = seeded({ choice_units: units });
  const choice = node.choices![0]!;
  units.labels = { [String(choice.value)]: "A mile" } as typeof units.labels;
  const region = '<h2 class="lg-headline">Distance</h2><p>Choose a distance</p>' + renderComponent(node, defaultFunnelDesign);
  const canvas = miniDocument('<html><head></head><body><main id="lg-studio-canvas-render" style="width:' +
    width + 'px"><div data-lg-section>' + region + '</div></main></body></html>');
  const editor = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
  Object.assign(editor.getElementById("lg-studio-canvas-frame")!, { contentDocument: canvas });
  for (const elem of canvas.querySelectorAll("*")) {
    Object.defineProperty(elem, "nextSibling", { get() {
      return elem.parentNode?.childNodes[elem.parentNode.childNodes.indexOf(elem) + 1] ?? null;
    } });
    Object.assign(elem, { insertBefore(child: MiniNode, before: MiniNode | null) {
      elem.appendChild(child);
      if (before) { elem.childNodes.pop(); elem.childNodes.splice(elem.childNodes.indexOf(before), 0, child); }
      return child;
    } });
  }
  const widget = inspectorWidgets().find(w => w.id === "r6-p02")!;
  if (widget.source.kind !== "script") throw new Error("Expected the Studio widget script.");
  const studio = { draftSection: () => ({ content: { components: [node] } }) };
  const before = JSON.stringify(node);
  new Script(widget.source.script).runInNewContext({ document: editor, navigator: { language: "en-GB" },
    window: { __LG_INSPECTOR__: { studio, widget() {}, on() {} } } });
  const switchRow = canvas.querySelector("[data-l2-choice-units]")!;
  expect(switchRow).toBeTruthy();
  expect(switchRow.parentNode!.children.indexOf(switchRow)).toBe(switchRow.parentNode!.children.indexOf(canvas.querySelector(".lg-headline")!) + 1);
  expect(switchRow.querySelector('[data-l2-units="text_links"]')).toBeTruthy();
  const buttons = switchRow.querySelectorAll("[data-l2-unit]");
  expect(buttons.map(b => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["km", "false"], ["mi", "true"]]);
  const card = canvas.querySelector('[data-lg-choice="' + choice.value + '"]')!;
  expect(card.querySelector("[data-p02-alt-label]")!.textContent).toBe("A mile");
  expect(card.querySelector(".lg-card-title")!.textContent).toBe(choice.label);
  buttons[0]!.click();
  expect(card.querySelector("[data-p02-alt-label]")).toBeNull();
  expect(JSON.stringify(node)).toBe(before);
});

it("applies an answer's marker only to its own row when two saved values match", async () => {
  const node = seeded({ multi_style: { picked_look: "outline" } });
  const [first, second] = node.choices!;
  const choices = [first!, { ...second!, value: first!.value, style: { selected_marker: "mark" as const } }];
  const flags = (doc: ReturnType<typeof miniDocument>) => doc.querySelectorAll("[data-lg-choice]").map(el => el.hasAttribute("data-multi-own-marker"));
  for (const sameAnalytics of [false, true]) {
    const twin = { ...choices[1]!, analytics_id: sameAnalytics ? first!.analytics_id : second!.analytics_id };
    const part = { ...node, choices: [first!, twin] };
    const canvas = miniDocument(withPlainMediaUrls(() => renderComponent(part, defaultFunnelDesign)));
    expect(flags(canvas)).toEqual([false, true]);
    const host = miniDocument(renderComponent(part, defaultFunnelDesign));
    const grid = host.querySelector('[data-component-type="MultiChoiceCardGroup"]')!;
    // A shuffle can have already moved rows with distinct analytics ids.
    if (!sameAnalytics) grid.appendChild(grid.querySelector("[data-lg-choice]")!);
    const projected = projectSectionComponents([part])[0]!.dyn!.multi_style as { own_markers: string[] };
    const markers = new URL("../src/public/leadgen/dynamic/r6-p02/multi-markers.ts", import.meta.url);
    const { markMultiOverrides } = await import(markers.href);
    markMultiOverrides(grid, projected.own_markers);
    expect(flags(host)).toEqual(sameAnalytics ? [false, true] : [true, false]);
  }
});

it("pre-picked Multi-select answers read the stored list, edit only the defaults, and clear both carriers on None", () => {
  const node = walk();
  const [first, , third] = node.choices!;
  node.choices!.push({ ...first!, value: 27, analytics_id: "hours_slept" });
  node.props!.default = [third!.value, first!.value];
  const ui = page(node), field = ui.field("content/pre-picked-answers");
  const select = field.querySelector("select")!;
  expect(field.querySelector("[data-insp-pending-note]")).toBeNull();
  expect(select.hasAttribute("multiple")).toBe(true);
  const choices = select.querySelectorAll("option") as Array<MiniNode & { selected: boolean }>;
  expect(choices.filter(option => option.selected).map(option => option.value)).toEqual([String(first!.value), String(third!.value)]);
  expect(ui.save()).toEqual({ changed: false, record: node });
  expect(ui.api.seedNewPart(node.type)).not.toHaveProperty("defaultValue");
  choices.forEach(option => { option.selected = [String(first!.value), "27"].includes(option.value); });
  select.fire("change");
  const next = structuredClone(node);
  delete next.props!.default;
  next.props!.defaultValue = [first!.value, 27];
  validEdit(ui, next);

  const reopened = page(next), control = reopened.field("content/pre-picked-answers").querySelector("select")!;
  const options = control.querySelectorAll("option") as Array<MiniNode & { selected: boolean }>;
  expect(options.filter(option => option.selected).map(option => option.value)).toEqual([String(first!.value), "27"]);
  expect(reopened.save().changed).toBe(false);
  options.forEach(option => { option.selected = option.value === ""; });
  control.fire("change");
  const cleared = structuredClone(next); delete cleared.props!.defaultValue;
  validEdit(reopened, cleared);
});

it("pre-picked Multi-select answers accept only unique, existing values with their stored types", () => {
  const node = walk();
  node.choices!.push({ ...node.choices![0]!, value: 1, analytics_id: "sleep_rating" });
  for (const field of ["defaultValue", "default"]) {
    node.props![field] = [1];
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    for (const invalid of [1, "1", ["1"], [], ["unknown"], [1, 1], [null], [{}]]) {
      node.props![field] = invalid;
      expect(validateSectionContent({ components: [node] }).errors.some(e => e.path.endsWith("." + field)), JSON.stringify(invalid)).toBe(true);
    }
    delete node.props![field];
  }
});

it("pre-picked Multi-select answers are the same default in the visitor config and server answer attribution", () => {
  const node = walk(), content = { components: [node] }, field = node.internal_field!;
  const values = node.choices!.slice(0, 2).map(choice => choice.value); node.props!.defaultValue = values;
  expect(projectSectionComponents([node])[0]!.default_answer).toEqual({ value: values, answer_source: "default_applied" });
  expect(normalizeAnswers(content, {}).answers[field]).toEqual(values);
  expect(normalizeAnswers(content, {}).sources[field]).toBe("default_applied");
  expect(normalizeAnswers(content, { [field]: { value: [...values], touched: true } }).sources[field]).toBe("user_confirmed_default");
  expect(normalizeAnswers(content, { [field]: [values[0]] }).sources[field]).toBe("user_selected");
});

it("pre-picked Multi-select answers draw on the Studio canvas without setting any paragraph or question property", () => {
  const node = walk();
  node.props!.defaultValue = [node.choices![1]!.value];
  const content = { components: [node] }, before = JSON.stringify(node);
  const canvas = miniDocument(studioCanvasDocument(content, defaultFunnelDesign));
  const marked = canvas.querySelectorAll('[data-lg-choice][aria-checked="true"]');
  expect(marked.map(item => item.getAttribute("data-lg-choice"))).toEqual([String(node.choices![1]!.value)]);
  expect(marked[0]!.classList.contains("lg-selected")).toBe(true);
  expect(JSON.stringify(node)).toBe(before);
  expect(validateSectionContent(content).errors).toEqual([]);
});
