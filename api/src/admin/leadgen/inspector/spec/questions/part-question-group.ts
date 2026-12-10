import { allControlsOf, std } from "../../engine";
import type { ReadOnlyBinding } from "../../types";
import { WIDGET_ID as offerMap } from "../../widgets/offer-map";
import type { EntrySpecPart } from "./shared";

const entry = "part-question-group";
const ids = allControlsOf([entry]);
function control(leaf: string): string {
  const matches = ids.filter(id => id.endsWith("/" + leaf));
  if (matches.length !== 1) throw new Error(`Expected one QuestionGrid control named "${leaf}".`);
  return matches[0]!;
}

const perQuestion: ReadOnlyBinding = {
  kind: "readonly", source: "computed", describe: "Each question has its own — set it in Questions in this group",
};
const gridEditor = "NEEDS: grid per-question widget (legacy-dom over renderGridQuestionsEditor)";
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...std(entry),
    [control("look")]: {
      kind: "scalar", owner: "part", forTypes: ["QuestionGrid"], key: "K5b-32", path: "props.dyn.group_look.look",
      valueMap: [
        { option: "Label left, answer right", stored: "label_left_right" },
        { option: "Label above", stored: "label_above" },
        { option: "2 per row", stored: "two_per_row" },
      ],
    },
    [control("space-between-questions")]: {
      kind: "scalar", owner: "part", path: "props.gap", key: "existing:props.gap (ui-section-studio.ts:2257)",
      absentOption: "Medium",
      valueMap: [
        { option: "Extra small", stored: "xs" }, { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
        { option: "Large", stored: "l" }, { option: "Extra large", stored: "xl" },
      ],
    },
    [control("line-between-questions")]: {
      kind: "scalar", owner: "part", forTypes: ["QuestionGrid"], key: "K5b-33",
      path: "props.dyn.group_look.line_between_questions", seed: "drawn",
    },
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    [control("when-a-hidden-question-appears")]: {
      kind: "scalar", owner: "part", forTypes: ["QuestionGrid"], key: "K7b-02",
      path: "props.dyn.motion.hidden_question_appears", absentOption: "None", seed: "drawn",
      valueMap: [
        { option: "None", stored: "none" }, { option: "Slide down", stored: "slide_down" }, { option: "Fade", stored: "fade" },
      ],
    },
    [control("save-the-answer-as")]: perQuestion,
    [control("must-be-answered")]: perQuestion,
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
    },
    [control("if-it-is-not-answered-say")]: {
      kind: "scalar", owner: "part", key: "K5b-04", path: "props.dyn.messages.if_not_answered", absentOption: "",
    },
    [mapping]: {
      kind: "widget", owner: "section", widget: offerMap, config: { use: offerMap }, covers: [mapping], owns: ["answer_maps"],
    },
    // Going back to Wait for Continue also clears the old destination and keeps independent message settings.
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: "after_answer" }, covers: [afterAnswer], owns: ["props.dyn.after_answer"],
    },
  },
  pendingReasons: {
    [control("questions-in-this-group")]: gridEditor,
    [control("per-question")]: gridEditor,
    [control("show-how-many-when")]: gridEditor,
    [control("saved-looks")]: "NEEDS: Studio actions to apply and save a part look.",
    [control("height")]: "NEEDS: a QuestionGrid height picker that gets custom_px from dragging the canvas edge.",
    [control("side-by-side-with-the-next-part")]: "NEEDS: a Studio row action that updates both neighbours and enforces the three-part limit.",
    [control("when-the-answer-is-wrong")]: "NEEDS: L5a-07 (K5a-10) validation and projection of answer_motion.wrong on QuestionGrid.",
    [control("then-go-to")]: "NEEDS: a funnel screen picker for K5a-11 that saves the screen public ID under after_answer.go_to['*'].",
    [control("message-when-the-answer-is-valid")]: "NEEDS: a SpanText editor for K5a-20 that saves message_valid with its picked variables and clears the complete message.",
  },
  // The tile in parts-questions.ts maps QuestionGrid to this entry.
  typeMap: {},
};
