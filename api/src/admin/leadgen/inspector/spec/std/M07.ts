import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { L2_CHOICE_TYPES } from "../../../../../public/leadgen/dynamic/l2/shared/types";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import type { Binding, CatalogueControl, ScalarBinding } from "../../types";
import { M07_MESSAGE_PER_ANSWER_WIDGET, M07_MESSAGE_VALID_WIDGET } from "../../widgets/r6/m07-ids";

// S0 std() hook for mechanism slice M07 (engine.ts std() merges it): answer messages and answer motion.
// Every setting is an existing stored key (keys/5a.ts); the visitor drawing already exists in the l2-choice
// and l1/l2 after-answer packs. No setting is seeded on a new part: an absent key reads as the visitor's
// behaviour with nothing stored (no shake, no tick, answers all together, no message); a motion row then has no
// option pressed until one is picked.

/** The 45 catalogue rows this slice binds (slice-ids.json "M07"). Other entries keep their own spec rows. */
export const M07_CONTROLS: Readonly<Record<string, readonly string[]>> = {
  "animation/when-the-answer-is-wrong": [
    "part-amount", "part-car", "part-contact", "part-date", "part-dropdown", "part-email", "part-free-text",
    "part-multi-select", "part-name", "part-number", "part-phone", "part-question-group", "part-zip",
  ],
  "animation/when-the-answer-is-valid": ["part-amount", "part-email", "part-free-text", "part-name", "part-phone", "part-zip"],
  "animation/answers-come-in": ["part-car", "part-choice", "part-multi-select", "part-picture-answers"],
  "animation/gap-between-answers": ["part-car", "part-choice", "part-multi-select", "part-picture-answers"],
  "action/message-after-the-answer/message-when-the-answer-is-valid": [
    "part-address", "part-amount", "part-date", "part-email", "part-free-text", "part-name", "part-number", "part-phone",
    "part-question-group", "part-slider", "part-tick-box", "part-zip",
  ],
  "action/message-after-an-answer/message-per-answer": [
    "part-car", "part-choice", "part-dropdown", "part-multi-select", "part-picture-answers", "part-yes-no",
  ],
};

const ANSWER_MOTION = "props.dyn.answer_motion";
const LIMIT = "props.dyn.limit";
const AFTER_ANSWER = "props.dyn.after_answer";

function motionBinding(field: "wrong" | "valid", key: string, options: Record<string, string>): ScalarBinding {
  return {
    // No absentOption: None is stored as "none". Clearing the key could leave an empty answer_motion group,
    // which the validator refuses ("Choose at least one answer motion or clear it").
    kind: "scalar", owner: "part", path: `${ANSWER_MOTION}.${field}`, key,
    valueMap: Object.entries(options).map(([option, stored]) => ({ option, stored })),
  };
}

// The l2 answer_motion validator (dynamic/l2/choice-look.ts readAnswerMotion) decides which part types store
// a wrong-answer motion. A row is bound only where that validator accepts and projects both options.
function acceptsMotion(type: string, field: "wrong" | "valid", stored: string): boolean {
  ensureDynamicRegistered();
  const group = dynOptionGroups().find(def => def.key === "answer_motion");
  if (!group || (group.forTypes !== "*" && !group.forTypes.includes(type))) return false;
  const value = { [field]: stored };
  const node = { type, props: { dyn: { answer_motion: value } } };
  if (group.validate(value, node).length) return false;
  const projected = group.project(value, node);
  return typeof projected === "object" && projected !== null && Reflect.get(projected, field) === stored;
}

function bindingFor(entryId: string, suffix: string): Binding | undefined {
  switch (suffix) {
    case "animation/when-the-answer-is-wrong":
      // Contact is a plain Stack (ui-section-studio.ts:330–331); its group motion needs Stack in the validator.
      if (entryId === "part-contact" && !(acceptsMotion("Stack", "wrong", "shake") && acceptsMotion("Stack", "wrong", "none"))) {
        return undefined;
      }
      return { ...motionBinding("wrong", "K5a-10", { None: "none", Shake: "shake" }), ...(entryId === "part-contact" && { forTypes: ["Stack"] }) };
    case "animation/when-the-answer-is-valid":
      return motionBinding("valid", "K5a-21", { None: "none", "Tick appears": "tick_appears" });
    case "animation/answers-come-in":
      // K5a-05. All together = no limit group: on answers it holds only reveal and gap (l3/options.ts:562–568),
      // and a group with neither fails validation, so All together clears the whole group.
      return {
        kind: "scalar", owner: "part", path: `${LIMIT}.reveal`, key: "K5a-05", absentOption: "All together",
        valueMap: [{ option: "One after another", stored: "one_by_one" }],
        clears: { "All together": [LIMIT] }, forTypes: L2_CHOICE_TYPES,
      };
    case "animation/gap-between-answers":
      // K5a-06: 0.1–5 s, only beside One after another (l3/options.ts:599–606). Absent = the visitor's 0.4 s.
      return {
        kind: "scalar", owner: "part", path: `${LIMIT}.gap_s`, key: "K5a-06", absentOption: "0.4",
        number: { min: 0.1, max: 5, step: 0.1 }, forTypes: L2_CHOICE_TYPES,
        parent: { path: LIMIT, value: { reveal: "one_by_one" } },
        showIf: { control: `${entryId}/animation/answers-come-in`, equals: ["One after another"] },
      };
    case "action/message-after-the-answer/message-when-the-answer-is-valid":
      // K5a-20 after_answer.message_valid (SpanText). The widget edits only that field.
      return { kind: "widget", widget: M07_MESSAGE_VALID_WIDGET, covers: [`${entryId}/${suffix}`], owns: [AFTER_ANSWER] };
    case "action/message-after-an-answer/message-per-answer":
      // A car question's answers are database ids, not node.choices: the after_answer validator (dynamic/l2/
      // after-answer.ts answerValues) refuses them and this table has no vehicle answer picker yet. Stays pending.
      if (entryId === "part-car") return undefined;
      // after_answer.messages: one SpanText per answer value. The widget edits only that map.
      return { kind: "widget", widget: M07_MESSAGE_PER_ANSWER_WIDGET, covers: [`${entryId}/${suffix}`], owns: [AFTER_ANSWER] };
  }
  return undefined;
}

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  const suffix = control.id.startsWith(entryId + "/") ? control.id.slice(entryId.length + 1) : undefined;
  if (suffix === undefined || !M07_CONTROLS[suffix]?.includes(entryId)) return undefined;
  return bindingFor(entryId, suffix);
}

/** True when this slice binds the row today (a pending reason row must then be absent). */
export function bindsControl(id: string): boolean {
  for (const [suffix, entries] of Object.entries(M07_CONTROLS)) {
    for (const entryId of entries) {
      if (`${entryId}/${suffix}` === id) return bindingFor(entryId, suffix) !== undefined;
    }
  }
  return false;
}
