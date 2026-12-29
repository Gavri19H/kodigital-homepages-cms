import type { Page } from "playwright";
import { judgeSource, type Finding, type Region } from "./cms-design";

// Keep the shared reader's checks (including planted faults) and specialize only
// the expectations that changed for these screens. Fail if the reader changes.
function orderedJudge(...changes: [RegExp, string][]) {
  let source = judgeSource();
  for (const [pattern, replacement] of changes) {
    if (!pattern.test(source)) throw new Error("CMS design reader no longer contains " + pattern);
    source = source.replace(pattern, replacement);
  }
  return (page: Page, region: Region) =>
    page.evaluate(`{ const __name = f => f; ${source}(${JSON.stringify(region)}) }`) as Promise<Finding[]>;
}

// 18ae8ce04: the chooser has no search icon. Library searches still need its inset.
export const judgeThemes = orderedJudge(
  [/\[\s*6,\s*8,\s*6,\s*32\s*,?\s*\]/, '[6, 8, 6, e.matches("#lg-theme-chooser-search") && !e.parentElement.querySelector(".lg-lib-search-ico") ? 8 : 32]'],
);

// T228: the heading is the routing card's entire clickable face.
const heading = 'e.matches("#lg-qr-rail[data-qr-screens] button.lg-qr-head")';
export const judgeRouting = orderedJudge(
  [/radius\s*=\s*condition\s*\?\s*5\s*:\s*7\b/, `radius = ${heading} ? 9 : condition ? 5 : 7`],
  [/k\s*===\s*["']button["']\s*&&\s*near\(r,\s*6\)/, `!${heading} && $&`],
);

// T117: these two buttons navigate between screens. Keep the one-row check.
export const judgeData = orderedJudge(
  [/L\.some\(\s*\(?e\)?\s*=>\s*parseFloat\(getComputedStyle\(e\)\.borderTopLeftRadius\)/,
    'L.length === 2 && L[0].matches("[data-insp-screen=scr-connections]") && L[1].matches("[data-insp-screen=scr-event-plan]") ? L.some(button => getComputedStyle(button).borderTopLeftRadius !== "999px") : $&'],
);
