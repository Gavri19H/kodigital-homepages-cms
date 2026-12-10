import { getFunnelDesign } from "../../../../../public/leadgen/designs/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-multi-select";
const ids = allControlsOf([entry]);

function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Multi-select control matching "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Partial<Omit<ScalarBinding, "kind" | "path" | "key">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function options(map: Record<string, string | number>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(map).map(([option, stored]) => ({ option, stored }));
}

const spacing = getFunnelDesign(null).spacing;
const values = control("values-from-answers");
const phoneColumns = control("on-phones");
const requiredWhen = control("must-be-answered-only-when");
const afterAnswer = control("after-an-answer");
const mapping = control("where-the-answer-goes");
const unitPair = control("units-for-these-answers/units");
const answers = control("content/answers");
const mediaPlace = control("pictures-and-icons-on-the-answers/place");
const mediaRows = [mediaPlace, control("pictures-and-icons-on-the-answers/size"), control("picture-reaches-the-card-edge")];
const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  // WC-3: Studio's answer rows plus the catalogue's "Clears the others" column (only_this.values).
  [answers]: {
    kind: "widget", widget: "answers-table", covers: [answers], owns: ["choices", "props.dyn.only_this"], config: { use: "multi" },
  },
  // WC-3. The Studio answer_media editor (dynamic/l2/media.ts) saves place, size, edge and answer items together.
  [mediaPlace]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"], covers: mediaRows,
  },
  [control("least-picks")]: existing("props.min", "ui-section-studio.ts:10706", { absentOption: "", number: { min: 0, step: 1 } }),
  [control("most-picks")]: existing("props.max", "ui-section-studio.ts:10706", { absentOption: "", number: { min: 0, step: 1 } }),
  [control("if-the-answer-is-wrong-too-few-picked-say")]: existing("props.error_text", "components/content-schema.ts:2819", { absentOption: "" }),
  [control("help-line-under-the-answers")]: existing("props.helper", "ui-section-studio.ts:478", { absentOption: "" }),
  [control("answer-order")]: {
    kind: "scalar", owner: "part", key: "K5a-01", path: "props.dyn.answer_order.order", seed: "drawn",
    valueMap: options({ "As listed": "as_listed", "Shuffled for each visitor": "shuffled" }),
  },
  [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
  [unitPair]: { kind: "widget", widget: "units", covers: [unitPair], owns: ["props.dyn.choice_units"] },
  [control("saved-looks")]: { kind: "action", action: "look-apply" },
  // R5-A2. The Studio hook (studio.swapType) stores the K5a-13 choice_look.look on the same Multi-select part;
  // Icon cards = no look (today's cards). R5-REV-B: "2 per row" / "3 per row" are Icon cards stored with
  // design_overrides.columns, the same storage as "Answers per row". Buttons stays unavailable: a Multi-select
  // has no buttons type and choice_look has no buttons look for it (dynamic/l2/choice-look.ts isLookForPart).
  [control("style/look")]: {
    kind: "swap", unavailable: ["Buttons"],
    options: [
      { option: "List with tick boxes", type: "MultiChoiceCardGroup", look: "list_ticks" },
      { option: "List with circles", type: "MultiChoiceCardGroup", look: "list_circles" },
      { option: "Picture on the right", type: "MultiChoiceCardGroup", look: "picture_right" },
      { option: "Pills", type: "MultiChoiceCardGroup", look: "pills" },
      { option: "Icon cards", type: "MultiChoiceCardGroup" },
      { option: "2 per row", type: "MultiChoiceCardGroup", columns: 2 },
      { option: "3 per row", type: "MultiChoiceCardGroup", columns: 3 },
    ],
  },

  // R5-A4 (owner 2026-12-10): Circle side on List with circles. Left = no setting; the validator refuses
  // circle_side on any other look, so the row shows only while Look reads "List with circles".
  [control("style/circle-side")]: existing("props.dyn.choice_look.circle_side", "dynamic/l2/choice-look.ts:76", {
    absentOption: "Left", valueMap: options({ Right: "right" }), parent: { path: "props.dyn.choice_look", value: { look: "list_circles" } },
    showIf: { control: control("style/look"), equals: ["List with circles"] },
  }),
  [control("answers-per-row")]: existing("design_overrides.columns", "components/presets.ts:2197", {
    valueMap: options({ "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // The layout editor removes the entire group when its last setting is cleared.
  [phoneColumns]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
    owns: ["props.dyn.choice_look"], covers: [phoneColumns],
  },
  [control("answer-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: options({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: options({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/gap-between-answers")]: existing("design_overrides.gridGap", "ui-section-studio.ts:1849", {
    valueMap: options({ "Extra small": spacing.xs, Small: spacing.sm, Medium: spacing.md, Large: spacing.lg, "Extra large": spacing.xl }),
  }),
  [control("style/border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: options({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [control("answer-text")]: existing("props.choice_text.align", "components/content-schema.ts:839", {
    valueMap: options({ Left: "left", Centre: "center", Right: "right" }),
  }),
  [control("answer-text-weight")]: existing("props.choice_text.emphasis", "components/content-schema.ts:831", {
    valueMap: options({ Regular: "normal", Bold: "strong" }),
  }),
  [control("answer-text-size")]: existing("props.choice_text.size", "components/content-schema.ts:846", {
    valueMap: options({ Small: "s", Medium: "m", Large: "l" }),
  }),
  [control("more-style/alignment")]: existing("layout.align", "components/content-schema.ts:2476", {
    valueMap: options({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("when-an-answer-is-picked")]: {
    kind: "scalar", owner: "part", path: "props.dyn.answer_motion.picked", key: "K5a-08", seed: "drawn",
    valueMap: options({ None: "none", Pop: "pop", "Tick draws in": "tick_draws", Glow: "glow" }),
  },

  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10656", {
    absentOption: "", lock: { when: "live", fields: ["internal_field"] },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"], covers: [requiredWhen],
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [afterAnswer]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
    owns: ["props.dyn.after_answer"], covers: [afterAnswer],
  },
  [mapping]: {
    kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
  },
  [control("message-look")]: existing("dyn.toast.style", "dynamic/l5/looks.ts:32", {
    owner: "theme", absentOption: "Soft", valueMap: options({ Soft: "soft", Solid: "solid", Outline: "outline" }),
  }),
  [control("message-after-an-answer/corners")]: existing("dyn.toast.corner", "dynamic/l5/looks.ts:33", {
    owner: "theme", absentOption: "Rounded", valueMap: options({ Rounded: "rounded", Pill: "pill", Square: "square" }),
  }),
  [control("where-it-shows")]: existing("dyn.toast.place", "dynamic/l5/looks.ts:34", {
    owner: "theme", absentOption: "Under the answers",
    valueMap: options({ "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" }),
  }),
  [control("stays-for")]: existing("dyn.popups.toast_seconds", "dynamic/l7/theme-popups.ts:37", {
    owner: "theme", number: { min: 2, max: 10, step: 0.1 }, absentOption: "",
  }),
};

const units = "NEEDS: units widget row placement for choice_units so this field can use the unit pair editor’s draft.";
const reveal = "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the saved gap and the empty limit group. The gap starts at 0.1 seconds on new parts.";
const afterRow = "NEEDS: L1-G3-11 to connect this catalogue row to the corresponding record-based field in the After an answer editor.";

export const part: EntrySpecPart = {
  entry,
  bindings,
  pendingReasons: {
    [control("pre-picked-answers")]: "NEEDS: validated multi-answer defaults and a picker for this part’s saved answers. Section validation rejects props.defaultValue on Multi-select.",
    [control("keep-only-this-answer-answers-and-other-last-when-shuffled")]: "NEEDS: K5a-02 default-on toggle. An absent setting keeps special answers last and the first Off edit must store false.",
    [control("custom-pair-first-unit-saved-second-unit")]: units,
    [control("follow-the-unit-picked-on")]: units,
    [control("units-for-these-answers/start-in")]: units,
    [control("countries-that-start-in-the-second-unit")]: units,
    [control("switch-sits")]: "NEEDS: L5a-06 / K5a-03 validation and projection of units.switch_place for choice parts.",
    [control("unit-switch-on-the-page")]: "NEEDS: L5a-06 / K5a-04 validation and projection of units.switch_look for choice parts, including Text links.",
    [control("style/width")]: "NEEDS: canvas drag measurement for the Custom width option.",
    [control("picked-answer-looks")]: "NEEDS: a stored Multi-select Outline option alongside the existing wash and mark overrides.",
    [control("picked-answer-colour")]: "NEEDS: a theme-role override consumed by selected Multi-select cards. The buttonBackground override paints answer buttons.",
    [control("question-label-on-the-page")]: "NEEDS: a separate catalogue row wired to the label field in the On phones layout editor, including removal of the last choice_look setting.",
    [control("show-each-answer-s-small-line-under-its-label")]: "NEEDS: Multi-select subtitle visibility. Cards always draw a saved subtitle and choice_look.subtitles is restricted to ButtonAnswerGroup.",
    [control("icon-colour")]: "NEEDS: a Multi-select icon colour role consumed by the renderer. The current iconColor override applies to native icon and picture grids.",
    [control("answer-text-colour")]: "NEEDS: a theme-role picker that replaces a saved choice_text.text_color_hex when the operator selects a role.",
    [control("more-style/height")]: "NEEDS: canvas drag measurement for the Custom height option.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: a placement action that assigns one layout.row to the adjacent parts and enforces the three-part limit.",
    [control("answers-come-in")]: reveal,
    [control("animation/gap-between-answers")]: reveal,
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 / K5a-10 validation and projection of answer_motion.wrong.",
    [control("pop-up-to-open")]: afterRow,
    [control("only-after-these-answers")]: afterRow,
    [control("then-go-to")]: "NEEDS: K5a-11 picker for a screen from this funnel. Multi-select stores one destination for Any answer under go_to.*.",
    [control("message-per-answer")]: afterRow,
  },
  // The Multi-select tile already maps MultiChoiceCardGroup in parts-questions.ts.
  typeMap: {},
};
