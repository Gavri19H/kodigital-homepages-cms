import type { Page } from "playwright";
import { expect } from "vitest";
import { judge, labels, twice } from "./cms-design";

// T120/T239 regions. Keep operator content out of the label count. Use the
// painted instance when the inspector has also mounted hidden copies.
export async function inspect(page: Page, selector: string, action: string, errors: string[] = []) {
  const root = "[data-t459-region]";
  const region = page.locator(selector).filter({visible:true}).first();
  if (!await region.count()) errors.push("missing " + selector);
  else {
    await region.evaluate((e:any) => e.setAttribute("data-t459-region",""));
    try {
      const findings = await judge(page, { root, panelSpacing:true, fits:true, content:"[data-dyn-var-list], [data-choice-row] input, [data-l1-row] input" });
      for (const f of [...findings,...twice(await labels(page,root))]) errors.push(f.rule + " " + f.says);
      const layout = await page.evaluate(() => {
        const w = globalThis as any, d = w.document;
        const visible = (s:string) => Array.from(d.querySelectorAll(s) as any[]).filter((e:any)=>e.getClientRects().length);
        const issues:string[] = [];
        const tabs = visible("[data-insp-tab-btn]").filter((e:any)=>e.closest("[data-insp-entry]")).map((e:any)=>e.textContent.trim());
        if (tabs.length && tabs.some((x:string)=>!["Content","Style","Animation","Show when"].includes(x))) issues.push("Side panel " + tabs.join("/"));
        if (d.documentElement.scrollWidth > w.innerWidth + 1) issues.push("Phone and computer horizontal scroll");
        const funnel = visible(".lg-qtab").map((e:any)=>e.textContent.trim());
        if (funnel.length && funnel.join("/") !== "Screens/Look/Logic/Data/Launch") issues.push("Funnel editor " + funnel.join("/"));
        return issues;
      });
      errors.push(...layout);
    } finally { await region.evaluate((e:any)=>e.removeAttribute("data-t459-region")); }
  }
  expect.soft(errors.length === 0, action + " expected usable CMS controls, saw " + errors.join(" | ").replace(/\s+/g," ").slice(0,1200)).toBe(true);
}
