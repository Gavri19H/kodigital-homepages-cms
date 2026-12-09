import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
  "part-iconlist",
  "part-trust",
  "part-legal",
  "part-older",
] as const;

function headlineBindings(entry: string, inheritedColour: string): Record<ControlId, Binding> {
  return {
    ...std(entry),
    // content-schema.ts:2481–2490. A row slot centres only with explicit layout.align
    // (presets.ts:6103 and default-funnel/styles.ts:1060–1062). Absence inherits placement.
    [`${entry}/style/alignment`]: {
      kind: "scalar", owner: "part", path: "layout.align", key: "existing:layout.align",
      valueMap: [
        { option: "Left", stored: "start" },
        { option: "Centre", stored: "center" },
        { option: "Right", stored: "end" },
      ],
    },
    // content-schema.ts:215–217,2390 and presets.ts:1233,1254. Existing hex overrides stay readable.
    [`${entry}/style/text-colour`]: {
      kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
      colour: "theme-role", absentOption: inheritedColour,
    },
    // dynamic/l3/options.ts:161–175 and dynamic/l3/text-image.ts:45–65. An authored {} enables count-up.
    [`${entry}/animation/count-up-when-shown`]: {
      kind: "scalar", owner: "part", path: "props.dyn.count_up", key: "existing:props.dyn.count_up",
      presence: { on: {} },
    },
  };
}

const bindings: Record<ControlId, Binding> = {
  ...headlineBindings("part-headline", "Theme: Text"),
  ...headlineBindings("part-subheadline", "Theme: Muted text"),
  "part-older/content/older-types-and-what-each-holds": {
    kind: "readonly", source: "computed", describe: "older-summary",
  },
  "part-older/content/btns-4": { kind: "action", action: "older-add-matching" },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

const sectionValues = "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.";
const highlights = "NEEDS: L6a-20 / L1-G4-21. The highlight validator and selected-text editor support TextBlock only.";
const countUpDetails = "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.";

function headlinePending(entry: string): Record<ControlId, string> {
  return {
    [`${entry}/content/values-from-answers/btns-1`]: sectionValues,
    [`${entry}/content/values-from-answers/values-used`]: sectionValues,
    [`${entry}/content/highlight-words/btns-1`]: highlights,
    [`${entry}/content/highlight-words/highlighted`]: highlights,
    [`${entry}/content/hide-on-this-screen-the-text-is-kept`]: "NEEDS: a Studio action to remove the bound node and keep the section text.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: L1-G4-2. Studio handlers must apply and save the selected part's look.",
    [`${entry}/style/size`]: "NEEDS: a stored per-part text size for the catalogue choices.",
    [`${entry}/style/width`]: "NEEDS: a width editor that supplies the pixel measurement for Custom (drag the edge).",
    [`${entry}/style/more-placement/height`]: "NEEDS: a height editor that supplies the pixel measurement for Custom (drag the edge).",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that updates both neighbouring parts' row membership.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no entry for this part.",
    [`${entry}/animation/count-up-time`]: countUpDetails,
  };
}

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    ...headlinePending("part-headline"),
    ...headlinePending("part-subheadline"),
    // ui-section-studio.ts:4577–4578,20743–20752. Bound nodes must keep their single section text store.
    "part-headline/content/headline": "NEEDS: L1-G4-8. The Studio section provider must read and write headline_text through the headline strip.",
    "part-subheadline/content/subheadline": "NEEDS: L1-G4-8. The Studio section provider must read and write subheadline_text through the subheadline strip.",
    "part-headline/style/weight": "NEEDS: L6a-21. K6a-03 exists, but the text_look.weight validator has yet to land.",
    "part-headline/style/look": "NEEDS: a stored value for With a line under. K6a-04 declares plain and band.",
    "part-subheadline/style/look": "NEEDS: a stored value for Small capitals. K6a-04 declares plain and strong.",
    "part-headline/animation/count-up-from": countUpDetails,
    "part-headline/animation/several-numbers": countUpDetails,
    "part-highlight/content/several-stats":
      "Chips emit data-insp-option (render.ts:233). X04 dispatches actions from data-insp-action buttons (engine.ts:1329). " +
      "Studio insert applies defaultProps only to the Stack (ui-section-studio.ts:7046–7054). " +
      "BigNumber children need a number seed (highlight/model.ts:170, conductor register row).",
  },
};

// content-schema.ts:114–122 maps these stored types to the two canonical section binds.
export const typeMap: Readonly<Record<string, string>> = {
  QuestionHeadline: "part-headline",
  Subheadline: "part-subheadline",
};

export function severalStatsInsertArgs(selected: { type: string; question_id?: string } | null, option: string) {
  if (selected?.type !== "BigNumber" || !selected.question_id) return null;
  if (option !== "Two side by side" && option !== "Three side by side") return null;
  const count = option === "Two side by side" ? 2 : 3;
  return [
    "Stack", { where: "after", ref: selected.question_id },
    Array<string>(count).fill(selected.type), { direction: "horizontal" },
  ] as const;
}
