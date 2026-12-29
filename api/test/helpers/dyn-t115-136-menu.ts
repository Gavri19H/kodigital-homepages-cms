import type { Page } from "playwright";
import { judgeSource, type Region, type Finding } from "./cms-design";

// Studio's tool switch and funnel count have their own type and insets.
// Keep all other menu checks, including the planted faults.
export function judgeStudioMenu(page: Page, region: Region): Promise<Finding[]> {
  const source = judgeSource()
    .replace(/menuEntry\(e\)\s*&&\s*words\(t\)\s*>\s*3/, 'menuEntry(e) && (e.matches("[data-studio-usage]") ? !/^Used in 1 funnel$/.test(t) : words(t)>3)')
    .replace(/(k\s*===\s*["']menu entry["']\s*&&\s*!mine\(e\)\)\s*\{)/, '$1 const usage=e.matches("[data-studio-usage]"), tool=e.matches("[data-studio-tools] button");')
    .replace(/(parseFloat\(s.fontSize\)\s*!==\s*)11\.5/, '$1(usage || tool ? 10.5 : 11.5)')
    .replace(/s\.padding(Top|Bottom|Left|Right)\s*!==\s*["']([47])px["']/g, (_, side, size) =>
      `s.padding${side} !== (usage ? "${size === "4" ? 2 : 8}px" : "${size}px")`);
  return page.evaluate(`{ const __name = f => f; ${source}(${JSON.stringify(region)}) }`) as Promise<Finding[]>;
}
