import type { Binding, ControlId, SpecFile } from "../types";
import * as fnValuesPicker from "./funnel-screens/fn-values-picker";
import * as fnBoard from "./funnel-screens/fn-board";
import * as fnRouting from "./funnel-screens/fn-routing";
import * as fnAb from "./funnel-screens/fn-ab";
import * as fnPopups from "./funnel-screens/fn-popups";
import * as fnValues from "./funnel-screens/fn-values";
import * as fnVisits from "./funnel-screens/fn-visits";
import * as fnPublish from "./funnel-screens/fn-publish";
import * as fnAnalytics from "./funnel-screens/fn-analytics";

const entries = [
  "fn-ab",
  "fn-analytics",
  "fn-board",
  "fn-popups",
  "fn-publish",
  "fn-routing",
  "fn-values",
  "fn-values-picker",
  "fn-visits",
] as const;

// S0: one file per screen (spec/funnel-screens/<entry>.ts), merged in the order the screens were bound before S0.
const screens = [fnValuesPicker, fnBoard, fnRouting, fnAb, fnPopups, fnValues, fnVisits, fnPublish, fnAnalytics];
const bindings: Record<ControlId, Binding> = {};
const pendingReasons: Record<ControlId, string> = {};
for (const screen of screens) {
  if (!(entries as readonly string[]).includes(screen.entry)) throw new Error(`Unexpected funnel screen "${screen.entry}"`);
  for (const id of [...Object.keys(screen.bindings), ...Object.keys(screen.pendingReasons)]) {
    if (!id.startsWith(screen.entry + "/")) throw new Error(`Funnel screen control "${id}" belongs outside "${screen.entry}"`);
  }
  Object.assign(bindings, screen.bindings);
  Object.assign(pendingReasons, screen.pendingReasons);
}

export { popupOverlapBinding } from "./funnel-screens/fn-popups";

export const spec: SpecFile = {
  lane: "10",
  entries,
  bindings,
  pending: Object.keys(pendingReasons),
  pendingReasons,
};
