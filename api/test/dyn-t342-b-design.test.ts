// T342 Design: offers-list, offer-keys, offer-payment and its settings' end at both widths, each rule with a planted fault.
import { expect, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { keepBreaks, toTop } from "./helpers/dyn-t244-offer";
import { all, edge, fold, plantAll, showPayment, title, type Screen } from "./helpers/dyn-t283-payment";
import { openList, read, rowBoxes, trial, until } from "./helpers/dyn-t233-pick";
import { N, NAMES, old, type Any, checkButton, idTable, tableEdges, inOffer, sayer, showKeys, within, type Say } from "./helpers/dyn-t342-b";
import type { Page } from "playwright";

const T = 100_000;
const plants = (root: string): [string, string, string][] => { const add = (html: string) => `document.querySelector(${JSON.stringify(root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`; return [
  ["Words", "a label of six words", add("<div data-t342-fault><label>A label with six words here</label></div>")], ["Controls", "a slider", add("<div data-t342-fault><input type=range></div>")],
  ["Look", "words in another font", add('<div data-t342-fault style="font-family:serif !important">Other font</div>')], ["Phone and computer", "words past the edge", add('<div data-t342-fault style="position:relative;left:300vw">Far away</div>')]]; };
/** Stood on Keys and test before the batch and is not named under 'Wrong now'; 'Shared key · ends in …' is the order's own wording. */
const OLD_KEYS = [/words: Shows and saves this set of keys\./, /words: Ready to go live\?/, /words: (Live keys|Stripe price and coupon IDs found in Stripe|PayPro products found in PayPro|App plan IDs known to the app|Visitor's email asked before the checkout|Price lists match the other offers in the split) ·/, /lines: Every saved ID was found\./, /words: Shared key · ends in \w{4}$/, /^shared key\s+ends in \w{4} stands there 2 times/];
type Extra = [string, () => Promise<string | null>, string, string]; // rule, its finder, what is planted, the fault
const DROPS = "document.querySelectorAll('[data-t342-fault]').forEach(e => e.remove());document.querySelectorAll('[data-t342-style]').forEach(e => { e.setAttribute('style', e.getAttribute('data-t342-style')); e.removeAttribute('data-t342-style'); })";
const hard = (find: string, css: string) => `{ const e = ${find}; e.setAttribute('data-t342-style', e.getAttribute('style') || ''); e.style.cssText += ${JSON.stringify(";" + css)}; }`;
/** Layout, Minimal, Clear: judge() has no finder for them on these two screens. */
async function extras(page: Page, screen: string, width: number, all: Extra[], say: Say) {
  for (const [rule, look, what, put] of all) { const now = await look(); say(rule, "no finding", now ?? "none", !now); await page.evaluate(put); const red = await look(); await page.evaluate(DROPS);
    say(`planted, ${rule}: ${what}`, "red", red ?? "nothing", !!red && red !== now); if (red && red !== now) noteBreak(rule, `${screen} ${width}: ${what}`, red); }
  for (const rule of ["Funnel editor", "Side panel", "Canvas"]) process.stdout.write(`T342 | ${screen} | Design ${width} | ${rule} | not here: the screen has no ${rule === "Funnel editor" ? "five tabs of a funnel" : rule === "Side panel" ? "panel of a part" : "phone"}\n`);
}
const KEY = "[...document.querySelectorAll('[data-l8-key]')].filter(e => e.getBoundingClientRect().height)";
const keyExtras = (page: Page): Extra[] => { const see = (js: string) => () => page.evaluate(`(() => { const keys = ${KEY}, r = e => e.getBoundingClientRect(), check = [...document.querySelectorAll('button')].find(e => /^Check (every ID\\b|IDs$)/.test(e.innerText.trim()) && r(e).height); ${js} })()`) as Promise<string | null>; const far = `document.querySelector('[data-builder]').insertAdjacentHTML('afterbegin', '<div data-t342-fault style="height:2000px !important;flex:none"></div>')`; return [
  ["Layout", see("const at = keys.map(e => Math.round(r(e).top)); if (keys.length !== 3 || at.some((y, i) => i && y < r(keys[i - 1]).bottom - 1)) return 'the three keys do not stand one under the other: ' + at; const side = keys.map(e => Math.round(r(e).left)); return new Set(side).size > 1 ? 'the keys start at ' + side : null;"), "the first key below the others", hard(KEY + "[0]", "position:relative !important;top:900px !important")],
  ["Minimal", see("const y = Math.round(r(keys[0]).top); return y > innerHeight ? 'the first key starts at ' + y + ' px, below the window' : null;"), "2000 px above the keys", far],
  ["Clear", see(`const said = ${N(NAMES)}, bare = said.filter((n, i) => ![...keys[i].querySelectorAll('*')].some(e => e.innerText && e.innerText.trim().replace(/ \\((test|live)\\)$/, '') === n && getComputedStyle(e).visibility === 'visible' && r(e).height)); return bare.length ? 'no name is drawn: ' + bare.join(', ') : check ? null : 'no button for the check';`), "the names of a key taken away", hard(KEY + "[0]", "visibility:hidden !important")]]; };
const listExtras = (w: Any): Extra[] => { const see = (look: (s: Any) => string | null) => async () => look(await read(w, "products", true)); return [
  ["Layout", see(s => { const top = Math.max(...rowBoxes("products", s).map(r => r[1]?.b ?? 1e6)); return s.title && s.search && s.search.t < s.title.b - 1 ? "the search does not stand below the name" : s.cards[0] && s.cards[0].t < top - 1 ? "the first card does not stand below the filters" : null; }), "the name below the search", `{ const h = [...document.querySelectorAll('h1,h2')].find(e => e.innerText.trim() === 'Product offers' && e.getBoundingClientRect().height); h.setAttribute('data-t342-style', h.getAttribute('style') || ''); h.style.cssText += ';position:relative !important;top:400px !important'; }`],
  ["Minimal", see(s => { const out = rowBoxes("products", s).filter(r => !r[1] || r[1].b > s.height).map(r => r[0]); return out.length ? "not in the window without scrolling: " + out.join(", ") : null; }), "2000 px above the tabs", `document.querySelector('[data-t233-root]').insertAdjacentHTML('afterbegin', '<div data-t342-fault style="height:2000px !important;flex:none"></div>')`],
  ["Clear", see(s => s.count && s.count.text ? null : "no number of results"), "no number of results", hard("document.querySelector('[data-t233-count]')", "visibility:hidden !important")]]; };
async function ruled(page: Page, screen: string, width: number, region: Region, say: Say, known: (f: string) => boolean = () => false) {
  await picture(page, screen).catch(error => say("picture", "taken", String(error).slice(0, 200), false));
  const every = [...await judge(page, region), ...twice(await labels(page, region.root))], found = every.filter(f => !known(f.says)); for (const f of every) if (known(f.says)) old(screen, `Design ${width}`, f.rule, f.says, "stood there before, or the same in the list of offers"); say("the rules of DESIGN.md", "no finding", found.map(f => `${f.rule}: ${f.says}`).slice(0, 12), !found.length);
  for (const [rule, what, put] of plants(region.root)) { const red = await breakIt(page, region, rule, `${screen} ${width}: ${what}`, put, "document.querySelectorAll('[data-t342-fault]').forEach(e => e.remove())"); say(`planted, ${rule}: ${what}`, "red", red, red); }
  const same = twice([...await labels(page, region.root), "Planted name", "Planted name"]); say("planted, One place: a name twice", "red", same.map(f => f.says), same.length > 0); if (same.length) noteBreak("One place", `${screen} ${width}: a name twice`, same.at(-1)!.says);
}
for (const width of [390, 1280] as const) {
  it(`T342 Design offers-list ${width}`, async () => { const bad: string[] = [], say = sayer("offers-list", `Design ${width}`, bad);
    await trial(width, async w => { const region = { root: "[data-t233-root]", content: "[data-t233-card],[data-t233-card] *,[data-t233-own]" }, kind = (t: string) => t.split(": ")[0]!; await openList(w, "offers"); await read(w, "offers", true); const finished = new Set((await judge(w.p, region)).filter(f => f.rule === "Look").map(f => kind(f.says)));
      await w.p.locator("main").locator("a, button, [role=tab]").filter({ visible: true, hasText: /^\s*Product offers\s*$/ }).first().click(); await w.p.waitForURL(u => u.pathname.endsWith("/dyn/l8/offers")); await until(w, "products", "the list after a click on its tab", s => s.title?.text?.includes("Product offers") && s.names.length && s.filters.every((f: Any) => f.box)); await w.p.mouse.move(1, 1); await read(w, "products", true);
      await ruled(w.p, "offers-list", width, region, say, t => finished.has(kind(t))); await extras(w.p, "offers-list", width, listExtras(w), say); }); expect(bad, bad.join("\n")).toEqual([]); }, T);
  it(`T342 Design offer-keys ${width}`, inOffer("offer-keys", "Design", width, async ({ page }, say) => {
    await showKeys(page); await checkButton(page).click(); await within(async () => (await idTable(page))?.rows.length, 6000); await toTop(page);
    const edges = await tableEdges(page); say("the ID table measured from the arrow, cut words to their cell's end (decision 28)", "every line under its head, 3 px or more between", edges, !edges.length); // judge() measures the words without the arrow and past the cut: its two sentences about FOUND AS give way to this measure
    await ruled(page, "offer-keys", width, { root: "[data-builder]", content: "td", tables: true, panelSpacing: true }, say, t => OLD_KEYS.some(o => o.test(t)) || !edges.length && /^(head FOUND AS at [\d.]+, column at|gap before FOUND AS is) /.test(t)); await extras(page, "offer-keys", width, keyExtras(page), say); }), T);
  it(`T342 Design offer-keys-first ${width}`, inOffer("offer-keys", "Design first", width, async ({ page }, say) => {
    await showKeys(page); await toTop(page); await ruled(page, "offer-keys-first", width, { root: "[data-builder]", tables: true, panelSpacing: true }, say, t => OLD_KEYS.some(o => o.test(t))); }), T);
  for (const [name, screen] of [["offer-payment", "offer-payment"], ["offer-payment-settings-end", "offer-payment-settings"]] as [string, Screen][]) it(`T342 Design ${name} ${width}`, inOffer(name, "Design", width, async ({ page }, say) => {
    await showPayment(page); await toTop(page); if (name !== "offer-payment") { await fold(page, "Payment settings"); await edge(title(page, "Static labels"), "end"); }
    await picture(page, name).catch(error => say("picture", "taken", String(error).slice(0, 200), false));
    const found = await all(page, screen); say("the rules of DESIGN.md", "no finding", found.map(f => `${f.rule}: ${f.says}`).slice(0, 12), !found.length);
    await keepBreaks(async () => { const missed = await plantAll(page, screen); say("eight planted faults", "all red", missed, !missed.length); }); }), T);
}
