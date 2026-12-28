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
  // The shared judge finds panels below the region. The grid uses the panel
  // itself and Save settings uses just its header, both with T229 navigation.
  const panel = '.lg-qpanel[data-panel="dyn-connectors"]';
  const root = page.locator(region.root).and(page.locator(`${panel}, ${panel} [data-insp-host] > .builder-head`));
  const row = await root.locator('.lg-insp-screens > [data-insp-screen]:visible').evaluateAll(items =>
    items.map(e => [e.getAttribute("data-insp-screen"), e.textContent?.trim(),
      e.ownerDocument.defaultView!.getComputedStyle(e).borderTopLeftRadius, e.getAttribute("aria-pressed")]));
  if (await root.count()) {
    const valid = row.length === 2 && row[0]![0] === "scr-connections" && row[1]![0] === "scr-event-plan"
      && row[0]![1] === "Funnel connections" && row[1]![1] === "Event plan"
      && row.every(r => r[2] === "999px") && row.filter(r => r[3] === "true").length === 1;
    if (!valid) findings.push({ rule: "Controls", says: "Data navigation: " + JSON.stringify(row) });
    else {
      const setting = findings.findIndex(f => f.rule === "Controls" &&
        f.says === "round loose choices instead of a bar: Funnel connections, Event plan");
      if (setting >= 0) findings.splice(setting, 1);
    }
  }
  const wrong = await page.locator(region.root).locator(arrows + ":visible").evaluateAll(items =>
    items.map(e => [e.textContent, e.ownerDocument.defaultView!.getComputedStyle(e).color]).filter(([mark,ink]) =>
      !["▸","▾"].includes(mark ?? "") || ink !== "rgb(107, 118, 136)"));
  if (wrong.length) findings.push({rule:"Look", says:"Table disclosures " + JSON.stringify(wrong)});
  return findings;
}
