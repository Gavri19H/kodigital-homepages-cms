import { allControlsOf, std } from "../../engine";
import type { ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMap } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-zip";
const ids = allControlsOf([entry]);

function control(leaf: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one ZIP control named "${leaf}".`);
  return matches[0]!;
}

function field(path: string, source: string, options: Pick<ScalarBinding, "absentOption" | "valueMap" | "lock" | "seed"> = {}): ScalarBinding {
  const key = source.startsWith("K") ? source : `existing:${path} (${source})`;
  return { kind: "scalar", owner: "part", path, key, ...options };
}

function choices(values: Record<string, string>): NonNullable<ScalarBinding["valueMap"]> {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const labelOnPage = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const checkWithMaps = control("check-with-google-maps");
const afterAnswer = control("after-the-answer");
// These are the original Studio inputs watched by collectMapsJob and collectMapsFill.
const mapsRows = {
  [control("check-the-zip-is-real")]: '[data-maps-job="validate"]',
  [control("use-in-the-auction")]: '[data-maps-job="auction"]',
  [control("suggest-while-typing")]: '[data-maps-job="autocomplete"]',
  [control("also-fill-these-questions")]: "[data-maps-fills-block]",
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("question-label")]: field("props.label", "ui-section-studio.ts:3012", { absentOption: "" }),
    [control("placeholder")]: field("props.placeholder", "ui-section-studio.ts:515", { absentOption: "" }),
    [control("help-line-under-the-box")]: field("props.helper", "ui-section-studio.ts:515", { absentOption: "" }),
    [control("if-the-answer-is-wrong-say")]: field("props.error_text", "ui-section-studio.ts:10712", { absentOption: "" }),
    [control("show-the-town-under-the-box")]: field("props.dyn.zip_town.show_town_under", "K5b-28", { seed: "drawn" }),

    [control("box-height")]: field("design_overrides.size.height", "components/content-schema.ts:592", {
      valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
    }),
    [control("style/corners")]: field("design_overrides.corners", "components/content-schema.ts:561", {
      absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
    }),
    [control("style/border")]: field("design_overrides.border_color", "components/content-schema.ts:565", {
      absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
    }),
    [control("text-in-the-box")]: field("props.dyn.input_look.text_box", "K5b-05", {
      // Left clears an existing override. KEYS.md also specifies an explicit left seed for a new part.
      absentOption: "Left", seed: { value: "left" }, valueMap: choices({ Left: "left", Centre: "centre" }),
    }),
    // Show clears the last ZIP label setting. The group collector removes the empty group.
    [labelOnPage]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" },
      covers: [labelOnPage], owns: ["props.dyn.choice_look"],
    },
    [control("more-style/alignment")]: field("layout.align", "components/content-schema.ts:747", {
      valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
    }),
    [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },

    [control("save-the-answer-as")]: field("internal_field", "ui-section-studio.ts:10658", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: field("required", "ui-section-studio.ts:10655"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
    },
    [control("if-it-is-not-answered-say")]: field("props.dyn.messages.if_not_answered", "K5b-04", { absentOption: "" }),
    [mapping]: {
      kind: "widget", widget: offerMap, owner: "section", config: { use: offerMap }, covers: [mapping], owns: ["answer_maps"],
    },
    [checkWithMaps]: {
      kind: "widget", widget: "address", config: { use: "maps", rows: mapsRows },
      covers: [checkWithMaps, ...Object.keys(mapsRows)], owns: ["props.maps"],
    },
    // Returning to Wait for Continue also clears K5a-11's target. Keep other after-answer settings.
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" },
      covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: mechanismRows("part-zip", {
    [control("kind-of-answer")]: "NEEDS: Studio Accept options for the catalogue’s optionless select in conformance check 5, and swap selection by type on old ZIP parts without props.format.",
    [control("icon-in-the-box")]: "NEEDS: the Studio leading-icon picker for props.icon. This catalogue select declares no options for a conforming value map.",
    [control("style/look")]: "NEEDS: stored ZIP looks for Label inside, Box only and Underline. The ZIP renderer places an authored label above its input.",
    [control("more-style/icon-colour")]: "NEEDS: a theme-role override for the ZIP leading icon. Studio limits design_overrides.iconColor to card grids.",
  }, "INLINE"),
  // The ZIP tile supplies ZIPInputQuestion to the assembled type map.
  typeMap: {},
};
