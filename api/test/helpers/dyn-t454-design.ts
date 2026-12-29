import { expect } from "vitest";
import type { Page } from "playwright";
import { judge, picture, labels, twice } from "./cms-design";
import { layout, wide } from "./dyn-t343d";

export async function design(page: Page, name: string, studio = true) {
  const root = studio ? ".studio-cell-inspector" : "main";
  const region = { root, panelSpacing: studio, fits: studio };
  await picture(page, "T454-" + name + "-" + page.viewportSize()!.width);
  const faults = [...await judge(page, region), ...twice(await labels(page, root))];
  const overflow = await wide(page);
  if (overflow) faults.push({ rule: "Phone and computer", says: String(overflow) });
  if (studio) {
    faults.push(...await judge(page, { root: "[data-studio-topbar]" }));
    const places = await layout(page);
    if (!places.bar.length || places.save === "no Save" || page.viewportSize()!.width >= 1280 &&
        !(places.layers[0]! < places.canvas[0]! && places.canvas[0]! < places.panel[0]!))
      faults.push({rule: "Layout", says: JSON.stringify(places)});
    const tabs = await page.locator("[data-insp-tab-btn]:visible").allInnerTexts();
    if (tabs.includes("Show when") && tabs.join("/") !== "Content/Style/Animation/Show when")
      faults.push({ rule: "Side panel", says: tabs.join("/") });
  }
  expect(faults.map(f => f.rule + " " + f.says).join(" | "), name).toBe("");
}
