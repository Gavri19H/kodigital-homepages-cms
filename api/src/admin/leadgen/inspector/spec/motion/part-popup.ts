import { flattenComponents, type LeadgenSectionContent } from "../../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { PENDING_CONTROLS } from "../pending";
import type { EntrySpecPart } from "./shared";

const entry = "part-popup";
const view = "NEEDS: L2-20 to open the pop-up section from the Studio outline (L1-G4-4).";
const question = `${view} The section's own question holds its answers and connector field.`;
const rule = `${view} This setting belongs to the selected rule in quote-area:popups.`;
const appearance = `${entry}/animation/how-it-appears`;

export const part: EntrySpecPart = {
  entry,
  // l7/show-as.ts:23–34 stores display_mode on the section. Its children keep their ordinary part entries.
  bindings: {},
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
    [`${entry}/animation/takes`]: `${view} K7b-23 belongs to the saved theme.`,
    [`${entry}/animation/how-it-leaves`]: view,
    [`${entry}/animation/page-behind`]: `${view} K7b-24 belongs to the saved theme.`,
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
