// T233.2: what the filters of the five lists do. One case per row, list and width; every case has its own stage.
import { expect, it } from "vitest";
import { LONG, type Any } from "./helpers/dyn-t233-page";
import { KEYS, LISTS, brief, broken, choose, menuFaults, openList, openMenu, pickFaults, pointAtOther, read, same, settle, trial, until, url, type Key, type Pick } from "./helpers/dyn-t233-pick";

const WIDTHS = [1280, 390], TIME = 180_000;
const PICKS: Record<Key, Pick[]> = {
  funnels: [{ i: 0, word: LONG, count: 2, names: ["Walk challenge (CMS build)", "Walk-fit style (CMS build)"] }],
  offers: [{ i: 0, word: "Traffic splits", count: 8 }, { i: 0, word: "Archived", count: 2, names: ["car", "Don't use"] }],
  sections: [{ i: 0, word: LONG, count: 66, long: true }, { i: 2, word: "Archived", count: 2, names: ["Car · About you", "Car · Coverage"] }, { i: 3, word: "Not used", count: 5 }],
  auction: [{ i: 0, word: "Static", count: 1, names: ["Walk checkout"] }, { i: 1, word: "Archived", count: 1, names: ["Don't use"] }],
  products: [{ i: 0, word: "PayPro", count: 1, names: ["Walk PayPro"] }, { i: 1, word: "Live", count: 0, names: [] }, { i: 2, word: "Archived", count: 0, names: [] }],
};
const FIRST: Record<Key, Pick> = { ...Object.fromEntries(KEYS.map(k => [k, PICKS[k][0]])) as Record<Key, Pick>, funnels: { i: 1, word: "Active", count: 6 } };
const done = (pick: Pick) => (s: Any) => s.count && new RegExp(`^${pick.count} results?$`).test(s.count.text) && s.filters[pick.i].picked[0] === pick.word && s.names.length === Math.min(25, pick.count);
const asOpened = (s: Any) => [s.count?.text, s.names, s.filters.map((f: Any) => f.picked), s.search?.value];
const COUNT = `{ const e = [...document.querySelectorAll("main *")].find(x => /^\\d+ results?$/.test([...x.childNodes].filter(q => q.nodeType === 3).map(q => q.data).join(" ").replace(/\\s+/g, " ").trim()) && x.checkVisibility()); if (e) e.textContent = "999 results"; }`;
const inMenu = (chosen: string, css: string) => `{ const rows = [...document.querySelectorAll("main a, main button, main label, main [role^=menuitem], main [role=option]")].filter(e => e.checkVisibility() && !e.matches("[aria-haspopup], [aria-expanded]") && e.innerText.trim() === ${JSON.stringify(chosen)}); for (const e of rows) e.style.cssText += ";${css}"; }`;

for (const k of KEYS) for (const width of WIDTHS) {
  const L = LISTS[k], check = async (body: Parameters<typeof trial>[1]) => { const bad = await trial(width, body); expect(bad, bad.join("\n")).toEqual([]); };

  it(`T233.2 row 1 ${L.name} ${width}: the menus`, () => check(async (w, bad) => {
    const start = await openList(w, k);
    // At 390 every filter is a list; at 1280 only those that never are a bar.
    L.filters.forEach((f, i) => { const bar = width === 1280 && f.bar; if (!!start.filters[i].bar.length !== bar) bad.push(`${f.words[0]} is ${bar ? "a list, not a bar" : "a bar, not a list"}`); });
    for (const [i, f] of L.filters.entries()) {
      if (start.filters[i].bar.length) continue;
      let s: Any;
      try { s = await openMenu(w, k, i); } catch (error) { bad.push((error as Error).message); await w.p.keyboard.press("Escape"); continue; }
      bad.push(...menuFaults(k, i, s, f.words[0]!, ""));
      const other = await pointAtOther(w, k, i);
      if (!other) bad.push(`${f.words[0]}: no second row to point at`); else bad.push(...menuFaults(k, i, await read(w, k), f.words[0]!, other));
      await broken(w, bad, "T233.2 row 1", `${L.name} ${width}, ${f.words[0]}: the chosen row light grey`, inMenu(f.words[0]!, "background:#eeeeee !important"), async () => menuFaults(k, i, await read(w, k), f.words[0]!, other));
      await w.p.keyboard.press("Escape"); await w.p.mouse.move(1, 1);
      s = await settle(w, k, q => !q.filters[i].menu, 3000);
      if (s.filters[i].menu) bad.push(`${f.words[0]}: Escape doesn't close the menu`);
      if (!same(asOpened(s), asOpened(start))) bad.push(`${f.words[0]}: after Escape the list isn't as it opened: ${brief(s)}`);
      if (s.filters[i].menu) await openList(w, k);
    }
  }), TIME);

  it(`T233.2 row 2 ${L.name} ${width}: the picks`, () => check(async (w, bad) => {
    for (const [at, pick] of PICKS[k].entries()) {
      const start = await openList(w, k);
      try { await choose(w, k, pick.i, pick.word); } catch (error) { bad.push((error as Error).message); continue; }
      const s = await settle(w, k, done(pick)); bad.push(...pickFaults(w, k, s, pick, start));
      if (!at) await broken(w, bad, "T233.2 row 2", `${L.name} ${width}, ${pick.word}: another count beside the title`, COUNT, async () => pickFaults(w, k, await read(w, k), pick, start));
      await w.p.reload(); const again = await settle(w, k, done(pick)); bad.push(...pickFaults(w, k, again, pick, start).map(f => "reloaded, " + f));
      if (!same(asOpened(again), asOpened(s)) && same(pickFaults(w, k, s, pick, start), [])) bad.push(`${pick.word}: reloaded not the same: ${brief(again)}`);
      await w.p.goBack(); const back = await settle(w, k, q => same(asOpened(q), asOpened(start)));
      if (!same(asOpened(back), asOpened(start))) bad.push(`${pick.word}, Back: not as it opened: ${brief(back)}; it opened as ${brief(start)}`);
    }
    if (k !== "offers") return;
    const pick = PICKS.offers[1]!; await w.p.goto(url(k) + "/new"); await w.p.mouse.move(1, 1);
    const open = await settle(w, k, s => s.windows.length); if (!open.windows.length) { bad.push(`/offers/new: no window stands there: ${brief(open)}`); return; }
    await w.p.keyboard.press("Escape"); const start = await settle(w, k, s => !s.windows.length && s.names.length);
    if (start.windows.length) { bad.push(`/offers/new: Escape doesn't close the window ${JSON.stringify(start.windows)}`); return; }
    try { await choose(w, k, pick.i, pick.word); } catch (error) { bad.push("from /offers/new, " + (error as Error).message); return; }
    const s = await settle(w, k, done(pick)); bad.push(...pickFaults(w, k, s, pick, start).map(f => "from /offers/new, " + f));
    await w.p.waitForTimeout(700); const later = await read(w, k); if (s.windows.length || later.windows.length) bad.push(`from /offers/new, Archived: a window stands over the list ${JSON.stringify([...s.windows, ...later.windows])}`);
  }), TIME);

  it(`T233.2 row 3 ${L.name} ${width}: the x of the search`, () => check(async (w, bad) => {
    const pick = FIRST[k], start = await openList(w, k); await choose(w, k, pick.i, pick.word);
    const before = await settle(w, k, done(pick)); bad.push(...pickFaults(w, k, before, pick, start)); if (!done(pick)(before)) return;
    const b = before.search; await w.p.mouse.click(b.l + b.w / 2, (b.t + b.b) / 2); await w.p.keyboard.type("Zebra"); await w.p.keyboard.press("Enter");
    const none = await until(w, k, "0 results for Zebra", s => s.count?.text === "0 results" && !s.names.length && s.search?.value === "Zebra");
    if (!same(none.filters.map((f: Any) => f.picked), before.filters.map((f: Any) => f.picked))) bad.push(`with Zebra the pick is gone: ${brief(none)}`);
    const x = none.search.r - 16, y = (none.search.t + none.search.b) / 2; await w.p.mouse.move(x, y); await w.p.mouse.click(x, y);
    const faults = (s: Any) => [...pickFaults(w, k, s, pick, start), ...(same(s.names, before.names) ? [] : [`after the x other entries: ${brief(s)}`]), ...(s.search?.value === "" ? [] : [`after the x the box holds ${JSON.stringify(s.search?.value)}`])].map(f => "after the x, " + f);
    const s = await settle(w, k, q => done(pick)(q) && q.search?.value === "", 4000); bad.push(...faults(s));
    await broken(w, bad, "T233.2 row 3", `${L.name} ${width}: Zebra still in the box`, `document.querySelector("main input[type=search], main input[placeholder*=earch]").value = "Zebra"`, async () => faults(await read(w, k)));
  }), TIME);
}
