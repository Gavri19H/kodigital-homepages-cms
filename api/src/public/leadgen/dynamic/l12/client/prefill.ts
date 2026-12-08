import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi } from "../../client/hooks";

// Flow > "Fill answers from the link": a link parameter fills a picked question.
export type PrefillRow = { param: string; question: string };
export type PrefillFlow = { prefill?: PrefillRow[] };

type Part = LgComponentConfig & { dyn?: { hidden_typing?: unknown; secret?: unknown } };

// Inputs a link value can be typed into. Hidden typing (password) is never filled.
const typed = /^(text|email|tel|number|url|search|date)$/;

// Answer name -> link value, for every row whose parameter is in the link.
export function linkValues(rows: PrefillRow[], search: string): Map<string, string> {
  const params = new URLSearchParams(search);
  const values = new Map<string, string>();
  for (const { param, question } of rows) {
    const value = params.get(param);
    const name = question.slice(7); // after "answer:"
    if (value && !values.has(name)) values.set(name, value);
  }
  return values;
}

// Types each link value into its question when the question has no answer yet,
// through the input event the engine records a visitor's typing from. The engine
// has already flattened grid children into each section's components.
export function fillFromLink(engine: LgDynEngineApi, values: Map<string, string>): void {
  const answers = engine.answers();
  engine.config.sections.forEach((section, index) => {
    const el = engine.sectionEl(index);
    for (const part of section.components as Part[]) {
      // A question is named by its key, or "q_" + its id (the Flow tab offers only these).
      const name = [part.question_key, "q_" + part.question_id].find(ref => ref !== undefined && values.has(ref));
      const prior = answers[part.internal_field ?? ""];
      if (!el || name === undefined || part.dyn?.hidden_typing !== undefined || part.dyn?.secret === true
        || (prior != null && prior !== "")) continue;
      // The renderer marks the input itself; a wrapped field marks its box.
      const ref = `[data-lg-question="${CSS.escape(part.question_id)}"]`;
      const input = el.querySelector(`${ref}[data-lg-input], ${ref} [data-lg-input]`);
      const field = input instanceof HTMLInputElement && typed.test(input.type) || input instanceof HTMLTextAreaElement
        ? input : null;
      if (!field || field.value !== "" || field.hasAttribute("data-l2-secret-pending")) continue;
      field.value = values.get(name)!;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}
