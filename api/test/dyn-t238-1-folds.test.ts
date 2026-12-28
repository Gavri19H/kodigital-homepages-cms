// T238.1: More and After hold what they say. From the page tasks/T238-tester.md alone, in the real editor at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser } from "./helpers/dyn-t74-shop";
import { design, firstLine, folds, namesIn, only, open, panel, pick, shoot, shutOthers, withWorld } from "./helpers/dyn-t238-shop";

const MORE = ["Warnings", "Order summary", "Payment methods", "Guarantee and legal", "Buttons and labels", "Bank errors", "Loading problems", "Account problems", "Price errors", "Busy messages", "PayPro"];
const AFTER = ["After payment", "If payment fails", "Load on opening", "Name in reports"];
afterAll(closeBrowser);
describe.skipIf(!hasBrowser).each([390, 1280])("%ipx", width => {
  it("T238.1 row 1 the folds of Content, their order and what each holds [S0:CMS-DESIGN-PASS]", () => withWorld(async w => {
    const p = await open(w, "BUY", width), miss: string[] = [], first = await folds(p), top = first.filter(one => one.depth === 0);
    if (JSON.stringify(top.slice(-3).map(one => one.name)) !== '["More","After","Advanced"]') miss.push("BUY: the last three folds are " + JSON.stringify(top.map(one => one.name)));
    if (top.some(one => one.open)) miss.push("BUY: open at first: " + JSON.stringify(top));
    for (const [fold, names] of [["More", MORE], ["After", AFTER]] as const) {
      const q = await open(w, "BUY", width); await only(q, [fold]); await q.waitForTimeout(1500); const saw = await namesIn(q, fold);
      if (fold === "After") {
        // T247 places the failure outcome in a read-only payment row.
        const after = panel(q).locator("details[open]").filter({has:q.locator(":scope > summary", {hasText:/^After$/})});
        const failure = after.locator("[data-part-rows] li:visible").filter({hasText:"If payment fails"});
        expect(await failure.locator("span:visible").allInnerTexts()).toEqual(["If payment fails","Stays, shows why"]);
        const topOf = async (name: string) => (await after.getByText(name,{exact:true}).filter({visible:true}).boundingBox())!.y;
        const y = await topOf("If payment fails");
        expect(y).toBeGreaterThan(await topOf("After payment"));
        expect(y).toBeLessThan(await topOf("Load on opening"));
        saw.splice(saw.indexOf("After payment")+1, 0, await failure.locator("span").first().innerText());
      }
      if (JSON.stringify(saw) !== JSON.stringify(names)) miss.push(`BUY, ${fold} holds ${JSON.stringify(saw)}`);
      const inner = (await folds(q)).filter(one => one.depth > 0); for (const one of [...top, ...inner]) if (/\d|\(/.test(one.name)) miss.push(`BUY, a number behind "${one.name}"`);
      for (const one of inner) { const name = one.name.replace(/ ?\(\d+\)$/, ""); await only(q, [name]); const line = await firstLine(q, name); if (line === name) miss.push(`BUY, ${name} repeats its name as its first line`); }
      await q.context().close();
    }
    expect(miss, miss.join("\n")).toEqual([]);
  }), 170_000);
  for (const [screen, names] of [["panel-checkout", []], ["checkout-more", ["More", "Payment methods"]], ["checkout-after", ["After"]]] as [string, string[]][])
    it(`Design ${screen} [DESIGN.md]`, () => withWorld(async w => {
      const p = await open(w, "BUY", width); if (screen === "checkout-more") { await only(p, ["More"]); if (!(await folds(p)).some(one => one.name.startsWith("Payment methods"))) await only(p, ["After"]); }
      await only(p, names); await p.waitForTimeout(1200); if (names.length) await shutOthers(p, screen === "checkout-more" ? [...names, "After"] : names); await shoot(p, screen, width);
      const miss = await design(p, screen); if (!names.length) { const box = (await p.locator("[data-insp-tab]:visible").first().boundingBox())!; if (box.height > (width === 390 ? 844 : 900) || width === 1280 && box.y + box.height > 900) miss.push("Minimal: the open tab ends at " + Math.round(box.y + box.height) + ", it is " + Math.round(box.height) + " high"); }
      expect(miss, miss.join("\n")).toEqual([]);
    }));
  it("Design save-bar [DESIGN.md]", () => withWorld(async w => {
    const p = await open(w, "BUY", width); await pick(p); await shoot(p, "save-bar", width);
    const miss = await design(p, "save-bar", "[data-studio-topbar]", false); expect(miss, miss.join("\n")).toEqual([]);
  }));
});
