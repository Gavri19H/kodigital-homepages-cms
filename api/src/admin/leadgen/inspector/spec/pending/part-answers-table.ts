import type { ControlId } from "../../types";
import { questions } from "./reasons";

// Shared reason rows of part-answers-table (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-answers-table/content/answers": questions,
  "part-answers-table/content/answer-details-open-a-row/title": questions,
  "part-answers-table/content/answer-details-open-a-row/small-line-under-the-label": questions,
  "part-answers-table/content/answer-details-open-a-row/longer-description": questions,
  "part-answers-table/content/answer-details-open-a-row/badge": questions,
  "part-answers-table/content/answer-details-open-a-row/picture-or-icon": questions,
  "part-answers-table/content/answer-details-open-a-row/btns-6": questions,
  "part-answers-table/content/answer-details-open-a-row/picture-description": questions,
  "part-answers-table/content/answer-details-open-a-row/screen-reader-label": questions,
  "part-answers-table/content/answer-details-open-a-row/label-in-the-second-unit": questions,
  "part-answers-table/content/answer-details-open-a-row/clears-the-other-answers-multi-select": questions,
  "part-answers-table/content/answer-details-open-a-row/turned-off-shown-can-t-be-picked": questions,
  "part-answers-table/content/answer-details-open-a-row/value-sent-to-each-offer": questions,
  "part-answers-table/content/answer-details-open-a-row/date-rule": questions,
  "part-answers-table/content/answer-details-open-a-row/how-many": questions,
  "part-answers-table/content/answer-details-open-a-row/message-after-this-answer": questions,
  "part-answers-table/content/answer-details-open-a-row/next-screen-after-this-answer": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/size": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/colour": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/text-colour": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/text": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/text-alignment": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/picked-look": questions,
  "part-answers-table/content/answer-details-open-a-row/this-answer-s-own-style/btns-7": questions,
  "part-answers-table/content/row-tools": questions,
  "part-answers-table/content/locked-values/saved-value-name-in-reports-and-saved-as-name": questions,
  "part-answers-table/style/show-saved-values-on-the-preview-editor-only": questions,
  "part-answers-table/style/show-which-offer-each-answer-reaches-editor-only": questions,
  "part-answers-table/action/where-each-answer-goes": questions,
  "part-answers-table/action/answers-drive-routing": questions,
};
