import type { Binding, CatalogueControl } from "../../types";

// S0 std() hook for mechanism slice M06 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound. Owned by M06.
//
// M06 — after-answer destinations. The catalogue (10-questions.js GOTO_NOTE) makes routing ONE setting: "Go to a
// screen" is one choice of After an answer, and "Next screen per answer" / "Then go to" are views of it; "Wait before
// moving on", "Pop-up to open" and "Only after these answers" are the companion fields of the same group. Every row
// therefore edits props.dyn.after_answer (keys K5a-11 go_to, K5a-12 then, plus today's delay_ms / popup / popup_for)
// through the r6-m06 picker widget (widgets/r6/m06.ts), one use per row. Leaf module: type imports only.
const WIDGET = "r6-m06";
const OWNS = ["props.dyn.after_answer"] as const;

const ROWS: Readonly<Record<string, { use: string; entries: readonly string[] }>> = {
  "action/then-go-to": {
    use: "then-go-to",
    entries: [
      "part-address", "part-amount", "part-date", "part-email", "part-free-text", "part-multi-select", "part-name",
      "part-number", "part-phone", "part-question-group", "part-slider", "part-tick-box", "part-zip",
    ],
  },
  "action/next-screen-per-answer": {
    use: "next-screen", entries: ["part-car", "part-choice", "part-dropdown", "part-picture-answers", "part-yes-no"],
  },
  "action/wait-before-moving-on": {
    use: "wait", entries: ["part-car", "part-choice", "part-dropdown", "part-picture-answers", "part-yes-no"],
  },
  "action/pop-up-to-open": {
    use: "popup",
    entries: ["part-car", "part-choice", "part-dropdown", "part-multi-select", "part-picture-answers", "part-yes-no"],
  },
  "action/only-after-these-answers": {
    use: "popup-for",
    entries: ["part-car", "part-choice", "part-dropdown", "part-multi-select", "part-picture-answers", "part-yes-no"],
  },
};

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  const prefix = entryId + "/";
  if (!control.id.startsWith(prefix)) return undefined;
  const row = ROWS[control.id.slice(prefix.length)];
  if (!row || !row.entries.includes(entryId)) return undefined;
  return { kind: "widget", widget: WIDGET, covers: [control.id], owns: [...OWNS], config: { use: row.use } };
}
