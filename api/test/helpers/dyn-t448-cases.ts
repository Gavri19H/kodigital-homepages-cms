import { describe, it } from "vitest";

const names = ["" ,
  "T448.1-1 S0:NAME-REFUSED-SAVE-SILENT",
  "T448.1-2 S0:NAME-MARK-STAYS",
  "T448.1-3 S0:RENAME-LEFT-UNSAVED",
  "T448.1-4 S0:BOARD-REDRAW-OPEN-NAME",
  "T448.1-5 S0:BOARD-REFUSAL-REASONS",
  "T448.1-6 S0:BOARD-LOCKED-AFTER-FAILED-READ",
  "T448.1-7 S0:BOARD-RENEWAL-STUCK",
  "T448.1-8 S0:MOVE-RIGHT-LAST-FUNNEL",
  "T448.1-9 S0:NEW-SECTION-AFTER-REFUSAL",
  "T448.1-10 S0:NAME-OLD-ELSEWHERE",
  "T448.1-11 S0:NEW-SECTION-REFUSED",
  "T448.1-12 S0:MOVE-PAGE-OTHER-VERSION",
  "T448.2-13 P07:R6B-27",
  "T448.2-14 S0:LANDER-DESCRIBE-LOOK",
  "T448.2-15 S0:UPLOAD-AGAIN-CANCEL",
  "T448.2-16 S0:NEW-FUNNEL-TWO-REQUESTS",
  "T448.2-17 S0:SETTINGS-TWO-SAVES",
  "T448.2-18 S0:SCREENS-SETTINGS-LOOK",
  "T448.2-19 S0:HALF-SAVE-SECOND-REFUSAL",
  "T448.2-20 S0:PIXEL-CHECK-LINE",
  "T448.2-21 S0:SAVE-NO-ANSWER-REST",
  "T448.2-22 S0:ENGINE-LINK-FOOT",
  "T448.2-23 S0:POPUP-GOTO-HALF",
];

export function verify(ok: unknown, pressed: string, seen: unknown, expected: string) {
  if (!ok) throw Error(pressed + " → " + JSON.stringify(seen)?.slice(0, 480) + ", expected " + expected);
}

export type RecordCheck = (id: number, pressed: string, seen: unknown, expected: string, ok: unknown) => void;

// Collect observations during one visit. A wrong result never interrupts a later press.
export function visit(ids: number[], action: string, run: (width: number, record: RecordCheck) => Promise<void>) {
  for (const width of [390, 1280]) describe(action + " at " + width, () => {
    const errors = new Map<number, string[]>(), reached = new Set<number>();
    let once: Promise<void> | undefined;
    const add = (id: number, message: string) => errors.set(id, [...errors.get(id) || [], message]);
    const start = () => run(width, (id, pressed, seen, expected, ok) => {
      reached.add(id);
      try { verify(ok, pressed, seen, expected); } catch (err) { add(id, (err as Error).message); }
    }).catch(err => {
      for (const id of ids) add(id, action + " → " + String(err).replace(/\s+/g, " ").slice(0, 350) + ", expected visit to finish");
    });
    for (const id of ids) it(names[id] + " " + action + " " + width, { timeout: 110_000 }, async () => {
      await (once ??= start());
      if (!reached.has(id)) add(id, "expected a measurement");
      if (errors.has(id)) throw Error(errors.get(id)!.join(" | "));
    });
  });
}
