// The case of dyn-look-p05-theme-first.test.ts that presses each "Whole funnel look" button. The refile test cannot judge these
// buttons, because their press is meant to change the drawing of the kind (REQUESTS.csv lines 2057 and 2067): it accepts a button
// that changes the drawing only through this list, and only while the case named here is there and runs.
import { existsSync, readFileSync } from "node:fs";

const code = (path: string) => { const url = new URL(`../../src/${path}`, import.meta.url); return existsSync(url) ? readFileSync(url, "utf8") : ""; };
/** P07: the Button press goes beside the saved theme (line 1804). */
export const besideTheme = () => !/\bpromoteToSavedTheme\b/.test(code("admin/leadgen/inspector/studio-records.ts"));
/** The press on a Card is hidden until its own look is carried (S0, line 2101). */
export const cardListed = () => (JSON.parse(code("public/leadgen/look/funnel-look-roles.json") || "[]") as string[]).includes("info_card");

/** Pressed one by one by "the press on part-<kind>", which is never held. */
export const PRESS_KINDS = ["choice", "picture-answers", "multi-select", "yes-no", "dropdown", "number", "date", "address", "free-text", "tick-box", "question-group", "contact",
  "headline", "highlight", "trust", "loading-steps", "ring-loader", "line-chart", "bars-chart", "cycle", "rating", "timer", "plan-stages", "plan-cards", "checkout",
  "addon-offer", "get-app", "iconlist", "car", "amount", "phone", "reviews", "text", "legal"];
/** Pressed by a case of their own, which can be held. */
export const BESIDE = "the press before its kind is listed, %s: this funnel gets the look beside its saved theme, which stays";
export const CARD_LISTED_NAME = "Card: %s";
export const ACCOUNT = "the press on part-create-account: another account form draws the look on the visitor page, and Reset clears the pressed one";
const OWN_CASE: Record<string, { name: string; runs: () => boolean }> = {
  "part-button": { name: BESIDE.replace("%s", "part-button"), runs: besideTheme },
  "part-create-account": { name: ACCOUNT, runs: () => true },
  "part-card": { name: CARD_LISTED_NAME, runs: cardListed },
};
/** The case that presses the button of `entry`, or undefined when there is none or it is held. */
export const pressCase = (entry: string): string | undefined => {
  if (PRESS_KINDS.includes(entry.replace("part-", ""))) return `the press on ${entry}`;
  const own = OWN_CASE[entry];
  return own?.runs() ? own.name : undefined;
};
