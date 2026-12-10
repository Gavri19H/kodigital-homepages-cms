import { flattenComponents, type LeadgenSectionContent } from "../../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import type { ScalarBinding } from "../../types";
import { PENDING_CONTROLS } from "../pending";
import type { EntrySpecPart } from "./shared";

const entry = "part-popup";
const view = "NEEDS: a stored pop-up field. The view opens on the pop-up section (display_mode popup), which has no field for this setting.";
const question = "NEEDS: a binding from the section view into the section's own question part. That part holds the question, its answers and its connector field, and opens in its own question panel.";
const rule = "NEEDS: a row binding to this pop-up's rule in quote-area:popups (the rule whose popup is this section).";
const appearance = `${entry}/animation/how-it-appears`;

// The saved theme's pop-up settings these rows name in the key index (K7b-23 and K7b-24 back them).
// dynamic/l7/theme-popups.ts popupThemeValues keeps takes 0.1–2 s and page_behind dims / dims_blurs; absent = Dims, no set time.
function themeKey(id: string, rest: Partial<ScalarBinding>): ScalarBinding {
  const key = KEYS_7B.find(item => item.id === id);
  if (!key || key.record !== "theme") throw new Error(`Missing theme key ${id}`);
  return { kind: "scalar", owner: "theme", key: key.id, path: key.path, ...rest };
}

export const part: EntrySpecPart = {
  entry,
  // l7/show-as.ts:23–34 stores display_mode on the section. Its children keep their ordinary part entries.
  bindings: {
    [`${entry}/animation/takes`]: themeKey("K7b-23", { number: { min: 0.1, max: 2, step: 0.1 } }),
    [`${entry}/animation/page-behind`]: themeKey("K7b-24", {
      absentOption: "Dims", valueMap: [{ option: "Dims and blurs", stored: "dims_blurs" }],
    }),
  },
  pendingReasons: {
    [`${entry}/content/question`]: question,
    [`${entry}/content/answers`]: question,
    [`${entry}/content/save-the-answer-as`]: question,
    [`${entry}/content/other-parts-in-the-pop-up`]: view,
    [`${entry}/content/values-from-answers`]: view,
    [`${entry}/content/advanced/part-id`]: view,
    [`${entry}/content/advanced/raw-part-data`]: view,
    [`${entry}/content/advanced/saved-looks`]: view,
    [`${entry}/style/buttons-in-the-pop-up`]: question,
    [`${entry}/style/button-look`]: `${view} The section's ContinueButton owns K7b-11 in the Button panel.`,
    [`${entry}/style/shape`]: rule,
    [`${entry}/style/panel-colour`]: rule,
    [`${entry}/style/close-button`]: `${view} K7b-27 belongs to the saved theme.`,
    [`${entry}/style/more-placement/width-in-its-row`]: view,
    [`${entry}/style/more-placement/height`]: view,
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: view,
    [`${entry}/style/more-placement/fine-tune-position-up-to-48-px-each-way`]: view,
    [`${entry}/style/more-placement/pull-up-over-the-part-above`]: view,
    [`${entry}/style/more-placement/space-above-and-below-overrides-the-section-gap`]: view,
    [`${entry}/style/look-for-the-whole-funnel`]: view,
    [appearance]: `${view} ${PENDING_CONTROLS[appearance]}`,
    [`${entry}/animation/how-it-leaves`]: view,
    [`${entry}/action/opens-when`]: rule,
    [`${entry}/action/how-often`]: rule,
    [`${entry}/action/pauses-while-open`]: `${view} Each moving part holds its pause setting.`,
    [`${entry}/action/after-an-answer`]: view,
    [`${entry}/action/if-another-pop-up-is-open`]: `${rule} Its key is K7b-25.`,
    [`${entry}/action/show-when`]: rule,
    [`${entry}/action/events-it-sends`]: view,
    [`${entry}/action/name-in-reports`]: view,
  },
  typeMap: {},
};

export function popupQuestionOf(content: LeadgenSectionContent): { qid: string; type: string } | null {
  const question = flattenComponents(content.components).find(
    part => part && COMPONENT_CATALOG[part.type]?.category === "question",
  );
  return question ? { qid: question.question_id, type: question.type } : null;
}
