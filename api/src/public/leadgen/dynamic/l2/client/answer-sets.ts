import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";

declare const window: Window & { [DYN_READY_GLOBAL]?: Record<string, unknown> };
// Same stored shape as l2/answer-sets.ts (kept local: the server module pulls in worker types).
type AnswerSets = Record<string, { var: string; value: string }[]>;
type Component = LgComponentConfig & { dyn?: { answer_sets?: AnswerSets } };

// Answer key -> the part's sets and the refs its last pick wrote.
const questions = new Map<string, { sets: AnswerSets; written: string[] }>();

export const hooks: Partial<LgDynHooks> = {
  boot() {
    questions.clear();
  },
  decorateComponent(comp: Component) {
    const sets = comp.dyn?.answer_sets;
    const key = comp.question_key || comp.internal_field;
    if (sets && key) questions.set(key, { sets, written: [] });
  },
  answer(key, value) {
    const question = questions.get(key);
    if (!question) return;
    const picked = (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).map(String);
    const next: Record<string, string> = {};
    // Multi-select: each picked answer applies in pick order; a later one wins.
    for (const answer of picked) {
      for (const row of question.sets[answer] ?? []) next[row.var] = row.value;
    }
    const store = window[DYN_READY_GLOBAL] ??= {};
    const ids: string[] = [];
    // Picking another answer replaces what the previous pick set.
    for (const ref of question.written) {
      if (!(ref in next) && ref in store) {
        delete store[ref];
        ids.push(ref);
      }
    }
    for (const [ref, set] of Object.entries(next)) {
      if (store[ref] === set) continue;
      store[ref] = set;
      ids.push(ref);
    }
    question.written = Object.keys(next);
    if (ids.length) window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
  },
};

export const css = "";
