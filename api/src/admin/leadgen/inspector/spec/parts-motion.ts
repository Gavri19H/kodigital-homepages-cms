import type { LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { L2_KEYS, type AfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { groups as afterAnswerEditors } from "../../dynamic/l2/after-answer";
import { allControlsOf } from "../engine";
import type { SpecFile } from "../types";

const entries = [
  "part-loading-steps",
  "part-ring-loader",
  "part-line-chart",
  "part-bars-chart",
  "part-cycle",
  "part-scale",
  "part-rating",
  "part-reviews",
  "part-timer",
  "part-in-page-progress",
  "part-answer-toast",
  "part-scratch",
  "part-popup",
  "part-plan-stages",
  "part-story",
] as const;

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings: {},
  pending: allControlsOf(entries),
};

export const typeMap: Readonly<Record<string, string>> = {};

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
