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
import { registerDynamicLanes } from "./registry";

declare global {
  // Vitest sets this per file before the CMS modules load.
  var __LG_DYN_LANES_OFF__: boolean | undefined;
}

const lanes = [foundation, l1, l2, l3, l4, l5, l6, l7, l8, l9, l10, l11, l12];

export function ensureDynamicRegistered(): void {
  if (globalThis.__LG_DYN_LANES_OFF__ === true) return;
  registerDynamicLanes(lanes);
}
