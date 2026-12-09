import { flattenComponents, type LeadgenComponentNode, type LeadgenSectionContent } from "../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../public/leadgen/components/registry";
import { L2_KEYS, type AfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { groups as afterAnswerEditors } from "../../dynamic/l2/after-answer";
import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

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

const bindings: Record<ControlId, Binding> = {
  "part-in-page-progress/style/done-steps": {
    kind: "scalar",
    owner: "part",
    path: "props.done_steps",
    key: "K7b-37",
    forTypes: ["InPageProgress"],
    absentOption: "Tick",
    valueMap: [
      { option: "Tick", stored: "tick" },
      { option: "Filled", stored: "filled" },
      { option: "Number stays", stored: "number" },
    ],
  },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    "part-line-chart/style/line-shape":
      "A valid line Visual may omit props.line (visual-model.ts:405). Writing only line.shape fails validateVisualProps " +
      "(visual-model.ts:270). The conductor register tracks the required complete-line write.",
  },
};

export const typeMap: Readonly<Record<string, string>> = {
  "Visual:line": "part-line-chart",
  InPageProgress: "part-in-page-progress",
};

export function popupQuestionOf(content: LeadgenSectionContent): { qid: string; type: string } | null {
  const question = flattenComponents(content.components).find(
    part => part && COMPONENT_CATALOG[part.type]?.category === "question",
  );
  return question ? { qid: question.question_id, type: question.type } : null;
}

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
