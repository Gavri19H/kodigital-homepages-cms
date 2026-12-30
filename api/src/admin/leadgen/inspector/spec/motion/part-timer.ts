import { KEYS_7B } from "../../../../../public/leadgen/dynamic/keys/7b";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry } from "../../types";
import type { EntrySpecPart } from "./shared";
import { partScalar, partWidget, choices } from "../../../../../public/leadgen/dynamic/r6-p12/inspector-bindings";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-timer";
// The Timer tile has empty defaultProps. A valid section needs a picked timer_id (dynamic/timer/model.ts:20–23); the
// conformance sample carries one (conformance.ts, FULL-INT P12 hunk 2a), so std()'s existing: placement and report
// keys stay bound (Name in reports, Width in its row; Pull up through the M05 hook). Forms for other types drop.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) => binding.kind !== "scalar" ||
  !binding.forTypes || binding.forTypes.includes("Timer")));
const face = (path: string, settings?: Parameters<typeof partScalar>[2]) => partScalar("Timer", "props.dyn.timer_face." + path, settings);
const screen = entry + "/action/screen";
const links = entry + "/action/also-when-this-timer-runs-or-ends-set-where-they-live";
const spans = entry + "/content/values-from-answers";

// dynamic/timer/model.ts:18–43 validates the timer id and its appearance settings.
function timerKey(id: string, absentOption: string, valueMap: readonly ValueMapEntry[]): ScalarBinding {
  const key = KEYS_7B.find(def => def.id === id);
  if (!key || key.record !== "part-type:Timer") throw new Error(`Missing Timer key ${id}`);
  return {
    kind: "scalar", owner: "part", forTypes: ["Timer"], key: key.id, path: key.path, absentOption, valueMap,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}
const option = (label: string, stored: string): ValueMapEntry => ({ option: label, stored });

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [entry + "/content/words-before"]: face("before", { absentOption: "" }),
    [entry + "/content/words-under-the-digits"]: face("under", { absentOption: "" }),
    [entry + "/content/show"]: partWidget(entry + "/content/show", "r6-p12-2", "format", ["props.dyn.timer_face.format"]),
    [spans]: { kind: "widget", owner: "part", widget: "values", covers: [spans], owns: ["props.dyn.vars"] },
    [entry + "/style/size"]: face("size", choices("Large", { Small: "small", Medium: "medium", Large: "large" })),
    [entry + "/style/separator"]: face("separator", choices(":", { ":": "colon", "Words only": "words" })),
    [entry + "/style/digits-colour"]: face("colour", { colour: "theme-role", absentOption: "Theme: Text" }),
    [entry + "/style/background"]: face("background", { colour: "theme-role", absentOption: "Theme: Cards and pop-ups" }),
    [entry + "/action/at-zero"]: partScalar("Timer", "props.dyn.timer_end.action", {
      ...choices("Hide the timer", { "Go to a screen": "go_screen", "Hide the timer": "hide", "Show a message": "message", "Start again": "restart" }),
      needs: [
        { stored: "go_screen", path: "props.dyn.timer_end.screen", word: "Pick the screen to go to first." },
        { stored: "message", path: "props.dyn.timer_end.message", word: "Write the message first." },
      ],
      // "Start again" asks the Values clock to restart this one timer (r6-p12/client/pack.ts -> restart_timer).
    }),
    [entry + "/action/message-at-zero"]: partScalar("Timer", "props.dyn.timer_end.message", { absentOption: "" }),
    [screen]: partWidget(screen, "r6-p12", "screen", ["props.dyn.timer_end.screen"]),
    [links]: partWidget(links, "r6-p12", "links", []),
    // K7b-15 props.timer_id: the funnel's Funnel › Values timers (widgets/timer-pick.ts). Its "+ New timer" and
    // "Edit this timer" buttons open the funnel's Values tab.
    "part-timer/content/timer-from-funnel-values": {
      kind: "widget", widget: "timer-pick", owns: ["props.timer_id"],
      covers: ["part-timer/content/timer-from-funnel-values", "part-timer/content/btns-2"],
      config: { buttons: "part-timer/content/btns-2" },
    },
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
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { Timer: entry },
};
