import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-board (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-board/funnel/funnel-name": funnel,
  "fn-board/funnel/default-funnel-for-visitors-no-rule-sends-elsewhere": funnel,
  "fn-board/funnel/arrange": funnel,
  "fn-board/funnel/look": funnel,
  "fn-board/pages/page": funnel,
  "fn-board/pages/section-in-a-page": funnel,
  "fn-board/pages/this-place-on-the-page-shows": funnel,
  "fn-board/pages/a-b-split-for-this-place": funnel,
  "fn-board/pages/by-rule-for-this-place": funnel,
  "fn-board/first-page/use-a-shared-first-page-for-every-funnel": funnel,
  "fn-board/first-page/sections-on-the-shared-page": funnel,
  "fn-board/first-page/btns-3": funnel,
  "fn-board/settings/auction": funnel,
  "fn-board/settings/facebook-pixel-id": funnel,
  "fn-board/settings/opening-lander": funnel,
  "fn-board/settings/lander-headline": funnel,
  "fn-board/settings/lander-subheadline": funnel,
  "fn-board/settings/base-visual-design": funnel,
};
