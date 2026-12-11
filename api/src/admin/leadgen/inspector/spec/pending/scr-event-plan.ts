import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-event-plan (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-event-plan/grid/whole-row-or-column": offerScreens,
  "scr-event-plan/grid/show": offerScreens,
  "scr-event-plan/grid/screen-names-in-reports-same-field-as-screen-settings-name-i": offerScreens,
  "scr-event-plan/grid/question-names-used-as-fields-same-field-as-each-question-s-": offerScreens,
  "scr-event-plan/grid/pop-up-moments": offerScreens,
  "scr-event-plan/cell/event-name": offerScreens,
  "scr-event-plan/cell/send-as": offerScreens,
  "scr-event-plan/cell/browser-pixel-only-no-server-copy": offerScreens,
  "scr-event-plan/cell/fields": offerScreens,
  "scr-event-plan/cell/skip-the-event-if-empty": offerScreens,
  "scr-event-plan/cell/first-purchase-only": offerScreens,
  "scr-event-plan/cell/plan-purchases-only": offerScreens,
  "scr-event-plan/cell/only-new-accounts": offerScreens,
  "scr-event-plan/cell/only-when-the-browser-pixel-fired": offerScreens,
  "scr-event-plan/cell/how-often": offerScreens,
  "scr-event-plan/cell/only-on-these-screens": offerScreens,
  "scr-event-plan/cell/only-for-these-pop-ups": offerScreens,
  "scr-event-plan/cell/parts": offerScreens,
  "scr-event-plan/cell/existing-accounts": offerScreens,
  "scr-event-plan/cell/action-app-account-cells": offerScreens,
  "scr-event-plan/cell/btns-19": offerScreens,
  "scr-event-plan/copy/copy-from-a-saved-funnel": offerScreens,
  "scr-event-plan/copy/every-cell-that-will-be-copied": offerScreens,
  "scr-event-plan/copy/btns-4": offerScreens,
};
