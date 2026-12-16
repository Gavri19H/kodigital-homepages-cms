// Use the bindings shipped to the browser (including computed defaults and
// per-type paths). Each edit starts with a fresh, independently valid part.
import { isDeepStrictEqual } from "node:util";
import { collect, load, touch } from "../../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { sampleForType } from "../../src/admin/leadgen/inspector/conformance";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import type { Binding, CatalogueControl, ScalarBinding } from "../../src/admin/leadgen/inspector/types";
import { L2_CHOICE_TYPES } from "../../src/public/leadgen/dynamic/l2/shared/types";
import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";

ensureDynamicRegistered();
export type Data = Record<string, any>;
export const { bindings, typeMap }: { bindings: Record<string, Binding>; typeMap: Record<string, string> } = JSON.parse(inspectorBootstrapJson());
function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => [...(c.t === "group" || c.t === "note" ? [] : [c]), ...flatten(c.items ?? [])]);
}
export const controls = CATALOGUE.flatMap(e => flatten(e.controls));
export const get = (obj: Data, path: string) => path.split(".").reduce((value, key) => value?.[key], obj as any);

export function sample(key: string, entry: string): Data {
  const type = key.split(/[?:]/)[0]!;
  const activeEntry = typeMap[key] ?? entry;
  const { node } = sampleForType(type, key, activeEntry, ADD_PART_TYPES[activeEntry]?.defaultProps);
  const part: Data = structuredClone(node);
  const props = part.props ??= {};
  if (props.choice_source === "vehicle" && part.choices) props.vehicle_featured_makes = [448, 474];
  for (const c of part.choices ?? []) if (c.imageMediaId) c.imageMediaId = "sample.webp";
  if (type === "InPageProgress") Object.assign(props, { step_names: ["First", "Last"], current: 1, current_step_from: "fixed" });
  if (type === "MultiChoiceCardGroup") {
    while (part.choices.length < 4) {
      const value = "option_" + (part.choices.length + 1);
      part.choices.push({ value, label: value, analytics_id: value });
    }
  }
  if (type === "Table") { props.columns = ["Heading", "Value"]; props.rows = [[{ text: "Sample" }, { text: "Answer" }]]; }
  if (type === "TextBlock") props.text ||= "Sample";
  if (type === "ImageBlock") {
    props.logoMediaId = "sample.webp";
    if (props.dyn?.compare) props.dyn.compare.right = "right.webp";
  }
  if (props.dyn?.scratch) props.dyn.scratch.cover = "brand_primary";
  if (type === "Checkout" && key.includes("one_tap")) props.mode = "one_tap";
  if (["Stack", "GridContainer", "Columns", "CardPanel"].includes(type) && !part.children) {
    part.children = [1, 2].map(i => ({ type: "TextBlock", question_id: "child" + i, props: { text: "Child " + i } }));
  }
  if (type === "QuestionGrid") part.children = [1, 2].map(i => ({
    type: "TwoButtonYesNo", question_id: "child" + i, internal_field: "answer" + i, props: { label: "Choice " + i },
  }));
  return part;
}

export function parts(entry: string, binding: { widget?: string; forTypes?: readonly string[]; typePaths?: Readonly<Record<string, string>>}) {
  const keys = Object.keys(typeMap).filter(key => typeMap[key] === entry);
  if (entry === "fn-outline" || entry === "fn-values-picker") keys.push("TextBlock");
  if (entry === "fn-ai-pictures") keys.push("ImageCardAnswerGrid");
  if (entry === "part-answers-table") {
    keys.push(...L2_CHOICE_TYPES);
    // Only the four card/button kinds can switch between units.
    if (binding.widget !== "units") keys.push("DropdownQuestion", "SearchableDropdownQuestion");
  }
  if (entry === "part-answer-toast") keys.push("ButtonAnswerGroup");
  const allowed = keys.filter(k => {
    const t = k.split(/[?:]/)[0]!;
    return !binding.forTypes || binding.forTypes.includes(t) || binding.typePaths?.[t];
  });
  // Shared placement macros expand into the catalogue for leaf panels too.
  // Test their stored paths on every permitted target, never inject the
  // unsupported group into the leaf that hides the row.
  if (!allowed.length && binding.forTypes?.length) return binding.forTypes;
  return allowed;
}

function textValue(path: string) {
  if (path === "banner_design_id") return "compact";
  if (path === "clickout_meta_dataset_id") return "123456789";
  if (path.endsWith(".tag_id")) return "AW-123456987";
  if (path === "redirect.countdown_line") return "Leaving in {n}";
  if (path === "continue_timing.part") return "ring";
  if (path === "design_overrides.gapDefault") return "l";
  if (path === "props.after_payment.after_payment_go") return "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";
  if (path === "props.before" || path === "props.after") return "units";
  if (/url|endpoint|api_base/.test(path)) return "https://example.org/sample";
  return "sample_edit";
}

export function scalar(c: CatalogueControl, binding: ScalarBinding, record: Data, option?: string) {
  const id = c.id;
  const path = binding.typePaths?.[record.type] ?? binding.path;
  if (binding.owner === "part") prepare(record, path);
  const effective = { ...binding, path, row: 0 };
  const before = get(record, path.replace("$row", "0"));
  let input: unknown, expected: unknown, destination = path;
  if (binding.valueMap) {
    const choices = binding.valueMap.filter(e => e.option !== binding.absentOption && e.stored !== undefined &&
      !isDeepStrictEqual(e.stored, get(record, (e.path ?? path).replace("$row", "0"))));
    const preferred: Data = { "layout.align": "end", "typography.display_size": "xl", "progress.icon": "car",
      "props.yesStyle.emphasis": "strong", "props.dyn.date_look.date_order": "month_day_year",
      "props.inside_tile": "label_above_value_icon", "props.columns_desktop": 3,
      "props.bars.value_position": "inside_bar", "props.labels": "hidden",
      "props.line.point_labels": "bubble", "props.dyn.chart.running_position": "below",
      "props.dyn.show_as.open_sign": "plus_minus",
      "progress.thickness": "l", "button_defaults.casing": "upper", "header.brand_name_mode": "none",
      "props.dyn.field_appearance.unit_position": "below", "props.dyn.choice_look.order": "no_first", "design_overrides.columns": 1, auction_type: "dynamic" };
    const pick = (option ? choices.find(e => e.option === option) : choices.find(e => e.stored === preferred[path])) ?? choices.find(e => e.option !== c.drawn && !["none", "full", "default"].includes(String(e.stored)))
      ?? choices.find(e => e.option !== c.drawn) ?? choices[0];
    if (!pick) throw Error("No different option at " + path);
    if (option && pick.option !== option) throw Error("Already selected " + option);
    input = pick.option;
    expected = pick.stored;
    destination = pick.path ?? path;
  } else if (binding.presence) {
    input = true;
    expected = binding.presence.on;
  } else if (binding.number || c.t === "num") {
    const { min = 0, max = 100, step = 1, scale = 1 } = binding.number ?? {};
    const n = min + step * Math.min(7, Math.floor((max - min) / step));
    const value = path === "design_overrides.columnsDefault" ? 1 : path === "typography.headline_px" ? 36 : path === "quote_id" ? 16 :
      path === "props.dyn.show_as.start_s" ? 0.6 : Number((n * scale === before || n === Number(c.drawn) ? n - step : n).toFixed(6));
    input = value;
    expected = value * scale;
  } else if (c.t === "toggle") {
    input = expected = !(before ?? c.drawn);
    if (before === undefined && input === false) {
      const fields = path.replace("$row", "0").split(".");
      const last = fields.pop()!;
      fields.reduce((obj, k) => obj[k] ??= {}, record)[last] = true;
    }
  } else if (binding.colour) input = expected = "error";
  else if (c.t === "color") input = expected = "#3169B8";
  else input = expected = textValue(path);
  const state = load(record, { live: false });
  const unexpected = (): never => { throw Error("Untouched control read"); };
  const row = { [id]: effective };
  if (collect(state, row, unexpected, unexpected).changed) throw Error("Untouched write");
  touch(state, id);
  const edit = collect(state, row, () => input, unexpected);
  destination = destination.replace("$row", "0");
  if (!edit.changed || !isDeepStrictEqual(get(edit.record as Data, destination), expected)) {
    throw Error("Binder lost " + destination + " " + JSON.stringify(input));
  }
  return { record: edit.record as Data, destination, expected };
}

// Match the prerequisites for controls that appear only in a particular mode.
// Keep the same siblings for the control and edited render.
function prepare(node: Data, path: string) {
  const props = node.props;
  const dyn = props.dyn ?? {};
  if (path === "props.done_steps") props.current = 2;
  if (path === "props.bars.icon") props.bars.items[0].icon = "🍎";
  if (path === "props.bars.value_position") props.fill.show = "number";
  if (path === "props.dyn.chart.point_tag_colour") props.line.callout = { point: "end", text: "Goal" };
  if (dyn.show_as?.mode === "collapsible" && path.includes("show_as.")) {
    node.children = node.children.map((child: Data, i: number) => ({
      type: "Stack", question_id: "fold" + i, children: [child,
        { type: "TextBlock", question_id: "body" + i, props: { text: "Details" } }],
    }));
  }
  if (path === "layout.align") node.layout = { width: "s" };
  if (path === "props.dyn.slider_look.look") props.step ??= 1;
  if (path === "props.mobile") props.direction = "horizontal";
  if (path === "props.variant") delete props.variant;
  if (path === "props.show" && node.type === "Rating") {
    props.avatar = { letter: "R" };
    props.store_badges = [{ store: "app_store", score: "4.7" }];
  }
  if (path === "props.dyn.picture.column_inset") dyn.picture = { column_width: "edge" };
  if (path === "props.dyn.choice_look.order") dyn.choice_look = { look: "stacked" };
  if (path === "props.dyn.choice_look.circle_side" || path === "props.dyn.choice_look.circle_size") dyn.choice_look = { look: "list_circles" };
  if (path.includes("choice_look.picture_")) dyn.choice_look = { look: "picture_right" };
  if (path === "props.dyn.date_look.date_order") dyn.date_look = { look: "day_month_year_boxes" };
  if (path === "props.laurel_badge_text") props.show = "laurel";
  if (path === "props.columns_desktop" && node.type === "Reviews") props.layout = "grid";
  if (path === "props.inside_tile" || path.endsWith("tiles_appear") || path.endsWith("tile_gap_s")) {
    props.tiles_under_number = [{ label: "First", value: "50" }, { label: "Second", value: "75" }];
  }
  if (path.includes("show_as.tab_") || path === "props.dyn.show_as.labels") dyn.show_as.nav = "tabs";
  if (path.startsWith("props.dyn.chart.number_") && props.kind === "ring") props.fill.show = "number";
  if (props.kind === "line") {
    if (path.includes("chart.fill_")) props.line.area = true;
    if (path.endsWith("line_middle_colour")) props.line.gradient = true;
    if (path.includes("chart.running_")) Object.assign(props.line, { running_value: true, travelling_dot: true });
  }
  if (path === "props.dyn.date_look.no_date_label") dyn.date_look = { add_no_specific: true };
  if (path.startsWith("props.dyn.field_appearance.live_value_")) dyn.live_value = true;
  if (path === "props.dyn.picture.extend_to_frame") dyn.picture = { edge_to_edge: true };
  if (path.startsWith("props.dyn.live_line.")) dyn.live_line = { live_line_under: { line: "Answer" } };
  if (path.startsWith("props.dyn.units.") || path.includes("field_appearance.switch_")) dyn.units = { pair: "cm_ftin", start: "a" };
  if (path.includes("phone_country.")) dyn.phone_country = { country: {
    picker: "flag_and_code", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "CA", pattern: "nanp" }],
  } };
  if (path === "props.dyn.after_answer.icon") dyn.after_answer = { then: "message_stay", messages: { option_1: { text: "Good" } } };
  if (path === "props.dyn.highlight_style.tile_gap_s") dyn.highlight_style = { tiles_appear: "one_by_one" };
  if (path === "props.dyn.icon_list_style.gap_s") dyn.icon_list_style = { items_appear: "one_by_one" };
  if (path === "props.dyn.show_as.fade_rise_px") dyn.show_as.transition = "fade";
  if (path.includes("limit.rank_colours") || path.endsWith("bar_behind_label") || path.endsWith("colour_by_position")) {
    delete dyn.scratch;
    dyn.limit = { ranked: true, ...(path.includes("rank_colours") && { colour_by_position: true }) };
  }
  if (path === "props.dyn.limit.reveal") delete dyn.limit;
  if (path.includes("over_picture.")) delete dyn.scratch;
  if (path.startsWith("props.dyn.scratch.")) dyn.scratch ??= { cover: "brand_primary" };
  if (path.endsWith("under_cover")) node.children.push({ type: "ImageBlock", question_id: "picture", props: { logoMediaId: "photo.webp" } });
  if (Object.keys(dyn).length) props.dyn = dyn;
  else delete props.dyn;
}
