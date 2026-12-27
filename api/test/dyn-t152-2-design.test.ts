import { afterAll, describe, it } from "vitest";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { canvas, edit, keep, place, settled, shoot, standing, still, timingTab, toPlans, TRIALS, visible, visit, type Device } from "./helpers/dyn-t152-page";

for (const width of [390, 1280]) describe(`${width}px`, () => {
  afterAll(closeBrowser);
  for (const [name, short] of [["Cards, the theme's own is List", "cards"], ["List", "list"]] as const) it(`pictures ${short}`, async () => {
    const at = await place(TRIALS[name]), seen: Record<string, unknown> = {};
    try {
      const v = await visit(at, width, `visitor-${short}`); seen.visitor = v.drawn; seen.visitorHtml = await v.page.evaluate(`document.body.innerText`); await v.close();
      const p = await edit(at, width);
      seen.top = await p.evaluate(`[...document.querySelectorAll(".studio-topbar, [data-canvas-switch]")].map(e => e.outerHTML.slice(0, 2500))`);
      for (const device of ["Phone", "Desktop"] as Device[]) {
        const { frame, box } = await canvas(p, device); await toPlans(p, box, frame);
        seen[device] = await settled(p, frame, at.plans); seen[device + " why"] = await shoot(p, `pay-${device.toLowerCase()}${short === "list" ? "-list" : ""}`);
        seen[device + " scale"] = await box.evaluate((e: any) => [e.offsetWidth, e.getBoundingClientRect().width]);
      }
      seen.controls = await p.evaluate(`[...document.querySelectorAll("button, summary, [role=tab], label")].filter(e => e.checkVisibility()).map(e => e.tagName + " " + e.textContent.trim().slice(0, 40) + " " + [...e.attributes].filter(a => /^(data|aria|role|id)/.test(a.name)).map(a => a.name + "=" + a.value.slice(0, 30)).join(" "))`);
      const link = await timingTab(p); await shoot(p, "timing-refused"); await link.click(); await p.waitForTimeout(2500); await still(p);
      seen.timing = await standing(p); seen.frames = await visible(p, "iframe").evaluateAll((l: any[]) => l.map(e => [e.id, e.className, e.offsetWidth, e.parentElement.outerHTML.slice(0, 700)]));
      await shoot(p, "pay-full-timing" + (short === "list" ? "-list" : ""));
      seen.timingControls = await p.evaluate(`[...document.querySelectorAll("button, summary, [role=tab], label")].filter(e => e.checkVisibility()).map(e => e.tagName + " " + e.textContent.trim().slice(0, 40) + " " + [...e.attributes].filter(a => /^(data|aria|role|id)/.test(a.name)).map(a => a.name + "=" + a.value.slice(0, 30)).join(" "))`);
      await p.context().close();
    } finally { keep(`SEEN-${short}-${width}.json`, JSON.stringify(seen, null, 1) + "\n" + JSON.stringify(at.shop.errors)); await at.shop.close(); }
  }, 120_000);
});
