import * as foundation from "./f";
import * as l1 from "./l1";
import * as l2 from "./l2";
import * as l3 from "./l3";
import * as l4 from "./l4";
import * as l5 from "./l5";
import * as l6 from "./l6";
import * as l7 from "./l7";
import * as l8 from "./l8";
import * as l9 from "./l9";
import * as l10 from "./l10";
import * as l11 from "./l11";
import * as l12 from "./l12";
import * as highlight from "./highlight";
import * as iconlist from "./iconlist";
import * as legal from "./legal";
import * as table from "./table";
import * as trust from "./trust";
import * as reviews from "./reviews";
import * as story from "./story";
import * as planStages from "./plan-stages";
import * as timer from "./timer";
import * as loadingSteps from "./loading-steps";
import * as inpageProgress from "./inpage-progress";
import * as getApp from "./get-app";
import * as themePage from "./theme-page";
import * as r6M01 from "./r6-m01";
import * as r6M02 from "./r6-m02";
import * as r6M03 from "./r6-m03";
import * as r6M04 from "./r6-m04";
import * as r6M05 from "./r6-m05";
import * as r6M06 from "./r6-m06";
import * as r6M07 from "./r6-m07";
import * as r6M08 from "./r6-m08";
import * as r6P01 from "./r6-p01";
import * as r6P02 from "./r6-p02";
import * as r6P03 from "./r6-p03";
import * as r6P04 from "./r6-p04";
import * as r6P05 from "./r6-p05";
import * as r6P06 from "./r6-p06";
import * as r6P07 from "./r6-p07";
import * as r6P08 from "./r6-p08";
import * as r6P09 from "./r6-p09";
import * as r6P10 from "./r6-p10";
import * as r6P11 from "./r6-p11";
import * as r6P12 from "./r6-p12";
import * as r6P13 from "./r6-p13";
import * as r6P14 from "./r6-p14";
import * as r6P15 from "./r6-p15";
import * as r6P16 from "./r6-p16";
import * as r6P17 from "./r6-p17";
import * as looksCss from "./looks-css";
import * as headerArea from "./header-area";
import * as looksMove from "../../../admin/leadgen/looks-move";
import { registerDynamicLanes } from "./registry";

declare global {
  // Vitest sets this per file before the CMS modules load.
  var __LG_DYN_LANES_OFF__: boolean | undefined;
}

const lanes = [
  foundation, l1, l2, l3, l4, l5, l6, l7, l8, l9, l10, l11, l12,
  highlight, iconlist, legal, table, trust, reviews, story, planStages, timer,
  loadingSteps, inpageProgress, getApp, themePage,
  // S0: full-editor slices.
  r6M01, r6M02, r6M03, r6M04, r6M05, r6M06, r6M07, r6M08, r6P01, r6P02, r6P03, r6P04, r6P05,
  r6P06, r6P07, r6P08, r6P09, r6P10, r6P11, r6P12, r6P13, r6P14, r6P15, r6P16, r6P17,
  // S9 (draw-api v1 §10 CR-S9-1): stubs until S9 replaces them.
  looksCss, headerArea, looksMove,
];

export function ensureDynamicRegistered(): void {
  if (globalThis.__LG_DYN_LANES_OFF__ === true) return;
  registerDynamicLanes(lanes);
}

// Public reads can still render legacy content after registry rollback.
// Keep startup, validation and editor registration strict.
export function registerForPublicRead(): void {
  try {
    ensureDynamicRegistered();
  } catch {
    // registerDynamicLanes rolls back all entries and permits a retry.
  }
}
