// T342 Design: offers-list, offer-keys, offer-payment and its settings' end at both widths, each rule with a planted fault.
import { expect, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { keepBreaks, toTop } from "./helpers/dyn-t244-offer";
import { all, edge, fold, plantAll, showPayment, title, type Screen } from "./helpers/dyn-t283-payment";
import { openList, trial } from "./helpers/dyn-t233-pick";
import { checkButton, idTable, inOffer, sayer, showKeys, within, type Say } from "./helpers/dyn-t342-b";
import type { Page } from "playwright";

const T = 100_000;
const plants = (root: string): [string, string, string][] => { const add = (html: string) => `document.querySelector(${JSON.stringify(root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`; return [
  ["Words", "a label of six words", add("<div data-t342-fault><label>A label with six words here</label></div>")], ["Controls", "a slider", add("<div data-t342-fault><input type=range></div>")],
  ["Look", "words in another font", add('<div data-t342-fault style="font-family:serif !important">Other font</div>')], ["Phone and computer", "words past the edge", add('<div data-t342-fault style="position:relative;left:300vw">Far away</div>')]]; };
async function ruled(page: Page, screen: string, width: number, region: Region, say: Say) {
  await picture(page, screen).catch(error => say("picture", "taken", String(error).slice(0, 200), false));
  const found = [...await judge(page, region), ...twice(await labels(page, region.root))]; say("the rules of DESIGN.md", "no finding", found.map(f => `${f.rule}: ${f.says}`).slice(0, 12), !found.length);
  for (const [rule, what, put] of plants(region.root)) { const red = await breakIt(page, region, rule, `${screen} ${width}: ${what}`, put, "document.querySelectorAll('[data-t342-fault]').forEach(e => e.remove())"); say(`planted, ${rule}: ${what}`, "red", red, red); }
  const same = twice([...await labels(page, region.root), "Planted name", "Planted name"]); say("planted, One place: a name twice", "red", same.map(f => f.says), same.length > 0); if (same.length) noteBreak("One place", `${screen} ${width}: a name twice`, same.at(-1)!.says);
}
for (const width of [390, 1280] as const) {
  it(`T342 Design offers-list ${width}`, async () => { const bad: string[] = [], say = sayer("offers-list", `Design ${width}`, bad);
    await trial(width, async w => { await openList(w, "products"); await w.p.evaluate("document.querySelector('[data-t233-root]') || (document.querySelector('[data-builder]') || document.querySelector('main')).setAttribute('data-t233-root', '')"); await ruled(w.p, "offers-list", width, { root: "[data-t233-root]", content: "[data-t233-card],[data-t233-own]" }, say); }); expect(bad, bad.join("\n")).toEqual([]); }, T);
  it(`T342 Design offer-keys ${width}`, inOffer("offer-keys", "Design", width, async ({ page }, say) => {
    await showKeys(page); await checkButton(page).click(); await within(async () => (await idTable(page))?.rows.length, 6000); await toTop(page);
    await ruled(page, "offer-keys", width, { root: "[data-builder]", content: "td", tables: true, panelSpacing: true }, say); }), T);
  for (const [name, screen] of [["offer-payment", "offer-payment"], ["offer-payment-settings-end", "offer-payment-settings"]] as [string, Screen][]) it(`T342 Design ${name} ${width}`, inOffer(name, "Design", width, async ({ page }, say) => {
    await showPayment(page); await toTop(page); if (name !== "offer-payment") { await fold(page, "Payment settings"); await edge(title(page, "Static labels"), "end"); }
    await picture(page, name).catch(error => say("picture", "taken", String(error).slice(0, 200), false));
    const found = await all(page, screen); say("the rules of DESIGN.md", "no finding", found.map(f => `${f.rule}: ${f.says}`).slice(0, 12), !found.length);
    await keepBreaks(async () => { const missed = await plantAll(page, screen); say("eight planted faults", "all red", missed, !missed.length); }); }), T);
}
