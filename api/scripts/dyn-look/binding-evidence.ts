// SC14, §6 rule 2. Resolve the writer before looking at any proposed storage.
import { isDeepStrictEqual } from "node:util";
import { bindingCensus, censusKey, type CensusControl } from "./binding-census";
import { mapBinding } from "./map-list";
import { NUDGE_ACTION, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../../src/admin/leadgen/inspector/spec/std/M03";
import { HEIGHT_CONTROLS, HEIGHT_OWNS, HEIGHT_WIDGET } from "../../src/admin/leadgen/inspector/spec/std/M04";
import { WIDTH_WIDGET_ID } from "../../src/admin/leadgen/inspector/spec/std/M05";
import { PICTURE_LOOK_VALUES } from "../../src/admin/leadgen/inspector/widgets/r6/p01-ids";
import { WIDGET_ID as TIMELINE } from "../../src/admin/leadgen/inspector/widgets/timeline";
import type { ActionBinding, ScalarBinding, ValueMapEntry, WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import type { MapRow } from "../../src/public/leadgen/look/map/index";

type Control = Pick<MapRow, "entry" | "control">;
type Census = ReadonlyMap<string, CensusControl>;
// The census checks proposed rows with its own controls. Build the independent
// inspector inventory only when a caller (such as I5) needs the default.
let originalControls: Census | undefined;
const originals = () => originalControls ??= bindingCensus([], []).controls;
const owners = new Set(["part", "section", "theme", "funnel-theme", "frame"]);

export interface BindingEvidence {
  /** The original catalogue id of the writer, possibly on a different tab. */
  source: string;
  binding: ScalarBinding | WidgetBinding | ActionBinding;
  owner: string;
  /** Ordinary storage. Scalar option and type overrides stay paired with their original selectors in binding. */
  paths: readonly string[];
}

// widgets/r6/m03.ts calls the Studio's stepPlacementNudge, joinRowBeside / setRowPhones
// and removeSelectedFromRow / clearNodeRow. Removal clears both membership fields.
function actionPaths(action: string, control: string): string[] {
  const placement = (id: string) => control === "style/more-style/" + id || control === "style/more-placement/" + id;
  if (action === NUDGE_ACTION && placement("fine-tune-position-up-to-48-px-each-way")) return ["layout.nudge_x", "layout.nudge_y"];
  if ((action === SIDE_BY_SIDE_ACTION && placement("side-by-side-with-the-next-part")) ||
      (action === REMOVE_FROM_ROW_ACTION && placement("when-it-sits-in-a-row-with-other-parts"))) return ["layout.row", "layout.mobile"];
  return [];
}

// Each of these writers already declares its individual fields, including the paired stage / slide fields.
const leafWidgets = new Set(["r6-p05", "r6-p05-3", "r6-p06", "r6-p06-2", "r6-p06-3", "r6-p07-3",
  "r6-p08", "r6-p08-2", "r6-p09", "r6-p10-3", "r6-p12-2", "r6-p13"]);

const binaryMarker = "part-yes-no/style/picked-answer-looks";

function widgetPaths(c: Control, source: string, b: WidgetBinding): readonly string[] {
  const id = c.control.slice(c.entry.length + 1);
  const direct = source === c.control;
  const config = b.config;
  const owns = (...paths: string[]) => paths.filter(p => b.owns.includes(p));
  // Only writer-side constants below supply children. No candidate path is split or prefix-matched.
  const child = (group: string, ...keys: string[]) => b.owns.includes(group) ? keys.map(k => group + "." + k) : [];
  const choice = "props.dyn.choice_look", answer = "props.dyn.answer_style", multi = "props.dyn.multi_style";
  const marker = "props.selected_marker", appearance = "props.dyn.field_appearance";

  // P02 binaryWidget restores both optionPaths together, even when the choice was inherited.
  if (c.control === binaryMarker) {
    if (c.entry !== "part-yes-no" || source !== "part-yes-no/content/icon-for-yes-icon-for-no" ||
        b.widget !== "r6-p02-3" || config?.use !== "yes-no" || (b.owner ?? "part") !== "part") return [];
    const paths = [...child("props.dyn.binary_look", "picked"), ...owns(marker)];
    return paths.length === 2 ? paths : [];
  }
  if (b.widget === "r6-p11" && id === "animation/more-motion/next-card-peeks-in") return child("props.dyn.show_as", "peek");
  if (b.widget === "r6-p02-3" && config?.use === "tick-box" && id === "style/box-size") return child("props.dyn.binary_look", "tick_size");
  if (b.widget === HEIGHT_WIDGET) {
    const height = direct ? HEIGHT_CONTROLS.includes(c.control) || c.control === "part-picture/style/height"
      : source === "part-picture/style/height" && Array.isArray(config?.sameField) && config.sameField.includes(c.control);
    return height ? child(HEIGHT_OWNS[0], "height") : [];
  }
  if (b.widget === WIDTH_WIDGET_ID && direct && id === "style/width" && config?.use === "width" && config.path === "design_overrides.size.width") {
    return owns(config.path, ...(config.edge === "props.dyn.picture.edge_to_edge" ? [config.edge] : []));
  }
  // picture-editor.ts mountPixels reads this axis and forwards edits to the corresponding M04/M05 slot.
  if (b.widget === "r6-p05-2" && direct && c.entry === "part-picture" &&
      (config?.mode === "width" || config?.mode === "height") && id === "style/exact-" + config.mode) {
    return ["design_overrides.size." + config.mode];
  }
  if (b.widget === TIMELINE && source === c.entry + "/animation/how-it-appears") {
    const motion = "props.dyn.motion";
    switch (id) {
      case "animation/how-it-appears": return child(motion, "enter");
      case "animation/starts": return child(motion, "start");
      case "animation/extra-wait-before-it-starts": return child(motion, "delay_s");
      case "animation/keeps-drawing-attention": return child(motion, "loop");
      case "animation/pulse-period": return child(motion, "pulse_s");
    }
  }
  if (b.widget === "dyn-group") {
    const media = "style/pictures-and-icons-on-the-answers/";
    if (config?.groupKey === "answer_media" && source === c.entry + "/" + media + "place") {
      if (id === media + "place") return child("props.dyn.answer_media", "place");
      if (id === media + "size") return child("props.dyn.answer_media", "size");
      if (id === media + "picture-reaches-the-card-edge") return child("props.dyn.answer_media", "bleed");
    }
    if (config?.groupKey === "choice_look" && direct) {
      if (id === "style/question-label-on-the-page") return child(choice, "label");
      if (id === "style/on-phones") return child(choice, "phone_cols");
    }
    if (direct) return owns("dyn.motion.reduce", "button_style.selected", "dyn.motion.selected", "dyn.popups.tap_outside_closes");
  }
  if (b.widget === "r6-p01" && direct) {
    switch (config?.use) {
      // collectLook writes Tall cards. swapChoiceLook calls Studio.swapType for the other named layouts.
      case "choice-look": return source === "part-choice/style/look" && b.owns.includes(answer)
        ? ["props.dyn.answer_style.look", "props.dyn.choice_look.look"] : [];
      case "picture-look": return [...child(answer, "look"), ...child(choice, "look")];
      case "picked-look": return [...owns(marker), ...child(answer, "picked")];
      case "phone-cols": return child(choice, "phone_cols");
      case "question-label": return child(choice, "label");
      case "subtitles": return [...child(choice, "subtitles"), ...child(answer, "subtitles")];
    }
  }
  // P02's collectLooks addresses each covered Style row by the id in the Content widget config.
  if (b.widget === "r6-p02" && config?.use === "multi") {
    if (config.look === c.control) return [...child(choice, "look"), ...child(multi, "buttons"), ...owns("design_overrides.columns")];
    if (config.marker === c.control) return [...owns(marker), ...child(multi, "picked_look")];
    if (config.label === c.control) return child(choice, "label");
    if (config.phones === c.control) return child(choice, "phone_cols");
    if (config.subtitles === c.control) return child(multi, "subtitles");
  }
  if (b.widget === "r6-p04" && direct) {
    switch (config?.use) {
      case "car-label": return child(choice, "label");
      case "car-subtitles": return [...child(choice, "subtitles"), ...child(appearance, "subtitles")];
      case "dropdown-look": return [...child(choice, "dropdown_look"), ...child(appearance, "look")];
      case "car-marker": return [...owns(marker), ...child(appearance, "marker")];
      case "amount-look": return [...child(appearance, "look"), ...child("props.dyn.number_look", "look")];
      case "icon-colour": case "button-shadow": return b.owns;
    }
  }
  // screens-theme.ts frameLists selects the detail in the frame widget's active row.
  if (b.widget === "frame" && direct) {
    if (c.control === "theme-frame/logos/logos-drag-to-reorder") return child("brand_logos", "items.$row.size");
    if (c.control === "theme-frame/logos/images/images-around-the-page") return child("images", "$row.size");
  }
  if (b.widget === "frame" && !direct) {
    switch (c.control) {
      case "theme-frame/logos/layout": return child("brand_logos", "layout");
      case "theme-frame/logos/alignment": return child("brand_logos", "align");
      case "theme-frame/logos/where": return child("brand_logos", "slot");
      case "theme-frame/logos/images/alignment": return child("images", "$row.align");
      case "theme-frame/buttons/free-text/alignment": return child("free_text", "$row.align");
      case "theme-frame/footer/selected-block-list/list-style": return child("footer.blocks", "$row.list_style");
    }
  }
  if (b.widget === "frame" && direct && b.covers.length === 1 && !b.owns.includes("redirect")) return b.owns;
  if (b.widget === "r6-p10-2" && direct) {
    if (config?.mode === "bar-colour") return [...owns("props.dyn.chart.bar_colour"), ...child("props.bars.items", "$row.colour")];
    if (config?.mode === "bar-ends") return child("props.dyn.chart.bar_ends", "first", "last");
  }
  if (b.widget === "media" && direct && typeof config?.path === "string") return owns(config.path);
  if (b.widget === "r6-p08-3" && direct) {
    if (config?.mode === "single" && typeof config.path === "string") return owns(config.path);
    return owns("props.story_bars", "props.dyn.show_as.transition_s", "props.dyn.story_settings.transition_s");
  }
  return direct && b.covers.length === 1 && leafWidgets.has(b.widget) ? b.owns : [];
}

export function bindingEvidence(id: Control, controls: Census = originals()): BindingEvidence | undefined {
  const c = controls.get(censusKey(id));
  if (!c || c.entry !== id.entry || c.control !== id.control) return;
  const cover = c.evidence === "covered" && !c.binding && c.covering.length === 1 ? c.covering[0] : undefined;
  if (c.control === binaryMarker && !cover) return;
  const binding = cover?.binding ?? (c.covering.length === 0 ? c.binding : null);
  const source = cover?.control ?? c.control;
  if (binding?.kind === "action") {
    const paths = actionPaths(binding.action, c.control.slice(c.entry.length + 1));
    if (paths.length) return { source, binding, owner: "part", paths };
    return;
  }
  if (binding?.kind !== "scalar" && binding?.kind !== "widget") return;
  const { owner } = mapBinding(binding);
  if (!owners.has(owner)) return;
  if (binding.kind === "scalar") return { source, binding, owner, paths: [binding.path] };
  if (!binding.covers.includes(c.control) || !binding.covers.includes(source)) return;
  const paths = widgetPaths(c, source, binding);
  if (paths.length) return { source, binding, owner, paths };
}

function optionAt(proof: BindingEvidence, path: string, option: ValueMapEntry): boolean {
  const b = proof.binding, value = option.stored;
  if (b.kind === "scalar" && b.valueMap?.length) {
    // Stars and Confetti both store true, at different paths.
    return b.valueMap.some(e => e.option === option.option && (e.path ?? b.path) === path && isDeepStrictEqual(e.stored, value));
  }
  if (!proof.paths.includes(path)) return false;
  // P02 editOption clears the other leaf. The two options sharing a leaf store distinct values.
  if (b.kind === "widget" && b.widget === "r6-p02-3") {
    if (option.path !== path) return false;
    switch (option.option) {
      case "Filled": return path === "props.selected_marker" && value === "wash";
      case "Tick mark": return path === "props.selected_marker" && value === "mark";
      case "Outline": return path === "props.dyn.binary_look.picked" && value === "outline";
      default: return false;
    }
  }
  if (b.kind !== "widget" || (b.widget !== "r6-p01" && b.widget !== "r6-p02")) return true;
  // P01 collectLook and P02 setMarker / setLook split one picker across independent fields.
  switch (path) {
    case "props.selected_marker": return value === "wash" || value === "mark";
    case "props.dyn.answer_style.picked": case "props.dyn.multi_style.picked_look": return value === "outline";
    case "props.dyn.answer_style.look": return b.config?.use === "choice-look" ? value === "tall_cards"
      : value !== "picture_right" && Object.values(PICTURE_LOOK_VALUES).some(v => v === value);
    case "props.dyn.choice_look.look": return value === "picture_right" || (b.config?.use !== "picture-look" &&
      (value === "pills" || value === "list_circles" || (b.widget === "r6-p02" && value === "list_ticks")));
    case "props.dyn.multi_style.buttons": return value === true;
    case "design_overrides.columns": return value === 2 || value === 3;
    case "props.dyn.choice_look.subtitles": return value === true;
    case "props.dyn.answer_style.subtitles": return value === false;
    default: return true;
  }
}

/** Strict I5 storage check, before any probe seeds a record at the proposed paths. */
export function bindingProblems(row: Pick<MapRow, "entry" | "control" | "binding">, controls: Census = originals()): string[] {
  const proof = bindingEvidence(row, controls);
  const b = row.binding;
  const problems = new Set<string>();
  const fail = (path: string, reason: string) => problems.add(`${censusKey(row)} ${b.owner}:${path} — ${reason}`);
  const scalar = proof?.binding.kind === "scalar" ? proof.binding : undefined;
  const check = (path: string, supported: boolean, reason: string) => {
    if (!proof) fail(path, "no supported inspector writer");
    else if (b.owner !== proof.owner) fail(path, `inspector owner is ${proof.owner}`);
    else if (b.kind && b.kind !== proof.binding.kind) fail(path, `inspector writer is ${proof.binding.kind}`);
    else if (!path || !supported) fail(path, reason);
  };
  const owned = (b.owns ?? []).filter(p => !b.valueMap.some(e => e.path === p));
  const homes = b.path ? [b.path] : owned;
  if (!homes.length && !b.valueMap.length) fail("", "missing storage path");
  if (b.path && (b.kind === "widget" || proof?.binding.kind === "widget")) fail(b.path, "widget with a primary path");
  for (const path of b.path ? [b.path, ...owned] : owned) {
    check(path, !!proof?.paths.includes(path), "unsupported inspector path");
  }
  for (const option of b.valueMap) {
    const paths = option.path === undefined ? homes : [option.path];
    if (!paths.length) fail("", `no path for ${option.option}`);
    for (const path of paths) {
      check(path, !!proof && optionAt(proof, path, option), `unsupported option path for ${option.option}`);
    }
  }
  for (const [type, path] of Object.entries(b.typePaths ?? {})) {
    check(path, scalar?.typePaths?.[type] === path, `unsupported path for ${type}`);
  }
  return [...problems];
}
