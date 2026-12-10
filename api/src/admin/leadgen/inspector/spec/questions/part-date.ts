import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding, WidgetBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-date";
const controls = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = controls.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one Date control named "${leaf}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "colour" | "lock"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function choices(values: Record<string, string>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

function dateBound(id: ControlId, bound: "min" | "max"): WidgetBinding {
  return { kind: "widget", widget: "date", config: { use: bound, bound }, covers: [id], owns: [`props.${bound}`] };
}

const earliest = control("earliest-date");
const latest = control("latest-date");
const values = control("values-from-answers");
const labelVisibility = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offerMap = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("question-label")]: existing("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
    [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:514", { absentOption: "" }),
    [control("help-line-under-the-box")]: existing("props.helper", "ui-section-studio.ts:514", { absentOption: "" }),
    [earliest]: dateBound(earliest, "min"),
    [latest]: dateBound(latest, "max"),
    [control("if-the-date-is-outside-the-limits-say")]: existing("props.error_text", "ui-section-studio.ts:10706", { absentOption: "" }),
    [control("add-a-no-specific-date-answer")]: {
      kind: "scalar", owner: "part", path: "props.dyn.date_look.add_no_specific", key: "K5b-15", seed: "drawn",
    },
    [control("its-label")]: {
      kind: "scalar", owner: "part", path: "props.dyn.date_look.no_date_label", key: "K5b-16", absentOption: "",
    },
    [values]: { kind: "widget", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    [control("look")]: {
      kind: "scalar", owner: "part", path: "props.dyn.date_look.look", key: "K5b-19", absentOption: "One box with calendar",
      valueMap: choices({
        "Day · Month · Year boxes": "day_month_year_boxes",
        "Scroll wheels": "scroll_wheels",
        "Calendar on the page": "calendar_on_page",
        "Year only": "year_only",
      }),
    },
    [control("clear-button-in-the-box")]: {
      kind: "scalar", owner: "part", path: "props.dyn.input_look.clear_button_box", key: "K5b-17", seed: "drawn",
    },
    [control("date-order")]: {
      kind: "scalar", owner: "part", path: "props.dyn.date_look.date_order", key: "K5b-18", seed: "drawn",
      valueMap: choices({
        "Day / Month / Year": "day_month_year",
        "Month / Day / Year": "month_day_year",
        "By the visitor’s country": "by_country",
      }),
    },
    [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
    }),
    [control("corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
    }),
    [control("border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
    }),
    [control("text-in-the-box")]: {
      kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05", seed: "drawn",
      // Left is also a valid saved value. Selecting it restores the inherited alignment.
      absentOption: "Left", valueMap: choices({ Left: "left", Centre: "centre" }),
    },
    // Showing the label again must remove choice_look when label was its only field.
    [labelVisibility]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      covers: [labelVisibility], owns: ["props.dyn.choice_look"],
    },
    [control("icon-colour")]: existing("design_overrides.iconColor", "components/content-schema.ts:200", {
      colour: "theme-role", absentOption: "Theme: Muted text",
    }),
    [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
    }),
    [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    [control("when-the-live-line-appears")]: {
      kind: "scalar", owner: "part", key: "K5b-08", path: "props.dyn.live_line.live_line_appears",
      valueMap: choices({ None: "none", "Fade up": "fade_up", "Slide down": "slide_down" }),
    },
    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10658", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10655"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
    },
    [offerMap]: {
      kind: "widget", widget: offerMapWidget, owner: "section", covers: [offerMap], owns: ["answer_maps"], config: { use: offerMapWidget },
    },
    // Switching back to Wait for Continue also clears the wildcard destination, while retaining independent settings.
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: {
    [control("kind-of-answer")]: "NEEDS: L1-G3-10 follow-up for the Studio's eight answer formats. The catalogue select lists no options, and check 5 rejects every swap option on it.",
    [control("line")]: "NEEDS: L5b-22 (K5b-06) and a live-line editor that stores picked calculation references with the text.",
    [control("icon-in-the-box")]: "NEEDS: the Studio leading-icon picker for props.icon. The catalogue select has no options for a value map.",
    [control("saved-looks")]: "NEEDS: L1-G3-6 handlers for Apply a saved look and Save this look.",
    [control("width")]: "NEEDS: the canvas width picker for design_overrides.size.width. Custom (drag the edge) stores the measured pixel width.",
    [control("height")]: "NEEDS: the canvas height picker for design_overrides.size.height. Custom (drag the edge) stores the measured pixel height.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio row-pairing action. It assigns a shared row to neighbouring parts and enforces the three-part limit.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) to validate and project wrong-answer motion on Date.",
    [control("then-go-to")]: "NEEDS: L1-G3-11 destination picker for K5a-11. The typed answer stores a screen public ID under the wildcard in after_answer.go_to.",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 (K5a-20) and a message editor that preserves the picked variable spans.",
  },
  // The Date tile in parts-questions.ts already maps DateQuestion to this entry.
  typeMap: {},
};
