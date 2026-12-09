import type { LeadgenComponentNode } from "../../../../../public/leadgen/components/content-schema";
import { L2_KEYS, type AfterAnswer } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { groups as afterAnswerEditors } from "../../../dynamic/l2/after-answer";
import type { EntrySpecPart } from "./shared";

const needsView = "NEEDS: L2-20 to open the selected question's Answer toast view from the Studio outline (L1-G4-4).";
const themeLook = `${needsView} The saved theme supplies the Short messages look, corners and position.`;

export const part: EntrySpecPart = {
  entry: "part-answer-toast",
  bindings: {},
  pendingReasons: {
    "part-answer-toast/content/after-an-answer-to": needsView,
    "part-answer-toast/content/message-for-each-answer": needsView,
    "part-answer-toast/content/values-from-answers": needsView,
    "part-answer-toast/content/advanced/part-id": needsView,
    "part-answer-toast/content/advanced/raw-part-data": needsView,
    "part-answer-toast/content/advanced/saved-looks": needsView,
    "part-answer-toast/style/look": themeLook,
    "part-answer-toast/style/corners": themeLook,
    "part-answer-toast/style/position": themeLook,
    "part-answer-toast/style/icon": `${needsView} K7b-21 belongs to the question's after-answer settings.`,
    "part-answer-toast/style/more-placement/width-in-its-row": needsView,
    "part-answer-toast/style/more-placement/height": needsView,
    "part-answer-toast/style/more-placement/side-by-side-with-the-next-part": needsView,
    "part-answer-toast/style/more-placement/fine-tune-position-up-to-48-px-each-way": needsView,
    "part-answer-toast/style/more-placement/pull-up-over-the-part-above": needsView,
    "part-answer-toast/style/more-placement/space-above-and-below-overrides-the-section-gap": needsView,
    "part-answer-toast/style/look-for-the-whole-funnel": needsView,
    "part-answer-toast/animation/how-it-appears":
      `${needsView} The shared appearance binding matches the Slide in option set. This row requires a Rise from the bottom binding.`,
    "part-answer-toast/animation/stays-for": needsView,
    "part-answer-toast/animation/how-it-leaves": `${needsView} K7b-35 belongs to the saved theme's toast settings.`,
    "part-answer-toast/action/then": needsView,
    "part-answer-toast/action/move-on-after": needsView,
    "part-answer-toast/action/pop-up-when-open-a-pop-up": needsView,
    "part-answer-toast/action/only-after-these-answers": needsView,
    "part-answer-toast/action/events-it-sends": needsView,
    "part-answer-toast/action/show-when": needsView,
    "part-answer-toast/action/name-in-reports": needsView,
  },
  typeMap: {},
};

export function toastViewOf(node: LeadgenComponentNode): { questionId: string; answers: string[] } | null {
  const target = afterAnswerEditors.find(group => group.key === L2_KEYS.afterAnswer)?.target;
  if (target?.kind !== "component" || (target.forTypes !== "*" && !target.forTypes.includes(node.type))) return null;

  const dyn = node.props?.dyn as { after_answer?: AfterAnswer } | undefined;
  const action = dyn?.after_answer;
  if (action?.then !== "message_move" && action?.then !== "message_stay") return null;
  const messages = action.messages;
  if (!messages || typeof messages !== "object" || Array.isArray(messages) || !Object.keys(messages).length) return null;

  // The editor draws a row for every choice, even without a message (dynamic/l2/after-answer.ts:73,186).
  const answers = node.type === "TwoButtonYesNo" ? ["true", "false"] : (node.choices ?? []).map(choice => String(choice.value));
  return { questionId: node.question_id, answers };
}
