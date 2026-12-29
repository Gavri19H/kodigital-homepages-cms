import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { visualSettings, chartField, chartWidget, pullUpBinding } from "../../../../../public/leadgen/dynamic/r6-p10/bindings";
import { std } from "../../engine";
import type { ScalarBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-ring-loader";
const value = entry + "/content/value-it-fills-to-when-to-a-value";
const messages = entry + "/content/changing-messages-under-it-up-to-8";
const values = entry + "/content/values-from-answers";
const pause = entry + "/action/pause-and-ask";
const events = entry + "/action/events-it-sends";
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Visual")));

function existing(path: string, settings: Pick<ScalarBinding, "absentOption" | "valueMap" | "number" | "colour"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: ["Visual"], key: "existing:" + path, path, ...settings };
}

function ringKey(id: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Visual") throw new Error(`Missing Visual key ${id}`);
  return {
    kind: "scalar", owner: "part", forTypes: ["Visual"], key: key.id, path: key.path,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [entry + "/content/maximum"]: existing("props.max.num", { number: { min: 1 }, absentOption: "100" }),
    ...visualSettings(entry, {
      "style/exact-number-size": { absentOption: "", number: { min: 8, max: 128, step: 1 } },
      "style/number-weight": { absentOption: "Inherit", valueMap: [
        { option: "Regular", stored: 400 }, { option: "Bold", stored: 700 },
        { option: "Extra bold", stored: 800 }, { option: "Black", stored: 900 },
      ] },
      "style/number-colour": { colour: "theme-role", absentOption: "Theme: Labels" },
    }),
    // dynamic/l6/visual-model.ts:260–265 requires both mode and show on every stored fill.
    [entry + "/content/fills"]: existing("props.fill.mode", { valueMap: [
      { option: "Over a set time", stored: "time" }, { option: "To a value", stored: "value" },
    ] }),
    // visual-model.ts:199–217,401 and client/core.ts:68–72. The ring's target is a picked or literal ValueRef.
    [value]: { kind: "widget", owner: "part", widget: "value-ref", covers: [value], owns: ["props.end"],
      config: { path: "props.end" } },
    [entry + "/content/in-the-middle"]: existing("props.fill.show", { valueMap: [
      { option: "Counting %", stored: "percent" }, { option: "Counting number", stored: "number" },
      { option: "Nothing", stored: "none" },
    ] }),
    // dynamic/l6/inspector-kinds-script.ts readRing and visual-model.ts:383. Clearing the word keeps its siblings.
    [entry + "/content/word-under-the-number"]: existing("props.ring.word", { absentOption: "" }),
    // visual-model.ts:265 accepts up to eight original strings, including value tokens.
    [messages]: { kind: "widget", owner: "part", widget: "list", covers: [messages], owns: ["props.fill.messages"],
      config: { mode: "values", path: "props.fill.messages", max: 8, row: "text" } },
    [values]: { kind: "widget", owner: "part", widget: "values", covers: [values], owns: ["props.dyn.vars"] },
    // dynamic/l6/inspector-script.ts:346–348 clears a blank accessible title.
    [entry + "/content/accessibility/described-for-screen-readers-as"]: existing("props.title", { absentOption: "" }),
    // dynamic/l6/visual-model.ts:77,385 accepts ring / dot / half; dynamic/l6/client/ring.ts:11,46 draws an absent
    // look as today's plain ring, so "Ring" is the absent option (a stored "ring" also reads Ring; picking it removes the path).
    "part-ring-loader/style/look": {
      ...ringKey("K7a-75"), absentOption: "Ring",
      valueMap: [
        { option: "Ring", stored: "ring" }, { option: "Ring with dot", stored: "dot" }, { option: "Half ring", stored: "half" },
      ],
    },
    // visual-model.ts:507–508 and client/ring.ts:36,40.
    [entry + "/style/size"]: {
      ...ringKey("K7a-05"), absentOption: "Large", valueMap: [
        { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
      ],
    },
    [entry + "/style/ring-thickness"]: {
      ...ringKey("K7a-71"), absentOption: "Medium", valueMap: [
        { option: "Thin", stored: "thin" }, { option: "Medium", stored: "medium" }, { option: "Thick", stored: "thick" },
      ],
    },
    // visual-model.ts:384 and client/ring.ts:38 use a round cap when the setting is absent.
    [entry + "/style/ring-ends"]: {
      ...ringKey("K7a-02"), absentOption: "Round",
      valueMap: [{ option: "Round", stored: "round" }, { option: "Square", stored: "square" }],
    },
    // dynamic/l6/inspector-script.ts:381–403 and visual-def.ts:32–36. Existing custom hex colours round-trip.
    [entry + "/style/fill-colour"]: existing("design_overrides.featureColor", { colour: "theme-role", absentOption: "Theme: Brand" }),
    // visual-model.ts:262–263 and inspector-script.ts:339 store seconds in the same units as the catalogue.
    [entry + "/animation/takes"]: existing("props.fill.seconds", { number: { min: 0.2, max: 60, step: 0.1 } }),
    // visual-model.ts:512 accepts all three completion effects.
    [entry + "/animation/at-100"]: {
      ...ringKey("K7a-04"), absentOption: "Nothing", valueMap: [
        { option: "Nothing", stored: "nothing" }, { option: "Tick replaces the number", stored: "tick_replaces_number" },
        { option: "Pulse once", stored: "pulse_once" },
      ],
    },
    // W2-G (owner 2026-12-10 ruling on obvious additions): visual-model.ts RingCentre.animation and client/ring.ts.
    // Absent = Fills (today's drawing); a stored "fills" also reads Fills, and picking it removes the path.
    [entry + "/animation/ring"]: existing("props.ring.animation", { absentOption: "Fills", valueMap: [
      { option: "Fills", stored: "fills" }, { option: "Ring starts full, only the number counts", stored: "starts_full" },
    ] }),
    // visual-model.ts:267 and client/core.ts:78–86 use elapsed time for an absent or explicit steady curve.
    [entry + "/animation/speed"]: {
      ...ringKey("K7a-03"), absentOption: "Steady", valueMap: [
        { option: "Steady", stored: "steady" }, { option: "Slows at the end", stored: "slows_end" },
        { option: "Stops and starts like real loading", stored: "stops_starts_like_real" },
      ],
    },
    // visual-model.ts:266 accepts both booleans. inspector-script.ts:304 checks only explicit true.
    [entry + "/action/pause-while-any-pop-up-is-open"]: existing("props.fill.pause_for_popup"),
    // L4-03 link destinations. K7b-10 (rules[].trigger) is owned by quote-area:popups.
    [pause]: { kind: "widget", widget: "list", covers: [pause], owns: [], config: { mode: "link", to: "#popups" } },
    [events]: { kind: "widget", widget: "list", covers: [events], owns: [], config: { mode: "link", to: "#event-plan" } },
    [entry + "/content/above-the-number"]: chartWidget(entry + "/content/above-the-number", "ring-centre",
      ["props.ring.emoji", "props.ring.picture"]),
    [entry + "/content/line-under-the-ring"]: chartField("KR6-P10-23", "ring_caption", { absentOption: "" }),
    [entry + "/style/track-colour"]: chartField("KR6-P10-24", "ring_track_colour", {
      colour: "theme-role", absentOption: "Theme: Border",
    }),
    [entry + "/style/number-size"]: chartField("KR6-P10-25", "number_size", {
      absentOption: "Large", valueMap: [
        { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
        { option: "Extra large", stored: "extra_large" },
      ],
    }),
    [entry + "/style/more-placement/pull-up-over-the-part-above"]: pullUpBinding,
    [entry + "/animation/number-counts"]: chartField("KR6-P10-26", "number_counts", {
      absentOption: "With the ring", valueMap: [
        { option: "With the ring", stored: "with_ring" }, { option: "Off", stored: "off" },
      ],
    }),
    [entry + "/animation/repeat"]: chartField("KR6-P10-27", "ring_repeat", {
      absentOption: "Once", valueMap: [
        { option: "Once", stored: "once" }, { option: "Loop until the screen ends", stored: "loop" },
      ],
    }),
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  // dynamic/l6/visual-model.ts:8 — the ring loader is the Visual whose props.kind is "ring".
  typeMap: { "Visual:ring": entry },
};
