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
  "part-answers-table/content/answer-details-open-a-row/picture-description": questions,
  "part-answers-table/content/answer-details-open-a-row/screen-reader-label": questions,
  "part-answers-table/content/answer-details-open-a-row/label-in-the-second-unit": questions,
  "part-answers-table/content/answer-details-open-a-row/turned-off-shown-can-t-be-picked": questions,
  "part-answers-table/content/answer-details-open-a-row/message-after-this-answer": questions,
  "part-answers-table/content/locked-values/saved-value-name-in-reports-and-saved-as-name": questions,
  "part-answers-table/style/show-saved-values-on-the-preview-editor-only": questions,
  "part-answers-table/action/where-each-answer-goes": questions,
};
