// SC14. Compare the census with the real inspector collectors, without using a proposed path to build a record.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { bindingCensus, censusKey, inspectorBindings, type CensusControl } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { resolveRowPath } from "../src/admin/leadgen/inspector/binder";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { NUDGE_ACTION, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../src/admin/leadgen/inspector/spec/std/M03";
import { MOTION_VALUE_MAP, timelineSeed } from "../src/admin/leadgen/inspector/widgets/timeline";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { MapBinding, MapRow } from "../src/public/leadgen/look/map/index";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

const census = bindingCensus([]);
const all = [...census.controls.values()];
const find = (id: string) => all.find(c => c.control === id)!;
const writer = (c: CensusControl) => c.binding ?? c.covering[0]!.binding;
type Proposal = Pick<MapRow, "entry" | "control" | "binding">;
function proposal(c: CensusControl, owns: string[], owner = "part"): Proposal {
  const { kind } = writer(c);
  if (kind === "link" || kind === "swap") throw new Error(c.control);
  return { entry: c.entry, control: c.control, binding: { kind, owner, path: "", owns, valueMap: [] } };
}
function reject(row: Proposal, path: string) {
  expect(bindingProblems(row), row.control).toContainEqual(expect.stringContaining(`${censusKey(row)} ${row.binding.owner}:${path} —`));
}
function prove(c: CensusControl, paths: string[], owner = "part") {
  const proof = bindingEvidence(c);
  expect(proof?.source, c.control).toBe(c.covering[0]?.control ?? c.control);
  expect(proof?.binding, c.control).toEqual(writer(c));
  expect(proof?.paths, c.control).toEqual(paths);
  expect(bindingProblems(proposal(c, paths, owner))).toEqual([]);
  reject(proposal(c, paths, owner === "part" ? "frame" : "part"), paths[0]!);
}

// Exercise the same scripts the inspector registers. Limit the rendered panels to this test's entries.
function panel(document: MiniDocument) {
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const press = (id: string, label: string) => field(id).querySelectorAll("button")
    .find(b => b.getAttribute("data-insp-option") === label || b.textContent === label)!.click();
  return { field, press };
}
function edit(input: MiniNode, value: string, event = "change") {
  input.value = value;
  input.fire(event);
}
function studio(entries: string[], components: LeadgenComponentNode[]) {
  const view = { public_id: "example", section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components } };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(stop).toBeGreaterThan(0);
  const api = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return { select: selectComponent, nodes: state.content.components,
      collect: function () { return inspectorApi.collect(selectedNode()).record; } }; }());`, {
    document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}),
  }) as { select(id: string): void; nodes: LeadgenComponentNode[]; collect(): LeadgenComponentNode };
  return { ...panel(document), ...api };
}
const choice: LeadgenComponentNode = { type: "ButtonAnswerGroup", question_id: "a", props: { label: "Choice" },
  choices: ["a", "b"].map(value => ({ label: value, value, analytics_id: value })) };
const headline: LeadgenComponentNode = { type: "QuestionHeadline", question_id: "b", props: { text: "Example" } };

it("uses original owners, direct fields, C6 options and type overrides across the census, even after a map edit", () => {
  expect(census.problems).toEqual([]);
  expect(all).toHaveLength(1720);
  let scalars = 0, options = 0, types = 0, unsupported = 0;
  for (const c of all) {
    const b = writer(c);
    if (c.row?.kind === "look") expect(bindingProblems(c.row), c.control).toEqual([]);
    if (b.kind === "readonly" || ("owner" in b && b.owner?.startsWith("quote-area:"))) {
      expect(bindingEvidence(c), c.control).toBeUndefined();
      const path = c.declared.path || c.covering[0]?.binding.owns[0] || c.declared.owns?.[0] || "sections.hide_unmapped";
      reject(proposal(c, [path], "frame"), path);
      unsupported++;
    } else if (b.kind === "scalar") {
      scalars++;
      const binding: MapBinding = { ...c.declared, kind: b.kind };
      const row = { entry: c.entry, control: c.control, binding };
      expect(bindingProblems(row), c.control).toEqual([]);
      reject({ ...row, entry: "wrong" }, b.path);
      if (c.declared.valueMap.some(e => e.path)) {
        options++;
        const valueMap = c.declared.valueMap.map(e => ({ ...e, path: e.path ?? b.path }));
        const byOption = { ...binding, path: "", valueMap };
        expect(bindingProblems({ ...row, binding: byOption })).toEqual([]);
        for (const alternate of valueMap.filter(e => e.path !== b.path)) {
          const moved = valueMap.map(e => e === alternate ? { ...e, path: b.path } : e);
          reject({ ...row, binding: { ...byOption, valueMap: moved } }, b.path);
        }
      }
      for (const [type, path] of Object.entries(b.typePaths ?? {})) {
        types++;
        reject({ ...row, binding: { ...binding, typePaths: { [type]: b.path } } }, b.path);
        reject({ ...row, binding: { ...binding, typePaths: { Unknown: path } } }, path);
      }
    }
  }
  expect([scalars, options, types, unsupported]).toEqual([988, 10, 2, 37]);
  const from = find("part-headline/animation/count-up-from");
  const path = "props.dyn.count_up.from", sibling = "props.dyn.count_up.in_turn";
  prove(from, [path]);
  const changed = { ...from.row!, ...proposal(from, [path, sibling]) };
  const edited = bindingCensus([], [changed]);
  expect(bindingEvidence(changed, edited.controls)).toEqual(bindingEvidence(from));
  reject(changed, sibling);
  reject({ ...changed, binding: { ...changed.binding, path, owns: [] } }, path);
  reject(proposal(from, []), "");
});

it("separates the size axes and all five timeline fields, including the picture alias and the one pulse period", () => {
  const fields: Record<string, string> = { "how-it-appears": "enter", starts: "start", "extra-wait-before-it-starts": "delay_s",
    "keeps-drawing-attention": "loop", "pulse-period": "pulse_s" };
  const height = "design_overrides.size.height", width = "design_overrides.size.width";
  let heights = 0, widths = 0, timelines = 0;
  for (const c of all) {
    const b = writer(c);
    if (b.kind !== "widget") continue;
    if (b.widget === "r6-m04") {
      heights++;
      prove(c, [height]);
      reject(proposal(c, [width]), width);
      reject(proposal(c, ["design_overrides.size"]), "design_overrides.size");
    } else if (b.widget === "r6-m05") {
      widths++;
      prove(c, c.entry === "part-picture" ? [width, "props.dyn.picture.edge_to_edge"] : [width]);
      reject(proposal(c, [height]), height);
    } else if (b.widget === "timeline") {
      timelines++;
      const leaf = fields[c.control.split("/").at(-1)!]!;
      const wrong = "props.dyn.motion." + (leaf === "start" ? "delay_s" : "start");
      prove(c, ["props.dyn.motion." + leaf]);
      reject(proposal(c, [wrong]), wrong);
    }
  }
  // Plans use the same height widget as the other parts, outside the action census.
  for (const entry of ["part-plan-cards", "part-plan-stages"]) {
    const control = all.find(c => c.control === entry + "/style/more-placement/height");
    expect(control?.binding).toMatchObject({ kind: "widget", widget: "r6-m04" });
    if (control) prove(control, [height]);
  }
  expect([heights, widths, timelines]).toEqual([54, 19, 220]);
  const ui = studio(["part-headline", "part-button", "part-picture"], [headline,
    { type: "ContinueButton", question_id: "c", props: { label: "Continue" } },
    { type: "ImageBlock", question_id: "d", props: { logoMediaId: "example.webp" } }]);
  ui.select("b");
  ui.press("part-headline/style/width", "Small");
  ui.press("part-headline/style/more-placement/height", "Medium");
  expect(ui.collect().design_overrides?.size).toEqual({ width: "s", height: "medium" });
  ui.select("d");
  for (const [axis, px] of [["width", "350"], ["height", "210"]] as const) {
    const id = "part-picture/style/exact-" + axis;
    prove(find(id), ["design_overrides.size." + axis]);
    edit(ui.field(id).querySelector("input")!, px, "input");
  }
  expect(ui.collect().design_overrides?.size).toEqual({ width: { custom_px: 350, exact: true }, height: { custom_px: 210, exact: true } });
  ui.select("c");
  const prefix = "part-button/animation/";
  for (const [name, group] of [["how-it-appears", "appear"], ["starts", "starts"], ["keeps-drawing-attention", "attention"]] as const) {
    for (const e of MOTION_VALUE_MAP[group]) expect(timelineSeed([{ id: prefix + name, drawn: e.option }])).toEqual({ [fields[name]!]: e.stored });
  }
  ui.press(prefix + "how-it-appears", "Pop");
  ui.press(prefix + "starts", "When scrolled into view");
  ui.press(prefix + "keeps-drawing-attention", "Pulse");
  edit(ui.field(prefix + "extra-wait-before-it-starts").querySelector("[data-insp-input]")!, "1.5", "input");
  edit(ui.field(prefix + "pulse-period").querySelector("[data-insp-input]")!, "2.75", "input");
  expect(ui.collect().props?.dyn).toEqual({ motion: { enter: "pop", start: "scroll", loop: "pulse", delay_s: 1.5, pulse_s: 2.75 } });
});

it("requires the registered placement action and follows its actual mutation on the selected part and its sibling", () => {
  const axes = ["layout.nudge_x", "layout.nudge_y"], row = ["layout.row", "layout.mobile"];
  const actions = all.filter(c => c.binding?.kind === "action");
  const supported = new Map<string, string[]>([[NUDGE_ACTION, axes], [SIDE_BY_SIDE_ACTION, row], [REMOVE_FROM_ROW_ACTION, row]]);
  expect(actions).toHaveLength(150);
  for (const c of actions) {
    const b = c.binding!;
    if (b.kind !== "action") throw new Error(c.control);
    const paths = supported.get(b.action);
    if (paths) {
      prove(c, paths);
      const swapped = { ...c, binding: { ...b, action: b.action === NUDGE_ACTION ? REMOVE_FROM_ROW_ACTION : NUDGE_ACTION } };
      expect(bindingEvidence(c, new Map([[censusKey(c), swapped]]))).toBeUndefined();
    } else expect(bindingEvidence(c), c.control).toBeUndefined();
    const wrong = paths === row ? axes : row;
    reject(proposal(c, wrong), wrong[0]!);
  }
  const proven = actions.filter(c => bindingEvidence(c));
  expect(proven).toHaveLength(121);
  const ui = studio(["part-choice", "part-headline"], [choice, headline]);
  ui.select("a");
  const prefix = "part-choice/style/more-style/";
  ui.press(prefix + "fine-tune-position-up-to-48-px-each-way", "→ 4 px");
  ui.press(prefix + "fine-tune-position-up-to-48-px-each-way", "↑ 4 px");
  ui.press(prefix + "side-by-side-with-the-next-part", "Keep side by side on phones");
  const joined = { row: expect.any(String), mobile: "keep" };
  expect(ui.nodes.map(n => n.layout)).toEqual([{ ...joined, nudge_x: 4, nudge_y: -4 }, joined]);
  expect(ui.nodes[0]!.layout!.row).toBe(ui.nodes[1]!.layout!.row);
  ui.press(prefix + "when-it-sits-in-a-row-with-other-parts", "Take out of the row");
  expect(ui.nodes.map(n => n.layout)).toEqual([{ nudge_x: 4, nudge_y: -4 }, undefined]);
});

it("distinguishes answer media, layout, picked state and subtitles, including controls covered from Content", () => {
  const media = "pictures-and-icons-on-the-answers/";
  const edge = "picture-reaches-the-card-edge";
  const subtitle = "show-each-answer-s-small-line-under-its-label";
  const look = "props.dyn.choice_look", style = "props.dyn.answer_style", marker = "props.selected_marker";
  for (const entry of ["part-choice", "part-picture-answers", "part-multi-select"]) {
    const control = (suffix: string) => find(entry + "/style/" + suffix);
    for (const [detail, key] of [["place", "place"], ["size", "size"], [edge, "bleed"]] as const) {
      const c = control(media + detail);
      prove(c, ["props.dyn.answer_media." + key]);
      const sibling = "props.dyn.answer_media." + (key === "size" ? "place" : "size");
      reject(proposal(c, [sibling]), sibling);
    }
    const multi = entry === "part-multi-select";
    prove(control("look"), multi ? [look + ".look", "props.dyn.multi_style.buttons", "design_overrides.columns"]
      : [style + ".look", look + ".look"]);
    const picked = control("picked-answer-looks"), outline = multi ? "props.dyn.multi_style.picked_look" : style + ".picked";
    prove(picked, [marker, outline]);
    const row = proposal(picked, [marker, outline]);
    const valueMap = [{ option: "Filled", stored: "wash", path: marker }, { option: "Outline", stored: "outline", path: outline }];
    expect(bindingProblems({ ...row, binding: { ...row.binding, valueMap } })).toEqual([]);
    const swapped = valueMap.map(e => ({ ...e, path: e.path === marker ? outline : marker }));
    reject({ ...row, binding: { ...row.binding, valueMap: swapped } }, marker);
    prove(control("on-phones"), [look + ".phone_cols"]);
    prove(control("question-label-on-the-page"), [look + ".label"]);
    prove(control(subtitle), multi ? ["props.dyn.multi_style.subtitles"] : [look + ".subtitles", style + ".subtitles"]);
    reject(proposal(control("look"), [look + ".phone_cols"]), look + ".phone_cols");
    reject(proposal(control("on-phones"), [look + ".look"]), look + ".look");
  }
  for (const c of all) {
    const b = writer(c);
    if (b.kind === "widget" && b.config?.groupKey === "choice_look") {
      prove(c, [look + (c.entry === "part-car" ? ".phone_cols" : ".label")]);
    }
  }
  prove(find("part-car/style/question-label-on-the-page"), [look + ".label"]);
  prove(find("part-car/style/" + subtitle), [look + ".subtitles", "props.dyn.field_appearance.subtitles"]);
  prove(find("part-dropdown/style/look"), [look + ".dropdown_look", "props.dyn.field_appearance.look"]);
  const size = find("part-choice/style/" + media + "size");
  const cover = size.covering[0]!;
  const bindings = inspectorBindings();
  for (const changed of [{ ...bindings, [cover.control]: { ...cover.binding, covers: [cover.control] } }, { ...bindings, other: cover.binding }]) {
    const uncertain = bindingCensus([], [], changed);
    expect(bindingEvidence(size, uncertain.controls)).toBeUndefined();
  }

  const ui = studio(["part-choice", "part-picture-answers", "part-multi-select"], [choice,
    { ...choice, type: "ImageCardAnswerGrid", question_id: "tiles" }, { ...choice, type: "MultiChoiceCardGroup", question_id: "multi" }]);
  ui.select("a");
  ui.press("part-choice/style/look", "Pills");
  expect(ui.nodes[0]!.props?.dyn).toEqual({ choice_look: { look: "pills" } });
  ui.press("part-choice/style/look", "Tall cards");
  expect(ui.nodes[0]!.props?.dyn).toEqual({ answer_style: { look: "tall_cards" } });
  ui.press("part-choice/style/picked-answer-looks", "Filled");
  expect(ui.collect().props?.selected_marker).toBe("wash");
  ui.select("multi");
  ui.press("part-multi-select/style/look", "List with circles");
  ui.press("part-multi-select/style/picked-answer-looks", "Outline");
  expect(ui.collect().props?.dyn).toEqual({ choice_look: { look: "list_circles" }, multi_style: { picked_look: "outline" } });
  ui.select("tiles");
  const prefix = "part-picture-answers/style/";
  const check = (suffix: string, checked: boolean) => {
    const box = ui.field(prefix + suffix).querySelector("input")!;
    box.checked = checked;
    box.fire("change");
  };
  const place = ui.field(prefix + media + "place").querySelector('[data-l2="media-place"][value="right"]')!;
  place.checked = true;
  place.fire("change");
  ui.press(prefix + media + "size", "Large");
  check(media + edge, true);
  ui.press(prefix + "look", "Round photo rising above");
  ui.press(prefix + "picked-answer-looks", "Outline");
  ui.press(prefix + "on-phones", "1 per row");
  ui.press(prefix + "question-label-on-the-page", "Hide");
  check(subtitle, false);
  expect(ui.collect().props?.dyn).toEqual({ answer_media: { place: "right", size: "l", bleed: true },
    answer_style: { look: "round_pop", picked: "outline", subtitles: false }, choice_look: { phone_cols: 1, label: "hidden" } });
});

it("matches each frame detail to its frame field and only the selected image or footer block", () => {
  const entry = "theme-frame";
  const html = engine.renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const document = miniDocument(`<html><head></head><body><div id="lg-quote-editor">${html}</div></body></html>`);
  const window = { location: { hash: "" }, addEventListener() {}, setTimeout() {}, clearTimeout() {} };
  const api = runInNewContext(themeScreenClientScript("funnel-theme") + "\nwindow.__LG_INSPECTOR__",
    { document, window, Event, setTimeout() {} }) as {
    populate(id: string, record: object, target: { owner: string }): void;
    collect(record: object): { record: unknown };
  };
  const frame = { brand_logos: { enabled: true, layout: "row", items: [], align: "left", slot: "above_section" },
    images: ["a", "b"].map(id => ({ id, media_id: id + ".webp", slot: "above_section", align: "left", alt: id })),
    footer: { blocks: ["one", "two"].map(text => ({ type: "list", list_style: "unordered", items: [text] })) } };
  api.populate(entry, frame, { owner: "frame" });
  const { press, field } = panel(document);
  for (const list of ["logos/images/images-around-the-page", "footer/footer-blocks-drag-to-reorder"]) {
    field(entry + "/" + list).querySelectorAll("[data-frame-select-row]")[1]!.click();
  }
  // The frame detail dispatches a native change to its selected row's select.
  for (const el of document.querySelectorAll("select")) Object.assign(el, { dispatchEvent: (e: Event) => !el.fire(e.type).defaultPrevented });
  for (const [suffix, caption, path, wrong] of [
    ["logos/layout", "Grid", "brand_logos.layout", "brand_logos.slot"],
    ["logos/alignment", "Centre", "brand_logos.align", "brand_logos.layout"],
    ["logos/where", "Below the footer", "brand_logos.slot", "brand_logos.align"],
    ["logos/images/alignment", "Right", "images.$row.align", "images.$row.slot"],
    ["footer/selected-block-list/list-style", "Numbered", "footer.blocks.$row.list_style", "footer.blocks.$row.style"],
  ] as const) {
    const c = find(entry + "/" + suffix);
    prove(c, [path], "frame");
    reject(proposal(c, [wrong], "frame"), wrong);
    if (path.includes("$row")) {
      expect(resolveRowPath(frame, path, 1)).toBe(path.replace("$row", "1"));
      reject(proposal(c, [path.replace("$row", "1")], "frame"), path.replace("$row", "1"));
    }
    press(c.control, caption);
  }
  expect(api.collect(frame).record).toEqual({ brand_logos: { ...frame.brand_logos, layout: "grid", align: "center", slot: "below_footer" },
    images: [frame.images[0], { ...frame.images[1], align: "right" }],
    footer: { blocks: [frame.footer.blocks[0], { ...frame.footer.blocks[1], list_style: "ordered" }] } });
});

it("proves bar mode, indexed colour and both endpoints independently and refuses an extra owned or option path", () => {
  const colour = find("part-bars-chart/style/colour"), ends = find("part-bars-chart/style/first-last");
  const mode = "props.dyn.chart.bar_colour", item = "props.bars.items.$row.colour";
  const first = "props.dyn.chart.bar_ends.first", last = "props.dyn.chart.bar_ends.last";
  prove(colour, [mode, item]);
  prove(ends, [first, last]);
  for (const bad of ["props.bars.items.$row.tap_value", "props.bars.items.colour", item + ".invented", first]) {
    for (const owns of [[mode, bad, item], [bad, item, mode], [item, mode, bad]]) reject(proposal(colour, owns), bad);
  }
  const missing = first + ".invented";
  const option = (path: string) => ({ option: "First", stored: "accent", path });
  const binding: MapBinding = { owner: "part", kind: "widget", path: "", owns: [first, last], valueMap: [option(first)] };
  expect(bindingProblems({ ...ends, binding })).toEqual([]);
  reject({ ...ends, binding: { ...binding, valueMap: [option(first), option(missing)] } }, missing);
  reject(proposal(ends, [first, item]), item);

  const bars = { type: "Visual", question_id: "chart", props: { kind: "bars", fill: { mode: "time", seconds: 1, show: "percent" },
    bars: { direction: "across", shares: false, items: [{ label: "A", value: { num: 2 }, colour: "accent" }, { label: "B", value: { num: 3 } }] } } };
  const document = miniDocument(engine.renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [colour.entry] }));
  const api = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__",
    { document, window: { addEventListener() {} }, selectedNode: () => bars }) as { select(node: object): void; collect(node: object): { record: unknown } };
  api.select(bars);
  const { press, field } = panel(document);
  press(colour.control, "A colour per bar");
  edit(field(colour.control).querySelectorAll("select")[1]!, "error");
  const picks = field(ends.control).querySelectorAll("select");
  edit(picks[0]!, "success");
  edit(picks[1]!, "brand_primary");
  expect(resolveRowPath(bars, item, 1)).toBe("props.bars.items.1.colour");
  expect(api.collect(bars).record).toEqual({ ...bars, props: { ...bars.props,
    bars: { ...bars.props.bars, items: [bars.props.bars.items[0], { ...bars.props.bars.items[1], colour: "error" }] },
    dyn: { chart: { bar_colour: "per_bar", bar_ends: { first: "success", last: "brand_primary" } } } } });
});
