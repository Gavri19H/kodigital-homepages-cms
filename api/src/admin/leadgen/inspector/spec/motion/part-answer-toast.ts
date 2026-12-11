import type { LeadgenComponentNode } from "../../../../../public/leadgen/components/content-schema";
import { L2_KEYS, type AfterAnswer } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { groups as afterAnswerEditors } from "../../../dynamic/l2/after-answer";
import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import type { Binding, ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { TOAST_COVERS, TOAST_ROW } from "../../widgets/r6/p11-ids";

const entry = "part-answer-toast";
const messages = `${entry}/content/message-for-each-answer`;

// K7b-21 (dynamic/l2/after-answer.ts readAfterAnswer accepts message / tick / none; absent = From the message).
const iconKey = KEYS_7B.find(key => key.id === "K7b-21")!;
const icon: ScalarBinding = {
  kind: "scalar", owner: "part", key: iconKey.id, path: iconKey.path, absentOption: "From the message",
  valueMap: [{ option: "Tick", stored: "tick" }, { option: "None", stored: "none" }],
};

// The view opens on the question itself (outline "Answer toast" row, + Answer toast). The question's own
// after_answer editor (admin dynamic/l2/after-answer.ts) draws and collects the message per answer, Then, the
// delay, the pop-up and its answers, and keeps the icon it does not draw.
// Z2: "After an answer to" (a select of this screen's questions, the open one selected) is drawn by the toast's own
// widget below (TOAST_COVERS); picking another question opens that question's toast.
const bindings: Record<string, Binding> = {
  [messages]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, owns: ["props.dyn.after_answer"],
    covers: [messages, `${entry}/action/then`, `${entry}/action/move-on-after`,
      `${entry}/action/pop-up-when-open-a-pop-up`, `${entry}/action/only-after-these-answers`],
  },
  [`${entry}/content/advanced/part-id`]: { kind: "readonly", source: "computed", describe: "question_id" },
  [`${entry}/style/icon`]: icon,
  // R6-P11: the toast's own look, placement, motion and actions, stored on the same question at props.dyn.answer_toast
  // (keys/r6-p11.ts KR6-P11-05..20, dynamic/r6-p11/toast-model.ts); absent = the funnel default (Short messages).
  [TOAST_ROW]: {
    kind: "widget", owner: "part", widget: "r6-p11-2", covers: [TOAST_ROW, ...TOAST_COVERS],
    owns: ["props.dyn.answer_toast", "props.dyn.after_answer"],
  },
};

export const part: EntrySpecPart = {
  entry,
  bindings,
  pendingReasons: {},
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
