import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { L2_KEYS } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { allControlsOf, std } from "../../engine";
import type { ScalarBinding } from "../../types";
import { WIDGET_IDS } from "../../widgets";
import type { EntrySpecPart } from "./shared";

const entry = "part-tick-box";
const ids = allControlsOf([entry]);
function control(suffix: string): string {
  const matches = ids.filter(id => id.endsWith("/" + suffix));
  if (matches.length !== 1) throw new Error(`Expected one Tick box control ending in "${suffix}".`);
  return matches[0]!;
}

function existing(path: string, source: string,
  options: Pick<ScalarBinding, "absentOption" | "valueMap" | "lock"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path} (${source})`, ...options };
}

const linked = control("linked-words");
const requiredWhen = control("must-be-answered-only-when");
const mapping = control("where-the-answer-goes");
const afterAnswer = control("after-the-answer");

ensureDynamicRegistered();
const motionGroup = dynOptionGroups().find(group => group.key === "answer_motion");
const motionBindings: Record<string, ScalarBinding> = {};
const motionPending: Record<string, string> = {};
function motion(suffix: string, field: string, key: string, task: string, options: Record<string, string>) {
  const id = control(suffix);
  const valueMap = Object.entries(options).map(([option, stored]) => ({ option, stored }));
  const available = motionGroup && (motionGroup.forTypes === "*" || motionGroup.forTypes.includes("TwoButtonYesNo"))
    && valueMap.every(({ stored }) => {
      const value = { [field]: stored };
      const node = { type: "TwoButtonYesNo", props: { dyn: { tick_box: { must_tick: true }, answer_motion: value } } };
      if (motionGroup.validate(value, node).length) return false;
      const projected = motionGroup.project(value, node);
      return stored === "none" || (typeof projected === "object" && projected !== null && Reflect.get(projected, field) === stored);
    });
  if (available) {
    motionBindings[id] = { kind: "scalar", owner: "part", path: `props.dyn.answer_motion.${field}`, key, valueMap, seed: "drawn" };
  } else {
    motionPending[id] = `NEEDS: ${task} ${key} ${field} motion validator and projection.`;
  }
}
motion("when-ticked", "ticked", "K5a-09", "L5a-06", { None: "none", "Tick draws in": "tick_draws", Pop: "pop" });
motion("when-the-answer-is-wrong", "wrong", "K5a-10", "L5a-07", { None: "none", Shake: "shake" });

export const part: EntrySpecPart = {
  entry,
  // The widget index imports the question specs while it is being initialized.
  get bindings() { return buildBindings(WIDGET_IDS.includes("offer-map")); },
  get pendingReasons() { return buildPendingReasons(WIDGET_IDS.includes("offer-map")); },
  typeMap: { [`TwoButtonYesNo?props.dyn.${L2_KEYS.tickBox}`]: entry },
};

function buildBindings(hasOfferMap: boolean): EntrySpecPart["bindings"] {
  return {
    ...std(entry),
    ...motionBindings,
    [control("text-next-to-the-box")]: existing("props.yesLabel", "dynamic/l2/client/tick-box.ts:245", { absentOption: "" }),
    [linked]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: L2_KEYS.linkedWords },
      owns: ["props.dyn.linked_words"], covers: [linked],
    },
    [control("saved-looks")]: { kind: "action", action: "look-apply" },
    [control("alignment")]: existing("layout.align", "components/content-schema.ts:747", {
      valueMap: [{ option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" }],
    }),
    [control("look-for-the-whole-funnel")]: { kind: "action", action: "look-funnel-default" },
    [control("save-the-answer-as")]: existing("internal_field", "ui-section-studio.ts:10659", {
      absentOption: "", lock: { fields: ["internal_field"], when: "live" },
    }),
    [control("must-be-answered")]: existing("required", "ui-section-studio.ts:10656"),
    [requiredWhen]: {
      kind: "widget", widget: "rules", config: { use: "required-when" }, covers: [requiredWhen], owns: ["props.requiredWhen"],
    },
    ...(hasOfferMap && { [mapping]: {
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
    } as const }),
    // Leaving go_to also clears its destination map. An empty after_answer group is invalid on TwoButtonYesNo.
    [afterAnswer]: {
      kind: "widget", widget: "dyn-group", config: { groupKey: L2_KEYS.afterAnswer },
      owns: ["props.dyn.after_answer"], covers: [afterAnswer],
    },
    [control("must-be-ticked-to-continue")]: existing("props.dyn.tick_box.must_tick", "public/leadgen/dynamic/l2/tick-box.ts:12"),
    [control("message-when-not-ticked")]: existing("props.dyn.tick_box.must_tick_text", "public/leadgen/dynamic/l2/tick-box.ts:16", { absentOption: "" }),
  };
}

function buildPendingReasons(hasOfferMap: boolean): EntrySpecPart["pendingReasons"] {
  return {
    [control("look")]: "NEEDS: K5a-23 three-way look picker. Switch sets tick_box.look, Tick box clears that leaf, and Yes / No buttons must disable tick_box together with its linked_words.",
    [control("box-size")]: "NEEDS: a stored size consumed by the consent checkbox.",
    [control("text-size")]: "NEEDS: a stored text size consumed by the consent label.",
    [control("card-around-it")]: "NEEDS: Studio actions for wrapping this part in a CardPanel and taking it out.",
    [control("ticked-colour")]: "NEEDS: a theme-role override consumed by the tick indicator.",
    [control("linked-words-colour")]: "NEEDS: a theme-role override consumed by the consent links.",
    [control("more-placement/height")]: "NEEDS: the canvas height for Custom (drag the edge).",
    [control("side-by-side-with-the-next-part")]: "NEEDS: Studio placement on adjacent parts with the three-part row limit.",
    ...motionPending,
    ...(!hasOfferMap && { [mapping]: "NEEDS: L3-39 integrator registration of offer-map" }),
    [control("then-go-to")]: "NEEDS: K5a-11 screen picker for the current funnel's after_answer.go_to destination.",
    [control("message-when-the-answer-is-valid")]: "NEEDS: L5a-10 K5a-20 valid-message SpanText editor and projection on consent.",
  };
}
