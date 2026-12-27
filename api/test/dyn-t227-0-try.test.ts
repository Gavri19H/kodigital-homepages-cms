import { describe, it } from "vitest";
import { inPlace, js, keep, look, shoot } from "./helpers/dyn-t227-page";
for (const width of [390, 1280]) describe(width + "px", () => {
  it("T227 try connections", () => inPlace(width, "connections", {}, async (w, p) => {
    const why = await shoot(p, "try-connections");
    keep(`try-connections-${width}.txt`, [why, JSON.stringify(await look(p, "connections")), w.gets.join("\n"), await js(p, "T227.outline(T227.plus()?.parentElement.parentElement, 6)")].join("\n\n"));
  }), 90_000);
  it("T227 try plan", () => inPlace(width, "plan", { plan: "spring" }, async (w, p) => {
    const why = await shoot(p, "try-plan"), g = await look(p, "plan"); await p.locator("button:visible", { hasText: /^\s*Start\s*$/ }).first().click(); await p.waitForTimeout(400); await shoot(p, "try-open");
    keep(`try-plan-${width}.txt`, [why, JSON.stringify(g), JSON.stringify(await look(p, "plan")), await js(p, "T227.outline(T227.table('plan')?.parentElement.parentElement, 6)")].join("\n\n"));
  }), 90_000);
});
