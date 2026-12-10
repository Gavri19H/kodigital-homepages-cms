import type { ControlId } from "../../types";
import { questions } from "./reasons";

// M07 — Answer messages + answer motion. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-choice/animation/answers-come-in":
    "NEEDS: a Choice editor for K5a-05 and K5a-06. All together must clear both reveal and gap. The current Limits editor also offers container-only settings.",
  "part-choice/animation/gap-between-answers":
    "NEEDS: a Choice editor for K5a-05 and K5a-06. All together must clear both reveal and gap. The current Limits editor also offers container-only settings.",
  "part-choice/action/message-after-an-answer/message-per-answer":
    "NEEDS: after_answer row support in the dynamic group adapter. After an answer already exposes this setting.",
  "part-picture-answers/animation/answers-come-in":
    "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the group and its gap. A gap alone fails validation.",
  "part-picture-answers/animation/gap-between-answers":
    "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the group and its gap. A gap alone fails validation.",
  "part-picture-answers/action/message-after-an-answer/message-per-answer":
    "NEEDS: L1-G3-11 to connect this catalogue row to the after_answer editor and its answer or screen choices.",
  "part-multi-select/animation/answers-come-in":
    "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the saved gap and the empty limit group. The gap starts at 0.1 seconds on new parts.",
  "part-multi-select/animation/gap-between-answers":
    "NEEDS: K5a-05/K5a-06 choice reveal editor. All together must clear the saved gap and the empty limit group. The gap starts at 0.1 seconds on new parts.",
  "part-multi-select/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 / K5a-10 validation and projection of answer_motion.wrong.",
  "part-multi-select/action/message-after-an-answer/message-per-answer":
    "NEEDS: L1-G3-11 to connect this catalogue row to the corresponding record-based field in the After an answer editor.",
  "part-yes-no/action/message-after-an-answer/message-per-answer":
    "NEEDS: L1-G3-11. The after_answer editor collects this setting with its mode. Its separate catalogue row needs to forward edits to that editor.",
  "part-dropdown/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) to validate and project wrong on Dropdown.",
  "part-dropdown/action/message-after-an-answer/message-per-answer":
    "NEEDS: after_answer widget support for forwarding this catalogue row to its editor inside After an answer.",
  "part-number/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) Number wrong-answer motion validator and projection.",
  "part-number/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 (K5a-20) and L1-G3-15 editor for the message and its variable spans.",
  "part-slider/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 (K5a-20) validation and a message editor that preserves variable spans.",
  "part-date/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) to validate and project wrong-answer motion on Date.",
  "part-date/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 (K5a-20) and a message editor that preserves the picked variable spans.",
  "part-email/animation/when-the-answer-is-valid":
    "NEEDS: L5a-09 validator and visitor support for K5a-21 on Email.",
  "part-email/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 validator and visitor support for K5a-10 on Email.",
  "part-email/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 and a SpanText editor for K5a-20 that retains the picked variables.",
  "part-phone/animation/when-the-answer-is-valid":
    "NEEDS: K5a-21 Phone visitor projection",
  "part-phone/animation/when-the-answer-is-wrong":
    "NEEDS: K5a-10 Phone visitor projection",
  "part-phone/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: K5a-20 Phone visitor projection",
  "part-name/animation/when-the-answer-is-valid":
    "NEEDS: L5a-09 (K5a-21) to validate and project answer_motion.valid on NameFieldsGroup.",
  "part-name/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) to validate and project answer_motion.wrong on NameFieldsGroup.",
  "part-name/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 (K5a-20) and a SpanText editor that preserves message_valid's variable spans.",
  "part-address/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 validation, projection and SpanText editing for K5a-20.",
  "part-zip/animation/when-the-answer-is-valid":
    "NEEDS: L5a-09 (K5a-21) ZIP answer-motion validator and projection.",
  "part-zip/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) ZIP answer-motion validator and projection.",
  "part-zip/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 (K5a-20) validator, projection and SpanText editor for after_answer.message_valid.",
  "part-free-text/animation/when-the-answer-is-valid":
    "NEEDS: L5a-09 validator and projection for K5a-21.",
  "part-free-text/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 validator and projection for K5a-10.",
  "part-free-text/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 validator, projection and SpanText editor for K5a-20.",
  "part-amount/animation/when-the-answer-is-valid":
    "NEEDS: L5a-09 validation and projection of K5a-21 on Amount.",
  "part-amount/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 validation and projection of K5a-10 on Amount.",
  "part-amount/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 validation and projection of K5a-20 and a message editor that preserves variable spans.",
  "part-car/animation/answers-come-in":
    "NEEDS: K5a-05/K5a-06 answer reveal editor. All together must clear both the reveal and gap. Dropdowns currently reject limit.",
  "part-car/animation/gap-between-answers":
    "NEEDS: K5a-05/K5a-06 answer reveal editor. All together must clear both the reveal and gap. Dropdowns currently reject limit.",
  "part-car/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 / K5a-10 wrong-answer motion validator.",
  "part-car/action/message-after-an-answer/message-per-answer":
    "NEEDS: vehicle answer IDs for the per-answer message editor and validator. They currently read typed choices.",
  "part-tick-box/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: L5a-10 K5a-20 valid-message SpanText editor and projection on consent.",
  "part-question-group/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) validation and projection of answer_motion.wrong on QuestionGrid.",
  "part-question-group/action/message-after-the-answer/message-when-the-answer-is-valid":
    "NEEDS: a SpanText editor for K5a-20 that saves message_valid with its picked variables and clears the complete message.",
  "part-contact/animation/when-the-answer-is-wrong":
    "NEEDS: L5a-07 (K5a-10) validation and projection of answer_motion.wrong on Stack.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-choice/animation/answers-come-in": questions,
  "part-choice/animation/gap-between-answers": questions,
  "part-choice/action/message-after-an-answer/message-per-answer": questions,
  "part-picture-answers/animation/answers-come-in": questions,
  "part-picture-answers/animation/gap-between-answers": questions,
  "part-picture-answers/action/message-after-an-answer/message-per-answer": questions,
  "part-multi-select/animation/answers-come-in": questions,
  "part-multi-select/animation/gap-between-answers": questions,
  "part-multi-select/animation/when-the-answer-is-wrong": questions,
  "part-multi-select/action/message-after-an-answer/message-per-answer": questions,
  "part-yes-no/action/message-after-an-answer/message-per-answer": questions,
  "part-dropdown/animation/when-the-answer-is-wrong": questions,
  "part-dropdown/action/message-after-an-answer/message-per-answer": questions,
  "part-number/animation/when-the-answer-is-wrong": questions,
  "part-number/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-slider/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-date/animation/when-the-answer-is-wrong": questions,
  "part-date/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-email/animation/when-the-answer-is-valid": questions,
  "part-email/animation/when-the-answer-is-wrong": questions,
  "part-email/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-phone/animation/when-the-answer-is-valid": questions,
  "part-phone/animation/when-the-answer-is-wrong": questions,
  "part-phone/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-name/animation/when-the-answer-is-valid": questions,
  "part-name/animation/when-the-answer-is-wrong": questions,
  "part-name/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-address/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-zip/animation/when-the-answer-is-valid": questions,
  "part-zip/animation/when-the-answer-is-wrong": questions,
  "part-zip/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-free-text/animation/when-the-answer-is-valid": questions,
  "part-free-text/animation/when-the-answer-is-wrong": questions,
  "part-free-text/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-amount/animation/when-the-answer-is-valid": questions,
  "part-amount/animation/when-the-answer-is-wrong": questions,
  "part-amount/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-car/animation/answers-come-in": questions,
  "part-car/animation/gap-between-answers": questions,
  "part-car/animation/when-the-answer-is-wrong": questions,
  "part-car/action/message-after-an-answer/message-per-answer": questions,
  "part-tick-box/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-question-group/animation/when-the-answer-is-wrong": questions,
  "part-question-group/action/message-after-the-answer/message-when-the-answer-is-valid": questions,
  "part-contact/animation/when-the-answer-is-wrong": questions,
};
