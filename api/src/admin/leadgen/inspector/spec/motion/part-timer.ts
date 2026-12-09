import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";

const entry = "part-timer";
// Conformance check 4 validates every existing: scalar on a registered component type. Until Timer is registered in
// this lane (L7b-16) the shared scalars (width in its row, name in reports) stay pending; the other std forms bind now.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  (!binding.key.startsWith("existing:") && (!binding.forTypes || binding.forTypes.includes("Timer")))));
const unregistered = "NEEDS: L7b-16 (Timer type) in lane 4 so conformance can validate this shared field on a Timer node.";

// The Timer validator is P/dynamic/timer/model.ts readTimerProps (L7b-16 81586bd6, extended by L7b-14/L7b-15 on
// builder/integration): it accepts timer_id, digits_look, bar_that_empties, digits_change, last_minute and dyn.
function timerKey(id: string, absentOption: string, valueMap: readonly ValueMapEntry[]): ScalarBinding {
  const key = KEYS_7B.find(def => def.id === id);
  if (!key || key.record !== "part-type:Timer") throw new Error(`Missing Timer key ${id}`);
  return {
    kind: "scalar", owner: "part", forTypes: ["Timer"], key: key.id, path: key.path, absentOption, valueMap,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}
const option = (label: string, stored: string): ValueMapEntry => ({ option: label, stored });

const valuesTimer = "NEEDS: L1-G4-8 (the part panel cannot bind quote-area:variables). The Funnel › Values timer";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    // dynamic/l3/options.ts:614–640 requires an edge whenever stick exists.
    // dynamic/l3/container.ts collects the entire group for In place and preserves its other fields on an edge change.
    "part-timer/style/position": {
      kind: "widget", widget: "dyn-group", config: { groupKey: "stick" },
      covers: ["part-timer/style/position"], owns: ["props.dyn.stick"],
    },
    // timer/render.ts renderTimer: `props.digits_look ?? "plain"`.
    "part-timer/style/digits-look": timerKey("K7b-33", "Plain", [
      option("Plain", "plain"), option("Boxes", "boxes"), option("Flip cards", "flip_cards"),
      option("Bar that empties", "bar_empties"), option("Banner", "banner"),
    ]),
    // timer/client/pack.ts: `digits_change === "tick" ? undefined : digits_change` — absent ticks.
    "part-timer/animation/digits-change": timerKey("K7b-12", "Tick", [
      option("Tick", "tick"), option("Flip", "flip"), option("Slide down", "slide_down"),
    ]),
    // timer/client/pack.ts: `last_minute === "nothing" ? undefined : last_minute` — absent does nothing.
    "part-timer/animation/last-minute": timerKey("K7b-13", "Nothing", [
      option("Nothing", "nothing"), option("Turns brand colour", "turns_brand_colour"), option("Pulses", "pulses"),
    ]),
    // timer/client/pack.ts: `bar_that_empties !== "second"` — absent empties smoothly.
    "part-timer/animation/bar-that-empties": timerKey("K7b-14", "Smoothly", [
      option("Smoothly", "smoothly"), option("Each second", "second"),
    ]),
  },
  pendingReasons: {
    "part-timer/style/more-placement/width-in-its-row": unregistered,
    "part-timer/action/name-in-reports": unregistered,
    "part-timer/content/timer-from-funnel-values":
      "NEEDS: a picker widget listing the Funnel › Values timers for K7b-15 props.timer_id (no timer picker widget is registered).",
    "part-timer/content/btns-2": "NEEDS: Studio actions that open Funnel › Values to add or edit a timer.",
    "part-timer/content/words-before": "NEEDS: a stored Timer field for the words before the digits; readTimerProps accepts none.",
    // Catalogue: "Hours, minutes, seconds and words under the digits (the Funnel › Values timer formats)".
    // l1/formats.ts timer ids: hmmss = Hours + Minutes + Seconds, mmss = Minutes + Seconds, minutes = Minutes.
    "part-timer/content/show":
      "NEEDS: a stored Values timer format id (hmmss / mmss / minutes) on the Timer; readTimerProps stores none.",
    "part-timer/content/words-under-the-digits":
      "NEEDS: a stored Timer field for the words under the digits; readTimerProps stores none.",
    "part-timer/content/values-from-answers": "NEEDS: a Timer text field the values widget can insert into.",
    "part-timer/content/advanced/saved-looks": "NEEDS: Studio actions for applying and saving a Timer look.",
    "part-timer/style/size": "NEEDS: a stored Timer size; readTimerProps accepts none.",
    "part-timer/style/separator": "NEEDS: a stored Timer separator; readTimerProps accepts none.",
    "part-timer/style/digits-colour": "NEEDS: a stored Timer digits colour; readTimerProps accepts none.",
    "part-timer/style/background": "NEEDS: a stored Timer background colour; readTimerProps accepts none.",
    "part-timer/style/more-placement/height": "NEEDS: a placement editor for the custom height measured by dragging the edge.",
    "part-timer/style/more-placement/side-by-side-with-the-next-part": "NEEDS: a Studio placement action to group the adjacent parts in the same row.",
    "part-timer/style/more-placement/pull-up-over-the-part-above": "NEEDS: a pull-up setting that the Timer validator accepts. The existing group applies only to containers.",
    "part-timer/style/look-for-the-whole-funnel": "NEEDS: a Timer entry in FUNNEL_DEFAULT_TARGETS for the funnel look actions.",
    "part-timer/action/at-zero": valuesTimer + " end action is not stored on the Timer part.",
    "part-timer/action/message-at-zero": valuesTimer + " end message is not stored on the Timer part.",
    "part-timer/action/screen": valuesTimer + " end screen is not stored on the Timer part.",
    "part-timer/action/also-when-this-timer-runs-or-ends-set-where-they-live":
      "NEEDS: quote-aware links to the price list and pop-up rules that use this timer.",
    "part-timer/action/events-it-sends": "NEEDS: a quote-aware list link to the selected funnel’s Event plan in its Connectors tab.",
  },
  typeMap: { Timer: entry },
};
