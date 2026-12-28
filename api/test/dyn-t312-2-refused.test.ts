// T312.2: a refusal stands at the box it is about, once there and once at Save. Written blind, from the order.
import { afterEach, describe, it, vi } from "vitest";
import { run, type Case } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import type { Obj } from "./helpers/t02-nothing-lost";
import { atDesk, box, boxed, calm, fill, first, hear, N, nap, offer, on, plant, press, refusedAt, rest, said, shut, stage, T, tab, whole, WIDTHS, type Desk } from "./helpers/dyn-t312";

const BASE = { calls_provider_api: 0, bid_source: "static", static_bid_value: 12.5, static_bid_currency: "USD", static_order: 1, status: "active", static_logo_url: null, clickout_meta_conversion: 1, clickout_meta_dataset_id: "1234567890",
  clickout_meta_event_name: "Lead", clickout_meta_value: 7.5, banner_url_template: "https://partner.example/c?cid={click_id}", static_fallback_banner_url: "https://partner.example/backup" };
const BOUGHT = { ...BASE, offer_type: "cpl", clickout_meta_event_name: "Purchase" };
interface Refused { name: string; bad: string; says: string; good: string; column: string; stored: unknown }
const LOGO: Refused = { name: "Logo", bad: "abc", says: "Logo: pick a picture or paste an https:// link.", good: "https://img.example.com/logo.png", column: "static_logo_url", stored: "https://img.example.com/logo.png" };
const PRICE: Refused = { name: "Fixed price (bid)", bad: "", says: "Fixed price (bid): enter a price like 1299.00.", good: "19.99", column: "static_bid_value", stored: 19.99 };
const VALUE: Refused = { name: "Fixed value", bad: "", says: "Fixed value: enter a price, or pick Lead.", good: "9.5", column: "clickout_meta_value", stored: 9.5 };
const HINT = "Pick a picture or paste a link";

/** One refused press: nothing stored, and what stands at each box. `says[0]` is the first of the page: at Save and in focus. */
async function refused(c: Case, d: Desk, what: string, all: Refused[], edges: string[], before: string[], store: string) {
  const sent = await press(d, "Save"); await nap(300);
  c.note(`${what}: ${sent.join(" > ") || "nothing sent"}; said ${N((await said(d)).filter(s => !before.includes(s)))}`);
  c.is(`${what}: answered as stored`, sent.filter(s => / 2\d\d$/.test(s)), []); c.is(`${what}: the database`, whole(d.w) === store ? "unchanged" : whole(d.w).slice(0, 300), "unchanged");
  for (const [i, r] of all.entries()) {
    c.is(`${what}, ${r.name}`, await refusedAt(d, r.name, { words: r.says, atSave: all[0]!.says, alsoRed: all.filter(o => o !== r).map(o => o.says), focus: i === 0, before, edge: edges[i] }), []);
    c.is(`${what}, ${r.name}: the typed text`, (await boxed(d, r.name))?.value ?? "not in sight", r.bad);
  }
}
/** Put right, saved, loaded anew: the lines are gone and everything typed is stored. */
async function right(c: Case, d: Desk, what: string, all: Refused[], before: string[], more: Obj) {
  for (const r of all) { const b = await fill(d, r.name, r.good); await b.blur(); await nap(300); const at = (await boxed(d, r.name))!, low = (await hear(d, r.says, "Save")).hits.filter(h => h.y >= at.at.b - 2 && h.y - at.at.b <= 40 && h.x < at.at.r && h.r > at.at.x);
    c.is(`${what}, ${r.name} put right: lines under it`, low.length, 0); c.ok(`${what}, ${r.name} put right: still marked`, at.invalid !== "true"); }
  const sent = await press(d, "Save"); c.note(`${what}, put right: ${sent.join(" > ") || "nothing sent"}`); c.is(`${what}, put right: red words`, calm(await hear(d, "", "Save"), before), []);
  await d.go(); const row = offer(d.w), want: Obj = { ...more, ...Object.fromEntries(all.map(r => [r.column, r.stored])) };
  c.is(`${what}, reloaded: stored`, Object.fromEntries(Object.keys(want).map(k => [k, row[k]])), want);
  for (const r of all) { const b = await box(d, r.name), v = await b.inputValue(), h = await hear(d, r.says, "Save");
    c.ok(`${what}, reloaded: ${r.name} shows the store`, typeof r.stored === "number" ? Number(v) === r.stored : v === r.stored, v); c.is(`${what}, reloaded: lines of ${r.name}`, h.hits.length, 0); c.is(`${what}, reloaded: aria-invalid of ${r.name}`, (await boxed(d, r.name))!.invalid === "true", false); }
}
/** The whole way for one box, a new offer name in the same Save. */
const way = (c: Case, width: 390 | 1280, what: string, r: Refused, row: Obj, more?: (d: Desk) => Promise<Obj>, mend?: (d: Desk) => Promise<void>) => atDesk(width, row, async d => {
  await fill(d, "Offer name", "Autumn"); const extra = await more?.(d) ?? {}, edge = await rest(d, r.name), before = await said(d), store = whole(d.w);
  await fill(d, r.name, r.bad); await refused(c, d, what, [r], [edge], before, store); await mend?.(d); await right(c, d, what, [r], before, { offer_name: "Autumn", ...extra });
});

describe.skipIf(!hasSqlite)("T312.2 a refusal stands at its box", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  for (const width of WIDTHS) describe(`${width}px`, () => {
    it(`After 1 Logo abc at ${width}px`, () => run(`T312.2 After 1 ${width}`, async c => {
      await atDesk(width, BASE, async d => { await box(d, "Logo"); const b = (await boxed(d, "Logo"))!; c.note(`hint '${b.hint}' needs ${b.needs}, has ${b.has}`); c.is("the hint of Logo", b.hint, HINT); c.ok("the hint of Logo is whole", b.needs <= b.has, [b.needs, b.has]); });
      await way(c, width, "Logo", LOGO, BASE);
    }), T);
    it(`After 2 Fixed price (bid) emptied, without and with another currency at ${width}px`, () => run(`T312.2 After 2 ${width}`, async c => {
      await way(c, width, "price", PRICE, BASE);
      await way(c, width, "price and currency", PRICE, BASE, async d => { const s = await box(d, "Price currency"); await s.selectOption("EUR"); await nap(200); return { static_bid_currency: "EUR" }; },
        // The rate comes in only now: without it the server has a second refusal, which must not be said beside the price's.
        async d => { d.w.kit.database.prepare("INSERT OR REPLACE INTO leadgen_fx_rates (date, currency, usd_rate) VALUES (?, 'EUR', 1.1)").run(new Date().toISOString().slice(0, 10)); });
    }), T);
    it(`After 3 Fixed value emptied with Purchase at ${width}px`, () => run(`T312.2 After 3 ${width}`, async c => {
      await way(c, width, "Purchase", VALUE, BOUGHT);
      await atDesk(width, BASE, async d => { const before = await said(d); await fill(d, "Fixed value", ""); const sent = await press(d, "Save"); c.note(`Lead, emptied: ${sent.join(" > ")}`);
        c.is("Lead, emptied: stored", offer(d.w).clickout_meta_value, null); c.is("Lead, emptied: red words", calm(await hear(d, "", "Save"), before), []); });
    }), T);
    it(`After 4 pressed from another tab, and two boxes at once at ${width}px`, () => run(`T312.2 After 4 ${width}`, async c => {
      await atDesk(width, BASE, async d => {
        const edge = await rest(d, "Logo"), before = await said(d), store = whole(d.w); await fill(d, "Logo", LOGO.bad); c.note(`fold shut: ${await shut(d, "Logo")}`); await tab(d.p, "Partner"); await d.p.evaluate("scrollTo(0, document.body.scrollHeight)"); await nap(200);
        await refused(c, d, "Logo from Partner", [LOGO], [edge], before, store); await right(c, d, "Logo from Partner", [LOGO], before, {});
      });
      await atDesk(width, BASE, async d => {
        const top = await first(d, "Logo", PRICE.name), all = top === "Logo" ? [LOGO, PRICE] : [PRICE, LOGO], edges = [await rest(d, all[0]!.name), await rest(d, all[1]!.name)], before = await said(d), store = whole(d.w); c.note(`first in the page: ${top}`);
        for (const r of [...all].reverse()) await fill(d, r.name, r.bad);
        await refused(c, d, "two boxes", all, edges, before, store); await right(c, d, "two boxes", all, before, {});
      });
    }), T);

    it(`planted faults at ${width}px`, () => run(`T312.2 planted ${width}`, async c => {
      for (const [after, r, row, what, put, undo, own] of [
        ["T312.2 After 1", LOGO, BASE, "'Could not save: ' before it at Save", `line.textContent = "Could not save: " + ${N(LOGO.says)}`, `line.textContent = ${N(LOGO.says)}`, /0 times at Save/],
        ["T312.2 After 2", PRICE, BASE, "the exchange rate said beside it", 'const e = low.cloneNode(true); e.id = "rate"; e.textContent = "There is no exchange rate for EUR yet."; e.style.top = "120px"; document.body.append(e)', 'document.getElementById("rate").remove()', /also red/],
        ["T312.2 After 3", VALUE, BOUGHT, "no line under the box", "low.hidden = true", "low.hidden = false", /0 times under/],
        ["T312.2 After 4", LOGO, BASE, "the box isn't marked", 'box.setAttribute("aria-invalid", "false")', 'document.querySelector(\'[data-t312="logo"]\').setAttribute("aria-invalid", "true")', /aria-invalid/],
        ["T312.2 After 4", LOGO, BASE, "the focus elsewhere", "box.blur()", "box.focus()", /the focus isn't/],
        ["T312.2 After 4", LOGO, BASE, "a bar over the box", 'const e = document.createElement("div"), r = box.getBoundingClientRect(); e.id = "bar"; e.style.cssText = "position:fixed;left:0;right:0;z-index:99999;background:#fff;height:" + r.height + "px;top:" + r.top + "px"; document.body.append(e)', 'document.getElementById("bar").remove()', /covered by/],
      ] as const) await atDesk(width, row, async d => {
        const edge = await rest(d, r.name), before = await said(d); await stage(d, r.says, "Save", r.name); await nap(200);
        await plant(c, d, after, what, () => refusedAt(d, r.name, { words: r.says, before, edge }), () => on(d, put), () => on(d, undo), own);
      });
      await atDesk(width, BASE, async d => { const store = whole(d.w), read = async () => whole(d.w) === store ? [] : ["the database changed"], name = offer(d.w).offer_name;
        const put = (words: unknown) => d.w.kit.database.prepare("UPDATE leadgen_offers SET offer_name = ? WHERE public_id = ?").run(words, d.w.id);
        await plant(c, d, "T312.2 After 4", "half of the Save stored", read, () => put("Half"), () => put(name), /database changed/); });
    }), T);
  });
});
