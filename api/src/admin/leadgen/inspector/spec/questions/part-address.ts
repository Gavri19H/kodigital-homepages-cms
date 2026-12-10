import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { Binding, ControlId, ScalarBinding } from "../../types";
import { WIDGET_ID as offerMapWidget } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-address";
const ids = allControlsOf([entry]);

function control(suffix: string): ControlId {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Address control ending in "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string, options: Partial<Pick<ScalarBinding, "valueMap" | "absentOption" | "colour" | "lock">> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

function choices(values: Record<string, string>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

const fields = control("address-boxes-drag-to-reorder");
const boxActions = control("content/boxes");
const boxMessage = control("message-when-a-box-is-wrong");
const maps = control("check-with-google-maps");
const mapsRows = {
  [control("check-the-address-is-real")]: '[data-maps-job="validate"]',
  [control("use-in-the-auction")]: '[data-maps-job="auction"]',
  [control("suggest-addresses-while-typing")]: '[data-maps-job="autocomplete"]',
  [control("also-fill-these-questions-from-the-checked-address")]: "[data-maps-fills-block]",
};
const label = control("question-label-on-the-page");
const requiredWhen = control("must-be-answered-only-when");
const offers = control("where-the-answer-goes");
const after = control("after-the-answer");

const bindings: Record<ControlId, Binding> = {
  ...std(entry),
  [control("content/question-label")]: existing("props.label", "ui-section-studio.ts:3013", { absentOption: "" }),
  [control("placeholder")]: existing("props.placeholder", "ui-section-studio.ts:517", { absentOption: "" }),
  [fields]: {
    kind: "widget", widget: "address", owns: ["props.fields"], covers: [fields, boxActions, boxMessage],
    config: { use: "boxes", rows: {
      [boxActions]: "[data-address-preset-plain], [data-address-add]",
      [boxMessage]: "[data-address-custom-validation]:not([hidden]) [data-address-field-pattern-message]",
    } },
  },
  [control("personal-data-store-it-scrambled-hashed")]: existing("props.pii", "ui-section-studio.ts:3026"),
  [control("layout-of-the-boxes")]: {
    kind: "scalar", owner: "part", path: "props.dyn.input_look.layout_boxes", key: "K5b-26", seed: "drawn",
    valueMap: choices({
      "Street, then city · state · ZIP": "street_then_city_state", "One under another": "one_under_another",
      "One box only": "one_box_only",
    }),
  },
  [control("box-height")]: existing("design_overrides.size.height", "components/content-schema.ts:592", {
    valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
  }),
  [control("style/corners")]: existing("design_overrides.corners", "components/content-schema.ts:561", {
    absentOption: "Funnel default", valueMap: choices({ Square: "sharp", Rounded: "rounded", Pill: "pill" }),
  }),
  [control("style/border")]: existing("design_overrides.border_color", "components/content-schema.ts:565", {
    absentOption: "Theme", valueMap: choices({ Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  }),
  [control("text-in-the-box")]: {
    kind: "scalar", owner: "part", path: "props.dyn.input_look.text_box", key: "K5b-05",
    // New parts start at Left. Returning an existing part to Left clears its override (l1/inputs.ts:65).
    seed: { value: "left" }, absentOption: "Left", valueMap: choices({ Left: "left", Centre: "centre" }),
  },
  // Showing a hidden label must remove an otherwise empty choice_look group. The Studio collector also keeps siblings.
  [label]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "choice_look" }, covers: [label], owns: ["props.dyn.choice_look"],
  },
  [control("icon-colour")]: existing("design_overrides.iconColor", "components/content-schema.ts:136", {
    colour: "theme-role", absentOption: "Theme: Muted text",
  }),
  [control("more-style/alignment")]: existing("layout.align", "components/content-schema.ts:747", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  [control("when-it-sits-in-a-row-with-other-parts")]: { kind: "action", action: "remove-from-row" },
  [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
  [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10659", {
    absentOption: "", lock: { fields: ["internal_field"], when: "live" },
  }),
  [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
  [requiredWhen]: {
    kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
  },
  [control("if-it-is-not-answered-say")]: {
    kind: "scalar", owner: "part", path: "props.dyn.messages.if_not_answered", key: "K5b-04", absentOption: "",
  },
  [offers]: {
    kind: "widget", widget: offerMapWidget, owner: "section", config: { use: offerMapWidget }, covers: [offers], owns: ["answer_maps"],
  },
  [maps]: {
    kind: "widget", widget: "address", config: { use: "maps", rows: mapsRows },
    covers: [maps, ...Object.keys(mapsRows)], owns: ["props.maps"],
  },
  // Leaving Go to a screen must clear its target map along with the mode (dynamic/l2/after-answer.ts:313).
  [after]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [after], owns: ["props.dyn.after_answer"],
  },
};

const pendingReasons: Record<ControlId, string> = {
  [control("kind-of-answer")]: "NEEDS: conformance support for the eight Studio type-swap options on a select with no catalogue option list.",
  [control("icon-in-the-box")]: "NEEDS: the Studio leading-icon picker for props.icon. This select has no catalogue option list for the validated icons.",
  [control("lookup-service")]: "NEEDS: a provider picker mapping Google Maps to props.provider = google (the renderer default) and preserving old providers. This select has no catalogue option list.",
  [control("advanced/saved-looks")]: "NEEDS: Studio actions for applying a saved look and saving this look.",
  [control("style/look")]: "NEEDS: Address look settings for Label inside, Box only and Underline. The part has no validated mapping for all four pictures.",
  [control("style/width")]: "NEEDS: the canvas width picker. Custom (drag the edge) stores the measured design_overrides.size.width.custom_px.",
  [control("more-style/height")]: "NEEDS: a measured custom height for design_overrides.size.height.custom_px.",
  [control("side-by-side-with-the-next-part")]: "NEEDS: the Studio row action that pairs neighbouring parts and enforces the three-part limit.",
  [control("then-go-to")]: "NEEDS: K5a-11 screen picker for the current funnel. The typed answer destination is after_answer.go_to[\"*\"].",
  [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 validation, projection and SpanText editing for K5a-20.",
};

// The registry reserves both keys before the answer_motion validator and visitor support land.
// A validator that silently ignores a field cannot make its catalogue control available.
function bindMotion(suffix: string, key: string, field: string, options: Record<string, string>, dependency: string) {
  const id = control(suffix);
  const group = dynOptionGroups().find(group => group.key === "answer_motion");
  const valueMap = choices(options);
  const type = "AddressAutocompleteQuestion";
  const ready = group && (group.forTypes === "*" || group.forTypes.includes(type)) && valueMap.every(({ stored }) => {
    const value = { [field]: stored };
    const node = { type, props: { dyn: { answer_motion: value } } };
    if (group.validate(value, node).length) return false;
    if (stored === "none") return true;
    const projected = group.project(value, node);
    if (field === "lookup_fills_boxes" && ![...group.packs, ...group.valuePacks?.(value) ?? []].includes("l1-inputs")) return false;
    return typeof projected === "object" && projected !== null && Reflect.get(projected, field) === stored;
  });
  if (ready) {
    bindings[id] = { kind: "scalar", owner: "part", key, path: `props.dyn.answer_motion.${field}`, valueMap, absentOption: "None", seed: "drawn" };
  } else {
    pendingReasons[id] = `NEEDS: ${dependency} to validate and project ${key} on Address.`;
  }
}
bindMotion("when-the-lookup-fills-the-boxes", "K5b-27", "lookup_fills_boxes",
  { None: "none", "Fill in one by one": "one_by_one", Fade: "fade" }, "5a answer_motion with the l1-inputs pack");
bindMotion("when-the-answer-is-wrong", "K5a-10", "wrong", { None: "none", Shake: "shake" }, "L5a-07");

export const part: EntrySpecPart = {
  entry, bindings, pendingReasons,
  // The Address tile supplies the AddressAutocompleteQuestion row in the assembled type map.
  typeMap: {},
};
