import { it } from "vitest";

// Keep the CSV key first, even when a single case has several independent surfaces.
export const rows = [
  "T368.1-1 S0:COLOUR-CONTROL-ONE-FORM",
  "T368.1-2 S0:COLOUR-BOX-SAYS-THEME",
  "T368.1-3 S0:COLOUR-BOX-ONE-PIECE",
  "T368.1-4 S0:RULE-COLOUR-SPOTS",
  "T368.2-5 S0:DEFAULTS-BARS",
  "T368.2-6 S0:THEME-SETTINGS-TOO-LONG",
  "T368.2-7 S0:DEFAULTS-HEIGHT-SIZE",
  "T368.2-8 S0:POPUP-SPEEDS-PLACE",
  "T368.3-9 S0:PANEL-FIRST-NAME-GAP",
  "T368.3-10 S0:FOLD-SMALL-SPACES",
];
export function testRow(width: number, key: number | string, action: string, run: () => Promise<unknown>) {
  const name = typeof key === "number" ? rows[key - 1] : key;
  it(`${name} ${width} ${action}`, async () => {
    try { await run(); }
    catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${action} — ${reason.replace(/\s+/g, " ").slice(0, 600)}`);
    }
  }, 60000);
}
export function need(ok: unknown, seen: unknown, expected: string): asserts ok {
  if (!ok) throw new Error(`expected ${expected}, saw ${JSON.stringify(seen)?.slice(0, 400)}`);
}
