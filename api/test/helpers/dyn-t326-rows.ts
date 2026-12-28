const ids = [
  "T326.1-1 S0:SAVE-DESTINATION-NAMES",
  "T326.1-2 S0:OFFER-ROWS-LOOK",
  "T326.1-3 S0:SAVE-DESTINATION-EMPTY",
  "T326.1-4 S0:OFFER-LINK-AFTER-RENAME",
  "T326.1-5 S0:NAME-SAVES-TO-TWO-BOXES",
  "T326.1-6 S0:NAME-SWAP-OFFER",
  "T326.1-7 S0:SLIDER-DESTINATION",
  "T326.1-8 S0:NEW-PART-LINK",
  "T326.1-9 S0:ADDRESS-ADD-TWICE",
  "T326.1-10 S0:T212-ONE-PLACE",
  "T326.2-11 S0:TITLE-NOTE-TWICE",
  "T326.2-12 S0:VALUE-NAME-BEFORE-SAVE",
  "T326.2-13 S0:HIDDEN-TITLE-SECOND-VALUE",
  "T326.2-14 S0:VARIABLE-NAME-NO-QUOTE",
  "T326.2-15 S0:VARIABLE-NOTE-OTHER-PARTS",
  "T326.2-16 S0:VARIABLE-PREVIEW-TWICE",
  "T326.2-17 S0:FORMATS-TWICE",
  "T326.2-18 S0:SAMPLE-NOT-LOADED-WORDS",
  "T326.2-19 S0:VALUE-NAME-BESIDE-WINDOW",
  "T326.2-20 S0:CANVAS-CITY-TITLE",
  "T326.2-21 S0:VARIABLE-MARK-COLOUR",
  "T326-save-panel-1",
  "T326-save-panel-2",
  "T326-save-panel-3",
  "T326-save-panel-4",
  "T326-save-panel-5",
  "T326-save-panel-6",
  "T326-longest-panel-partners",
  "T326-longest-panel-name",
  "T326-longest-panel-address",
  "T326-longest-panel-variable",
  "T326-longest-panel-text",
  "T326-longest-panel-subtitle",
] as const;
export function title(number: number, width: number, step = "") {
  return [ids[number - 1], step, width].filter(Boolean).join(" ");
}
export function report(step: string, seen: unknown, expected: unknown) {
  return step + " | saw " + JSON.stringify(seen) + " | expected " + JSON.stringify(expected);
}
export async function run(step: string, body: () => Promise<void>) {
  try { await body(); }
  catch (e) {
    const lines = String(e).split("\n").map(x => x.trim()).filter(Boolean);
    throw Error(step + " | " + lines.slice(0, 3).join(" ").replace(/\s+/g, " ") + (lines[0]?.includes("expected") ? "" : " | expected " + step + " to finish"));
  }
}
