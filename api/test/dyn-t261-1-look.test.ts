import { afterAll, describe, expect, it } from "vitest";
import { breakIt, noteBreak, twice, WAIT } from "./helpers/dyn-t242-offer";
import type { Width } from "./helpers/dyn-t254";
import { labels } from "./helpers/cms-design";
import { lookAt, Pages, STATE, told, type Name, type State } from "./helpers/dyn-t261-pages";

// T261: Offer rules, the product split and New product offer in the one look of LOOK. Expected values are the page's, never the build's.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const SOURCE = { 1: "[S0:EDITORS-OLD-LOOK]", 2: "[S0:EDITOR-TABS-SHAPE]" }, LONG = WAIT * 2;
// T302 dresses the generic × as a text button, using its visible name.
const removeCondition = "#lg-frr-cond-mount .lg-rb-row > button.btn-danger:visible";

for (const width of [390, 1280] as const satisfies readonly Width[]) describe(`${width}px`, () => {
  // One shop, opened by whichever trial comes first; every trial goes to its place by a fresh load.
  let shop: Promise<Pages> | undefined;
  const at = async (place: Name) => { const s = await (shop ??= new Pages(width).open()); await s.go(place); return s; };
  afterAll(async () => { if (shop) expect(await (await shop).close(), "requests that leave the shop").toEqual([]); }, LONG);
  const wrong: string[] = [];
  const holds = async (s: Pages, where: string, state: State) => {
    const misses = await lookAt(s, state);
    if (state === STATE["EDIT CONDITION"]) {
      // T289 uses segments for timing and status. T302 puts a narrow
      // remove action in each condition. Check those against their own sizes.
      const buttons = s.page.locator("#lg-frr-modal");
      const rows = await buttons.locator(`.lg-frr-segitem:visible, ${removeCondition}`).evaluateAll((nodes: any[]) =>
        nodes.map(e => {
          const style = e.ownerDocument.defaultView.getComputedStyle(e);
          return [e.innerText.trim(), style.fontSize, style.fontWeight, style.borderRadius, style.padding];
        }));
      const remove = Array.from({ length: where === "EDIT fullest" ? 2 : 1 }, () => ["Remove","11.5px","600","7px","0px 4px"]);
      const segment = (name: string) => [name,"10.5px","600","6px","5px 10px"];
      const names = ["Before the auction","After the offer","Match all","Match any","Active","Disabled"];
      expect(rows).toEqual([...names.slice(0,4).map(segment), ...remove, ...names.slice(4).map(segment)]);
      for (const [name] of rows) {
        for (const measure of name === "Remove" ? ["inside"] : ["size","corners","inside"]) {
          const index = misses.findIndex(m => m.kind === "button" && m.who === name && m.measure === measure);
          if (index >= 0) misses.splice(index, 1);
        }
      }
    }
    const lines = told(misses); for (const line of lines) wrong.push(`${where} | ${line}`); if (lines.length) console.log(`T261 ${width} ${where}\n  ` + lines.join("\n  ")); };
  const row = (number: 1 | 2, place: string, run: () => Promise<void>) => it(`T261.1 row ${number} ${place} ${SOURCE[number]}`, async () => {
    wrong.length = 0; await run(); expect(wrong, wrong.join("\n")).toEqual([]);
  }, LONG);

  for (const [place, screen] of [["NEW", "offer-new"], ["SPLIT", "offer-split"], ["SPLIT RULES", "offer-split-rules"], ["RULES", "offer-rules"], ["EDIT", "offer-rule-edit"]] as const)
    row(1, place, async () => { const s = await at(place); await s.shoot(screen); await holds(s, place, STATE[place]); });

  row(2, "NEW, More of the product open", async () => {
    const s = await at("NEW");
    await s.pressable("More", s.page.locator("[data-l8-product]").first()).click(); await s.rest();
    await s.tall("offer-new-more");
    const state = { ...STATE.NEW, need: [...STATE.NEW.need, "remove"] };
    await holds(s, "NEW More", state);
    await s.pressable("Add product").click(); await s.pressable("+ Add price list").click(); await s.rest();
    expect(await s.page.locator("[data-l8-product]:visible").count(), "SET-UP: two products").toBe(2);
    await s.tall("FULLEST-new");
    await holds(s, "NEW fullest", state);
  });
  row(2, "SPLIT RULES, a condition and Advanced open", async () => {
    const s = await at("SPLIT RULES"); await s.advanced(); await holds(s, "SPLIT RULES Advanced", STATE["SPLIT RULES"]);
  });
  row(2, "SPLIT, Try a visitor and Used by", async () => {
    const s = await at("SPLIT");
    await s.pressable("Try a visitor").click(); await s.rest(); await s.shoot("offer-split-try"); await holds(s, "SPLIT Try a visitor", STATE["SPLIT TRY"]);
    await s.pressable("Used by").click(); await s.rest(); await s.shoot("offer-split-used"); await holds(s, "SPLIT Used by", STATE["SPLIT USED"]);
  });
  row(2, "EDIT, a condition, Allowed URL and More open", async () => {
    const s = await at("EDIT");
    // Winter starts as Eligibility. Only a redirect before the auction has a URL.
    await s.page.locator("#lg-frr-type").selectOption("redirect_direct_offer");
    await s.condition();
    // 3f2461600 split the rule window's Advanced group.
    for (const [name, selector] of [["Allowed URL", "#lg-frr-redirect-url"], ["More", "#lg-frr-status-name"]] as const) {
      const summary = s.pressable(name, s.page.locator("#lg-frr-modal"));
      if (!await summary.evaluate(e => e.parentElement!.hasAttribute("open"))) await summary.click();
      await s.page.locator(selector).waitFor({ state: "visible" });
    }
    await s.rest();
    await s.shoot("offer-rule-edit-advanced"); await holds(s, "EDIT Allowed URL and More", STATE["EDIT CONDITION"]);
    await s.pressable("+ or").click(); await s.rest();
    expect(await s.page.locator(`[role=dialog] ${removeCondition}`).filter({ hasText: /^\s*Remove\s*$/ }).count(), "SET-UP: two conditions").toBe(2);
    await s.pressable("Save rule").evaluate((e: any) => { for (let up = e; up; up = up.parentElement) if (up.closest("[role=dialog]")) up.scrollTop = up.scrollHeight; });
    await s.shoot("FULLEST-edit"); await holds(s, "EDIT fullest", STATE["EDIT CONDITION"]);
  });
  row(2, "EDIT, Cancel, then Auction", async () => {
    const s = await at("EDIT"); await s.pressable("Cancel", s.page.locator("[role=dialog]")).click();
    await s.page.locator("[role=dialog]:visible").waitFor({ state: "hidden" }); await s.rest(); await holds(s, "EDIT Cancel", STATE.RULES);
    await s.ownTab("Auction").click(); await s.pressable("+ New rule").waitFor({ state: "hidden" }); await s.rest();
    await s.shoot("offer-rules-auction"); await holds(s, "EDIT Auction", STATE.AUCTION);
  });

  // [rule, what, place, mark of the loop, property, value, kind, measure of the miss it must bring]
  const plants: [string, string, Name, string, string, string, string, string][] = [
    ["Look", "a tab in 17 px", "SPLIT", "tab", "font-size", "17px", "tab", "size"], ["Look", "a tab in 500", "SPLIT", "tab", "font-weight", "500", "tab", "weight"],
    ["Look", "a tab with corners 3", "SPLIT", "tab", "border-radius", "3px", "tab", "corners"], ["Look", "a tab inside 1 px", "SPLIT", "tab", "padding", "1px", "tab", "inside"],
    ["Look", "the picked tab in magenta", "SPLIT", "picked", "color", "#ff00ff", "tab", "picked words"], ["Look", "the picked tab on lime", "SPLIT", "picked", "background-color", "#00ff00", "tab", "picked ground"],
    ["Look", "the name in 500", "SPLIT", "name", "font-weight", "500", "name", "weight"], ["Look", "‹ in 17 px", "SPLIT", "back", "font-size", "17px", "back", "size"], ["Look", "‹ with corners 3", "SPLIT", "back", "border-radius", "3px", "back", "corners"],
    ["Look", "a table head on lime", "SPLIT", "head", "background-color", "#00ff00", "head", "ground"], ["Look", "a table head in 17 px", "SPLIT", "head", "font-size", "17px", "head", "size"], ["Look", "a table head as written", "SPLIT", "head", "text-transform", "lowercase", "head", "letters"],
    ["Look", "a cell inside 1 px", "SPLIT", "cell", "padding", "1px", "cell", "inside"], ["Look", "a cell's line in magenta", "SPLIT", "cell", "border", "1px solid #ff00ff", "cell", "line"], ["Look", "a cell in 17 px", "RULES", "cell", "font-size", "17px", "cell", "size"],
    ["Look", "a box in 17 px", "SPLIT", "box", "font-size", "17px", "list", "size"], ["Look", "a box with corners 3", "SPLIT", "box", "border-radius", "3px", "list", "corners"], ["Look", "a box inside 1 px", "SPLIT", "box", "padding", "1px", "list", "inside"], ["Look", "a box's line in magenta", "SPLIT", "box", "border-color", "#ff00ff", "list", "line"],
    ["Look", "a condition's box with corners 6", "SPLIT RULES", "condition box", "border-radius", "6px", "condition list", "corners"],
    ["Look", "a button in 17 px", "SPLIT", "button", "font-size", "17px", "button", "size"], ["Look", "a button with corners 3", "SPLIT", "button", "border-radius", "3px", "button", "corners"], ["Look", "a button inside 1 px", "SPLIT", "button", "padding", "1px", "button", "inside"], ["Look", "Remove in magenta", "SPLIT", "remove", "color", "#ff00ff", "button", "words"],
    ["Look", "a setting's name in capitals", "SPLIT", "label", "text-transform", "capitalize", "label", "letters"], ["Look", "a setting's name in magenta", "SPLIT", "label", "color", "#ff00ff", "label", "words"], ["Look", "a setting's name in 17 px", "SPLIT", "label", "font-size", "17px", "label", "size"], ["Look", "a setting's name in Courier", "SPLIT", "label", "font-family", "Courier", "font", "family"],
    ["Look", "a card's name in 17 px", "SPLIT RULES", "card", "font-size", "17px", "card", "size"], ["Look", "Active with a line", "RULES", "Active", "border", "3px solid #000", "Active", "line"], ["Look", "Active in magenta", "RULES", "Active", "color", "#ff00ff", "Active", "words"], ["Look", "Disabled on lime", "RULES", "Disabled", "background-color", "#00ff00", "Disabled", "ground"],
    ["Layout", "‹ far on the right of the name", "RULES", "back", "translate", "900px 0", "row", "order"], ["Phone and computer", "‹ under the name", "RULES", "back", "translate", "0 57px", "row", "rows"],
    ["Phone and computer", "a tab in a second row", "RULES", "tab", "translate", "0 41px", "row", "rows"], ["Phone and computer", "one of the page's own tabs in a second row", "SPLIT", "[data-t261-own]", "translate", "0 41px", "row", "own tabs"], ["Phone and computer", "a tab half outside the window", "RULES", "tab", "translate", "-3000px 0", "row", "whole"],
    ["Phone and computer", "the page wider than the window", "RULES", "name", "min-width", "4000px", "page", "sideways"], ["Look", "no table head in sight", "SPLIT", "all head", "visibility", "hidden", "head", "there"],
  ];
  it(`T261.1 row 1 planted: every measure sees its fault [builds/DESIGN.md]`, async () => {
    const missed: string[] = [], N = JSON.stringify;
    for (const place of ["SPLIT", "SPLIT RULES", "RULES"] as const) {
      const s = await at(place), { page } = s;
      for (const [rule, what, , mark, property, value, kind, measure] of plants.filter(one => one[2] === place)) {
        const old = new Set((await lookAt(s, STATE[place])).map(one => N(one))), every = mark.startsWith("all "), css = mark.startsWith("[") ? mark : `[data-t261=${N(mark.replace("all ", ""))}]`;
        const found = await page.evaluate(`{ window.__t261 = [...document.querySelectorAll(${N(css)})].slice(0, ${every ? 999 : 1}).map(e => [e, e.getAttribute("style")]);
          for (const [e] of window.__t261) { e.style.setProperty("transition", "none", "important"); e.style.setProperty(${N(property)}, ${N(value)}, "important"); } window.__t261.length }`);
        const red = (await lookAt(s, STATE[place])).find(one => one.kind === kind && one.measure === measure && !old.has(N(one)));
        await page.evaluate(`for (const [e, style] of window.__t261) style === null ? e.removeAttribute("style") : e.setAttribute("style", style)`);
        if (red) noteBreak(rule, `${place} ${width} ${what}`, told([red])[0]!); else missed.push(`${what} (${found} planted)`);
      }
      if (place === "SPLIT") {
        // The long name's title, and the marks that only the reviewer judges: their readers see a fault too.
        const title = async (put: string) => { await page.evaluate(put); return (await lookAt(s, STATE.SPLIT)).filter(one => one.kind === "name").map(one => told([one])[0]!); };
        if (width === 390) { const red = (await title(`{ const e = document.querySelector("[data-t261=name]"); e.closest("[title]")?.setAttribute("title", "Mai"); e.title = "Mai"; }`)).find(one => /title Mai/.test(one)); if (red) noteBreak("Look", "SPLIT 390 a title that isn't whole", red); else missed.push("title"); }
        const add = (html: string) => `{ const e = document.createElement("div"); e.id = "t261"; e.style.cssText = "position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important"; e.innerHTML = ${N(html)}; document.querySelector("[data-builder]").append(e); }`, undo = `document.querySelector("#t261")?.remove()`;
        for (const [rule, what, html] of [["Words", "a five word label", "<label>Choose another name right here</label>"], ["Controls", "a native slider", "<input type=range>"]] as const)
          if (!await breakIt(page, { root: "[data-builder]" }, rule, `SPLIT ${width} ${what}`, add(html), undo)) missed.push(rule);
        await page.evaluate(add("<label>Twice here</label><label>Twice here</label>")); const two = twice(await labels(page, "[data-builder]")).find(one => /twice here/.test(one.says)); await page.evaluate(undo);
        if (two) noteBreak("One place", `SPLIT ${width} a name twice`, two.says); else missed.push("One place");
      }
      if (place === "SPLIT RULES") {
        const old = new Set((await lookAt(s, STATE[place])).map(one => N(one)));
        await s.pressable("+ Add condition").evaluate(e => { const { style } = e as unknown as { style: { setProperty(n: string, v: string, i: string): void } };
          style.setProperty("transition", "none", "important"); style.setProperty("translate", "0 7px", "important"); });
        const red = (await lookAt(s, STATE[place])).find(one => one.kind === "apart" && !old.has(N(one)));
        if (red) noteBreak("Look", `SPLIT RULES ${width} + Add condition on Advanced`, told([red])[0]!); else missed.push("apart");
      }
    }
    // Inter named, its files never coming.
    const s = await shop!; await s.page.route(/\.(woff2?|ttf|otf)(\?|$)/, route => route.abort()); await s.go("SPLIT");
    const red = (await lookAt(s, STATE.SPLIT)).find(one => one.measure === "files"); await s.page.unroute(/\.(woff2?|ttf|otf)(\?|$)/);
    if (red) noteBreak("Look", `SPLIT ${width} Inter's files refused`, told([red])[0]!); else missed.push("Inter's files");
    expect(missed, "planted and not seen: " + missed.join(", ")).toEqual([]);
  }, LONG);
});
