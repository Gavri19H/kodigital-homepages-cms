import { describe, expect, it } from "vitest";
import { labels, twice } from "./helpers/cms-design";
import { judge, noteBreak, WAIT, type Finding } from "./helpers/dyn-t242-offer";
import type { Width } from "./helpers/dyn-t254";
import { Spot, type Place } from "./helpers/dyn-t259";

// T259, the old look of the three pages measured (S0-0726): for each rule marked WRONG one red of the real page goes into BROKEN.md.
// It expects no old look, so that the order that repairs it doesn't turn this red: a rule without a real red gets a planted one.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const WRONG = ["Layout", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
const TITLE: Partial<Record<Place, string>> = { NEW: "New product offer", SPLIT: "Plans split", KEY: "Shop" };
/** What the shared reader doesn't know: the order of the top bar, where Save stands, and the split's two sums. */
const more = (spot: Spot) => spot.page.evaluate(`(() => {
  const out = [], root = document.querySelector("[data-builder]"), seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1;
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const all = [...root.querySelectorAll("*")].filter(seen), at = e => e.getBoundingClientRect(), px = n => Math.round(n);
  const name = all.find(e => own(e) === ${JSON.stringify(TITLE[spot.place === "RULE" ? "SPLIT" : spot.place])} && !e.matches("option,td") && !e.closest("table,select")), back = all.find(e => e.matches("a,button") && /^‹/.test(e.innerText.trim()));
  if (!name || !back) return [{ rule: "SET-UP", says: (name ? "" : "no name; ") + (back ? "" : "no ‹; ") + all.slice(0, 60).map(e => e.tagName + ":" + own(e)).filter(t => /:./.test(t)).join(" | ").slice(0, 700) }];
  if (at(back).left > at(name).left) out.push({ rule: "Layout", says: "‹ starts at " + px(at(back).left) + " px, behind the name at " + px(at(name).left) + " px" });
  const saves = all.filter(e => e.matches("button") && /^Save( offer)?$/.test(e.innerText.trim())), save = saves[0];
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (Math.abs(at(save).top - at(name).top) > 60) {
    out.push({ rule: "Layout", says: "Save stands " + px(at(save).top - at(name).top) + " px under the name, not in the top bar" });
    if (at(save).bottom > innerHeight) out.push({ rule: "Clear", says: "Save ends at " + px(at(save).bottom) + " px in a window of " + innerHeight + ": it must be searched" });
  }
  const tabs = all.filter(e => e.matches("a") && ["Offers", "Sections", "Funnels", "Auction", "Product offers"].includes(e.innerText.trim())), rows = new Set(tabs.map(e => px(at(e).top))).size;
  if (rows > 1) out.push({ rule: "Phone and computer", says: "the five tabs stand in " + rows + " rows" });
  for (const [a, b] of [["Stripe", "PayPro"], ["Test", "Live"], ["Only for visitors who match", "Never for visitors who match"]]) {
    const pair = [a, b].map(w => all.filter(e => own(e) === w && !e.matches("option,td") && !e.closest("table,select"))[0]);
    if (!pair[0] || !pair[1]) continue;
    const [x, y] = pair.map(at);
    if (Math.abs(x.top - y.top) > 4) out.push({ rule: "Phone and computer", says: a + " and " + b + " stand in two rows" });
    else if (y.left - x.right > 2 && getComputedStyle(pair[0]).borderTopRightRadius !== "0px" && getComputedStyle(pair[1]).borderTopLeftRadius !== "0px" && getComputedStyle(pair[1]).borderLeftWidth !== "0px")
      out.push({ rule: "Controls", says: a + " and " + b + " are two loose buttons, " + px(y.left - x.right) + " px apart, not one bar" });
  }
  const text = root.innerText, bar = text.match(/Shop · (\\d+) %/), sum = text.match(/add up to (\\d+) %/);
  if (bar && sum && bar[1] !== sum[1]) out.push({ rule: "Clear", says: "the bar says " + bar[1] + " %, the line under it " + sum[1] + " %" });
  return out; })()`) as Promise<Finding[]>;
const read = async (spot: Spot) => [...await more(spot), ...await judge(spot.page, { root: "[data-builder]", tables: true, panelSpacing: true, fits: true })];
const PLANT: Record<typeof WRONG[number] | "One place", string> = {
  "Layout": `(() => { const a = [...document.querySelectorAll("[data-builder] a, [data-builder] button")].find(e => /^‹/.test(e.innerText.trim())); a.style.cssText = "position:relative;left:600px"; })()`,
  "Minimal": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<div style="height:1800px">.</div>')`,
  "Words": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", "<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>")`,
  "Controls": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<input type="file">')`,
  "Look": `document.querySelector("[data-builder] button").style.cssText = "background:#ff69b4;font-size:17px"`,
  "Clear": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", "<p>Shop · 100 %</p><p>add up to 60 %</p>")`,
  "Phone and computer": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<div style="width:2000px">wide</div>')`,
  "One place": `document.querySelector("[data-builder] label:not([hidden])").insertAdjacentHTML("afterend", "<label>Planted twice</label><label>Planted twice</label>")`,
};

describe("T259 the old look, measured", () => {
  const real = new Set<string>();
  const print: string[] = [];
  for (const place of ["NEW", "SPLIT", "KEY"] as const) for (const width of [390, 1280] as Width[])
    for (const at of place === "SPLIT" ? ["SPLIT", "RULE"] as const : [place]) it(`marks ${at} at ${width}`, async () => {
      const spot = new Spot(at, width);
      let found: Finding[] = [];
      try { await spot.open(); await spot.type(); found = await read(spot); } finally { await spot.close(); }
      expect(found.filter(f => f.rule === "SET-UP"), "SET-UP").toEqual([]);
      for (const rule of WRONG) {
        const says = [...new Set(found.filter(f => f.rule === rule).map(f => f.says.replace(/\s+/g, " ")))];
        console.log(`T259 MARK | ${at} | ${width} | ${rule} | ${says.length} | ${says.slice(0, 4).join(" ;; ").slice(0, 420)}`);
        if (says.length) { real.add(rule); noteBreak(rule, `${at} at ${width}, the real page, nothing planted`, says[0]!.slice(0, 200)); }
      }
    }, WAIT * 2);
  it("marks planted where the real page shows none", async () => {
    const spot = new Spot("SPLIT", 1280);
    try {
      await spot.open(); await spot.type();
      const before = await read(spot), twiceBefore = twice(await labels(spot.page, "[data-builder]"));
      for (const rule of WRONG) if (!real.has(rule)) {
        await spot.page.evaluate(PLANT[rule]);
        const red = (await read(spot)).find(f => f.rule === rule && !before.some(b => b.says === f.says));
        expect(red, `${rule} notices its planted fault`).toBeTruthy();
        noteBreak(rule, "PLANTED on the split at 1280, the real pages show no red", red!.says); print.push(rule);
      }
      await spot.page.evaluate(PLANT["One place"]);
      const red = twice(await labels(spot.page, "[data-builder]")).find(f => !twiceBefore.some(b => b.says === f.says));
      expect(red, "One place notices its planted fault").toBeTruthy();
      noteBreak("One place", "PLANTED on the split at 1280: a label twice", red!.says); print.push("One place");
    } finally { await spot.close(); }
    console.log("T259 MARK planted: " + print.join(", "));
  }, WAIT * 2);
});
