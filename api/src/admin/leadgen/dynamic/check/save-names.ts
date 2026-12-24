import { questionsOf, saveNamesOf } from "../../section-copy-identity";
import type { CheckFinding, CheckRule } from "./traps";

// REQUESTS row 2954 (2). Two questions that save under one name share one answer: the second opens with the first one's
// pick, and partners receive the later answer in both fields. Asked twice on purpose, an email or an address is the same answer.
const SHARED_ON_PURPOSE = new Set(["EmailInputQuestion", "AddressAutocompleteQuestion"]);

export const sameSaveName: CheckRule = model => {
  const findings = new Map<string, CheckFinding>();
  const versions = new Set(model.screens.map(screen => screen.variant));
  if (versions.size > 1) versions.delete(null); // shared pages and pop-ups are part of every version
  for (const version of versions) {
    const first = new Map<string, { section: string; name: string; type: string; slot: number | null }[]>();
    for (const screen of model.screens) {
      if (screen.variant !== null && screen.variant !== version) continue;
      const slot = screen.slotId ?? null;
      for (const question of questionsOf(screen.nodes)) {
        for (const saveName of saveNamesOf(question)) {
          const earlier = first.get(saveName) ?? [];
          const other = earlier.find(e => e.section !== screen.section &&
            (slot === null || e.slot !== slot) && // alternatives for one place: a visitor sees one of them
            !(e.type === question.type && SHARED_ON_PURPOSE.has(e.type)));
          const key = `same_save_name.${screen.section}.${saveName}`;
          if (other && !findings.has(key)) {
            findings.set(key, { rule: "same_save_name", key, level: "warning", section: screen.section,
              ...(typeof question.question_id === "string" && { qid: question.question_id }), tab: "action",
              message: `“${other.name}” and “${screen.sectionName}” save their answers under one name (${saveName}), so they share one answer ` +
                `and partners can receive the wrong one. If they ask different things, change “Save the answer as” on one of them.` });
          }
          earlier.push({ section: screen.section, name: screen.sectionName, type: question.type, slot });
          first.set(saveName, earlier);
        }
      }
    }
  }
  return [...findings.values()];
};
