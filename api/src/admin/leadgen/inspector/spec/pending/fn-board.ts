import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-board (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-board/funnel/funnel-name": funnel,
  "fn-board/funnel/default-funnel-for-visitors-no-rule-sends-elsewhere": funnel,
  "fn-board/funnel/arrange": funnel,
  "fn-board/funnel/look": funnel,
  "fn-board/funnel/btns-7": funnel,
  "fn-board/pages-and-places/page": funnel,
  "fn-board/pages-and-places/section-in-a-page": funnel,
  "fn-board/pages-and-places/this-place-on-the-page-shows": funnel,
  "fn-board/pages-and-places/a-b-split-for-this-place": funnel,
  "fn-board/pages-and-places/by-rule-for-this-place": funnel,
  "fn-board/shared-first-page/use-a-shared-first-page-for-every-funnel": funnel,
  "fn-board/shared-first-page/sections-on-the-shared-page": funnel,
  "fn-board/shared-first-page/btns-3": funnel,
  "fn-board/funnel-settings/auction": funnel,
  "fn-board/funnel-settings/facebook-pixel-id": funnel,
  "fn-board/funnel-settings/opening-lander": funnel,
  "fn-board/funnel-settings/lander-headline": funnel,
  "fn-board/funnel-settings/lander-subheadline": funnel,
  "fn-board/funnel-settings/lander-picture": funnel,
  "fn-board/funnel-settings/base-visual-design": funnel,
  "fn-board/name-and-activity/name": funnel,
  "fn-board/name-and-activity/activity": funnel,
  "fn-board/name-and-activity/verticals": funnel,
  "fn-board/name-and-activity/reference-id": funnel,
};
