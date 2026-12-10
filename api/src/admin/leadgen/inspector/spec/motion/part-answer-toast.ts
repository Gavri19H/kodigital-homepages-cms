import type { LeadgenComponentNode } from "../../../../../public/leadgen/components/content-schema";
import { L2_KEYS, type AfterAnswer } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { groups as afterAnswerEditors } from "../../../dynamic/l2/after-answer";
import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import type { Binding, ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-answer-toast";
const own = "NEEDS: a stored field of its own. The toast is the question's props.dyn.after_answer; it is not a separate part, so this";
const needsView = `${own} setting has nowhere to be stored.`;
const themeLook = `${own} look has no per-question field. The saved theme supplies the Short messages look, corners and position for every toast.`;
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
const bindings: Record<string, Binding> = {
  [`${entry}/content/after-an-answer-to`]: {
    kind: "readonly", source: "computed", path: "question_key", describe: "The question this toast follows",
  },
  [messages]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, owns: ["props.dyn.after_answer"],
    covers: [messages, `${entry}/action/then`, `${entry}/action/move-on-after`,
      `${entry}/action/pop-up-when-open-a-pop-up`, `${entry}/action/only-after-these-answers`],
  },
  [`${entry}/content/advanced/part-id`]: { kind: "readonly", source: "computed", describe: "question_id" },
  [`${entry}/style/icon`]: icon,
};

export const part: EntrySpecPart = {
  entry,
  bindings,
  pendingReasons: {
    "part-answer-toast/content/values-from-answers": `${needsView} The message editor above has its own + Variable.`,
    "part-answer-toast/content/advanced/raw-part-data": needsView,
    "part-answer-toast/content/advanced/saved-looks": needsView,
    "part-answer-toast/style/look": themeLook,
    "part-answer-toast/style/corners": themeLook,
    "part-answer-toast/style/position": themeLook,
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
