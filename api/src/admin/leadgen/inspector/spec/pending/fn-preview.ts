import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of fn-preview (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-preview/preview/preview-in": editor,
  "fn-preview/preview/device": editor,
  "fn-preview/preview/site-branding": editor,
  "fn-preview/preview/funnel-version": editor,
  "fn-preview/preview/show-the-page-frame-header-footer": editor,
  "fn-preview/preview/btns-6": editor,
  "fn-preview/play/btns-1": editor,
  "fn-preview/play/jump-to-screen": editor,
  "fn-preview/play/answers-while-playing": editor,
  "fn-preview/test-tools/show-the-part-as": editor,
  "fn-preview/test-tools/sample-answers": editor,
  "fn-preview/test-tools/btns-3": editor,
  "fn-preview/test-tools/show-where-each-answer-goes-offer-links": editor,
  "fn-preview/test-tools/events-that-would-fire": editor,
  "fn-preview/test-tools/btns-6": editor,
};
