// Case IDs from T367-cases.csv. Keep one failure local to the press that produced it,
// even when several heights, names or ways of closing use the same loaded page.
export const widths = [390, 1280] as const;
export type Width = typeof widths[number];
export const menu = "T367.1-1 S0:THEMES-MENU-LOW-WINDOW";
export const redirect = "T367.1-2 S0:TEMPLATE-MENU-OVER-NAME";
export const close = "T367.1-3 S0:COLOUR-MENU-CLOSE-STILL";
export const head = "T367.2-4 S0:THEMES-TOP-TABS";
export const covered = "T367.2-5 S0:THEMES-SAVE-COVERED-390";
export const save = "T367.2-6 S0:THEME-SAVE-390";
export const list = "T367.2-7 S0:THEMES-LIST-CUT-390";
export const ask = "T367.3-8 S0:ASK-THEMES";
export const words = "T367.3-9 S0:THEMES-ROLE-WORDS";
export const notes = "T367.3-10 S0:NOTE-LOOK";
export const failures = ["refused", "lost answer then Save again", "second window", "pressed twice", "leave unsaved", "copy and A/B"] as const;
export class Rows {
  private errors: string[] = [];
  check(pressed: string, seen: unknown, expected: string, ok: boolean) {
    if (!ok) this.errors.push(pressed + " → saw " + JSON.stringify(seen) + ", expected " + expected);
  }
  async try(pressed: string, expected: string, run: () => Promise<void>) {
    try { await run(); }
    catch (e) { this.check(pressed, String(e).replace(/\s+/g, " ").slice(0, 230), expected, false); }
  }
  finish() {
    if (this.errors.length) throw new Error(this.errors.join(" | ").replace(/\s+/g, " "));
  }
}
