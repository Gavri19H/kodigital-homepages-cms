import type { Page } from "playwright";
import { judge as cms, type Region } from "./cms-design";

// T117 gives Data a second navigation row. Only this pair of destinations
// uses the round navigation style instead of a joined setting.
export async function judge(page: Page, region: Region) {
  const findings = await cms(page, region);
  // The region may itself stand inside the panel, so the panel is looked for from the page, not from the region.
  const links = page.locator('.lg-qpanel[data-panel="dyn-connectors"] .lg-insp-screens > [data-insp-screen]:visible');
  const row = await links.evaluateAll((items, root) => items.filter((item: any) => item.closest(root)).map((item: any) => ({
    id: item.getAttribute("data-insp-screen"), name: item.textContent!.trim(),
    radius: item.ownerDocument.defaultView.getComputedStyle(item).borderTopLeftRadius, active: item.getAttribute("aria-pressed"),
  })), region.root);
  if (!row.length) return findings;
  if (row.map(item => item.id).join("|") !== "scr-connections|scr-event-plan" ||
      row.map(item => item.name).join("|") !== "Funnel connections|Event plan" ||
      row.some(item => item.radius !== "999px") || row.filter(item => item.active === "true").length !== 1) {
    findings.push({ rule: "Controls", says: "Data navigation: " + JSON.stringify(row) });
  } else {
    const old = findings.findIndex(f => f.rule === "Controls" &&
      f.says === "round loose choices instead of a bar: Funnel connections, Event plan");
    if (old >= 0) findings.splice(old, 1);
  }
  return findings;
}
