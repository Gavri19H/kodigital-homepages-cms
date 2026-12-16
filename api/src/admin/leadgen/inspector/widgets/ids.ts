// Leaf module: imports only the leaf id lists in ./r6/*-ids.ts (breaks the widgets <-> spec import cycle).
import { IDS as R6_M01 } from "./r6/m01-ids";
import { IDS as R6_M02 } from "./r6/m02-ids";
import { IDS as R6_M03 } from "./r6/m03-ids";
import { IDS as R6_M04 } from "./r6/m04-ids";
import { IDS as R6_M05 } from "./r6/m05-ids";
import { IDS as R6_M06 } from "./r6/m06-ids";
import { IDS as R6_M07 } from "./r6/m07-ids";
import { IDS as R6_M08 } from "./r6/m08-ids";
import { IDS as R6_P01 } from "./r6/p01-ids";
import { IDS as R6_P02 } from "./r6/p02-ids";
import { IDS as R6_P03 } from "./r6/p03-ids";
import { IDS as R6_P04 } from "./r6/p04-ids";
import { IDS as R6_P05 } from "./r6/p05-ids";
import { IDS as R6_P06 } from "./r6/p06-ids";
import { IDS as R6_P07 } from "./r6/p07-ids";
import { IDS as R6_P08 } from "./r6/p08-ids";
import { IDS as R6_P09 } from "./r6/p09-ids";
import { IDS as R6_P10 } from "./r6/p10-ids";
import { IDS as R6_P11 } from "./r6/p11-ids";
import { IDS as R6_P12 } from "./r6/p12-ids";
import { IDS as R6_P13 } from "./r6/p13-ids";
import { IDS as R6_P14 } from "./r6/p14-ids";
import { IDS as R6_P15 } from "./r6/p15-ids";
import { IDS as R6_P16 } from "./r6/p16-ids";
import { IDS as R6_P17 } from "./r6/p17-ids";

export const WIDGET_IDS: readonly string[] = Object.freeze([
  "custom-kept",
  "lock",
  "advanced",
  "answers-table",
  "saved-values",
  "rules",
  "values",
  "units",
  "vehicle",
  "address",
  "phone",
  "date",
  "media",
  "timeline",
  "list",
  "colour",
  "font",
  "frame",
  "ai-pictures",
  "build-checklist",
  "offers-legacy",
  "dyn-group",
  "value-ref",
  "funnel-board",
  "funnel-routing",
  "funnel-ab",
  "offer-map",
  "flow-screen",
  "progress-steps",
  "checkout",
  "account-messages",
  "publish",
  "section-settings",
  "section-reveal",
  "timer-pick",
  "scratch-content",
  // S0: full-editor slices, in slice order (widgets/index.ts imports ./r6/<slice> in the same order).
  ...R6_M01,
  ...R6_M02,
  ...R6_M03,
  ...R6_M04,
  ...R6_M05,
  ...R6_M06,
  ...R6_M07,
  ...R6_M08,
  ...R6_P01,
  ...R6_P02,
  ...R6_P03,
  ...R6_P04,
  ...R6_P05,
  ...R6_P06,
  ...R6_P07,
  ...R6_P08,
  ...R6_P09,
  ...R6_P10,
  ...R6_P11,
  ...R6_P12,
  ...R6_P13,
  ...R6_P14,
  ...R6_P15,
  ...R6_P16,
  ...R6_P17,
  "exact-style",
]);
