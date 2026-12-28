import type { Page } from "playwright";
import type { Region } from "./cms-design";
import { judge as dataDesign } from "./dyn-data-design";

// T117 navigation is measured by dataDesign. T227.1 reserves the table's
// grey disclosure signs for opening rows. Check them separately from copy.
export async function judge(page: Page, region: Region) {
  const arrows = '[data-l11-list] td > .one-arrow[aria-hidden="true"]';
  const findings = await dataDesign(page, {
    ...region, content: [region.content, arrows].filter(Boolean).join(","),
  });
  const wrong = await page.locator(region.root).locator(arrows + ":visible").evaluateAll(items =>
    items.map(e => [e.textContent, getComputedStyle(e).color]).filter(([mark,ink]) =>
      !["▸","▾"].includes(mark ?? "") || ink !== "rgb(107, 118, 136)"));
  if (wrong.length) findings.push({rule:"Look", says:"Table disclosures " + JSON.stringify(wrong)});
  return findings;
}
