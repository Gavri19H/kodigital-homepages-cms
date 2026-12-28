// T312.1: an answer counts only for the Save it belongs to. Lost, late, or another window's. Written blind, from the order.
import { afterEach, describe, it, vi } from "vitest";
import { run, type Case } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { atButton, atDesk, BUTTONS, box, boxed, calm, fill, fits, focusOn, HALF, hear, kept, LINE, N, nap, NOT, offer, on, own, placement, plant, press, refusedAt, said, set, stage, T, type, unconfirmed, WIDTHS, type Button, type Desk } from "./helpers/dyn-t312";

const MINE: Record<Button, string> = { "Save": "Here", "Save a new version": "Here", "Save the reading": "result.here" }, EMPTY: Record<Button, string> = { "Save": "", "Save a new version": "", "Save the reading": "result.a" };
const PRICED = { bid_source: "static", static_bid_value: 12.5, static_bid_currency: "USD", static_order: 1, status: "active", banner_url_template: "https://partner.example/c?cid={click_id}", static_fallback_banner_url: "https://partner.example/backup" };
const PRICE = "Fixed price (bid)";
const mine = (d: Desk, b: Button) => b === "Save the reading" ? kept(d.w).reading : kept(d.w).zip;
/** Another window saves its own version, without ours. */
const other = async (d: Desk) => { await d.w.there(); d.w.swapNewest({ city: "There" }); };

/** Types, presses with this fate, and hands over what stood there before. */
async function lose(c: Case, d: Desk, b: Button, what: string) {
  await type(d, b, MINE[b]); const before = await said(d), was = d.loads(), sent = await press(d, b);
  if (b === "Save" && d.loads() === was) c.is(`${what}: the focus stays on Save`, await focusOn(d, b), "");
  c.note(`${what}: ${sent.join(" > ")}; checks lost ${N(d.fate.lostChecks)}; ${N(kept(d.w))}`);
  c.ok(`${what}: set-up, the version's answer is lost`, sent.some(s => s === "version lost"), sent);
  return before;
}
async function stillHere(c: Case, d: Desk, b: Button, what: string, words: string, before: string[]) {
  const t = await hear(d, words, b); c.note(`${what}: said ${N([...t.hits.map(h => h.text), ...t.said.filter(s => !before.includes(s))])}`);
  c.is(`${what}: said`, atButton(t, words, b, before), []);
  c.is(`${what}: the change in its box`, await (await own(d, b)).inputValue(), MINE[b]);
}
/** The other window's version is the newest: LINE, also at the next press, nothing of There's touched, leaving asks. */
async function theirs(c: Case, d: Desk, b: Button, what: string, before: string[], first = true) {
  const store = N(kept(d.w));
  if (first) await stillHere(c, d, b, what, LINE, before);
  const sent = await press(d, b); c.ok(`${what}: ${sent[0]}`, !/can't be pressed/.test(sent[0] ?? "")); c.note(`${what}, pressed again: ${sent.join(" > ") || "nothing sent"}; ${N(kept(d.w))}`);
  if (b === "Save") c.is(`${what}, pressed again: the focus stays on Save`, await focusOn(d, b), "");
  await stillHere(c, d, b, `${what}, pressed again`, LINE, before);
  c.is(`${what}, pressed again: the store`, N(kept(d.w)), store);
  c.is(`${what}: leaving asks`, await d.asks(), true);
  await d.go(); c.is(`${what}, reloaded: the box shows the store`, await (await own(d, b)).inputValue(), mine(d, b));
}
/** An ordinary press of the two buttons in the tab leaves the page asking, today; the order leaves that alone. So there it is noted, and only Save has to end without a question. */
async function saved(c: Case, d: Desk, b: Button, what: string, before: string[], count: number) {
  c.is(`${what}: stored once, in use`, [kept(d.w).count, mine(d, b), kept(d.w).used], [count, MINE[b], true]);
  c.is(`${what}: red words`, calm(await hear(d, "", b), before), []);
  const asks = await d.asks(); if (b === "Save") c.is(`${what}: leaving asks`, asks, false); else c.note(`${what}: leaving asks ${asks}`);
  await d.go(); c.is(`${what}, reloaded: the box`, await (await own(d, b)).inputValue(), MINE[b]);
}

describe.skipIf(!hasSqlite)("T312.1 an answer counts only for its own Save", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  for (const width of WIDTHS) describe(`${width}px`, () => {
    for (const b of BUTTONS) {
      it(`After 1 ${b}: stored, only the answer lost; another window newest at ${width}px`, () => run(`T312.1 After 1 ${b} ${width}`, async c => {
        await atDesk(width, null, async d => { const n = kept(d.w).count; d.fate.version = "stored"; const before = await lose(c, d, b, "answer lost"); await saved(c, d, b, "answer lost", before, n + 1); });
        await atDesk(width, null, async d => { await own(d, b); await other(d); const store = N(kept(d.w)); d.fate.version = "not"; const before = await lose(c, d, b, "another newest"); c.is("another newest: the store", N(kept(d.w)), store); await theirs(c, d, b, "another newest", before); });
        await atDesk(width, null, async d => { const n = kept(d.w).count; d.fate.version = "stored"; d.fate.after = () => other(d); const before = await lose(c, d, b, "ours, another on top"); c.is("ours, another on top: versions", kept(d.w).count, n + 2); await theirs(c, d, b, "ours, another on top", before); });
      }), T);
      it(`After 1 ${b}: the check itself is lost, no connection and then it is back at ${width}px`, () => run(`T312.1 After 1 check lost ${b} ${width}`, async c => {
        await atDesk(width, null, async d => { const n = kept(d.w).count; d.fate.version = "not"; d.fate.check = true; const before = await lose(c, d, b, "nothing stored, check lost"); d.fate.check = false;
          await stillHere(c, d, b, "nothing stored, check lost", unconfirmed(b), before); c.is("nothing stored, check lost: versions", kept(d.w).count, n); c.is("nothing stored, check lost: leaving asks", await d.asks(), true);
          c.note(`next press: ${(await press(d, b)).join(" > ")}`); await saved(c, d, b, "nothing stored, check lost, pressed again", before, n + 1); });
        await atDesk(width, null, async d => { d.fate.version = "stored"; d.fate.check = true; const before = await lose(c, d, b, "stored, check lost"); d.fate.check = false;
          await stillHere(c, d, b, "stored, check lost", unconfirmed(b), before); await other(d); await theirs(c, d, b, "stored, check lost, then another on top", before, false); });
        await atDesk(width, null, async d => { d.fate.version = "stored"; d.fate.check = true; await lose(c, d, b, "stored, check lost, alone"); d.fate.check = false;
          c.note(`alone, next press: ${(await press(d, b)).join(" > ")}; ${N(kept(d.w))}`); c.is("stored, check lost, alone, pressed again: the store", [mine(d, b), kept(d.w).used], [MINE[b], true]); });
      }), T);
      it(`After 2 ${b}: lost before it is stored at ${width}px`, () => run(`T312.1 After 2 ${b} ${width}`, async c => {
        await atDesk(width, null, async d => {
          const n = kept(d.w).count; if (b === "Save") await fill(d, "Offer name", "Autumn"); d.fate.version = "not"; const before = await lose(c, d, b, "lost before"), what = "lost before it is stored";
          await stillHere(c, d, b, what, unconfirmed(b), before); c.is(`${what}: versions`, kept(d.w).count, n); if (b === "Save") c.is(`${what}: the name is stored`, offer(d.w).offer_name, "Autumn");
          c.is(`${what}: leaving asks`, await d.asks(), true); await (await own(d, b)).isVisible();
          c.note(`next press: ${(await press(d, b)).join(" > ")}`); await saved(c, d, b, "pressed again", before, n + 1);
          if (b === "Save") { c.is("reloaded: the name", [offer(d.w).offer_name, await (await box(d, "Offer name")).inputValue()], ["Autumn", "Autumn"]); }
        });
      }), T);
    }
    for (const kind of ["Offer name", "Placement label", "What it sends"] as const) it(`After 3 while ${kind} is saved, 1,299 is refused at ${width}px`, () => run(`T312.1 After 3 ${kind} ${width}`, async c => {
      await atDesk(width, { ...PRICED, calls_provider_api: kind === "What it sends" ? 1 : 0 }, async d => {
        if (kind === "What it sends") await type(d, "Save", "Here"); else await fill(d, kind, "Race");
        await box(d, PRICE); const before = await said(d), from = d.log.length, was = d.loads(); d.fate.hold = 3500;
        const save = d.p.locator("[data-insp-host-save]").filter({ visible: true }).first(); await save.click({ timeout: 4000 }); await nap(200);
        await fill(d, PRICE, "1,299"); await save.click({ timeout: 2500 }).catch(() => c.ok("Save can't be pressed while a Save runs", false)); await nap(400);
        const early = d.log.slice(from).every(e => e.done), mid = await said(d), words = mid.find(s => /^Fixed price \(bid\): /.test(s)) ?? "Fixed price (bid): enter a price like 1299.00.";
        c.ok("set-up: the first Save has its answer before the refusal", !early, d.log.slice(from)); c.note(`before the answer ${N(mid.filter(s => !before.includes(s)))}`);
        c.is("before the answer", await refusedAt(d, PRICE, { words, before }), []);
        for (let quiet = Date.now(), end = quiet + 15_000; Date.now() < end && Date.now() - quiet < 2000; await nap(50)) if (d.log.slice(from).some(e => !e.done)) quiet = Date.now();
        c.note(`after the answer ${N((await said(d)).filter(s => !before.includes(s)))}; ${d.log.slice(from).map(e => `${e.method} ${e.path.split("/").pop()} ${e.status}`).join(" > ")}`);
        c.is("after the answer: page loads", d.loads() - was, 0); c.is("after the answer", await refusedAt(d, PRICE, { words, before }), []);
        c.is("after the answer: the price box", (await boxed(d, PRICE))?.value ?? "not in sight", "1,299"); c.is("the price in the database", offer(d.w).static_bid_value, 12.5);
        c.is("what the first Save stored", kind === "Offer name" ? offer(d.w).offer_name : kind === "Placement label" ? placement(d.w) : kept(d.w).zip, kind === "What it sends" ? "Here" : "Race");
      });
    }), T);

    if (width === 1280) it("After 1 and 2, both long lines at 641, 768, 900 and 1024 wide (part 1280px)", () => run("T312.1 After 1 and 2, widths between", async c => {
      await atDesk(width, null, async d => {
        const at = async (words: string) => { for (const wide of [641, 768, 900, 1024]) { await d.p.setViewportSize({ width: wide, height: 900 }); await nap(400); c.is(`${words.slice(0, 13)}… at ${wide}`, await fits(d, words), []); } await d.p.setViewportSize({ width, height: 900 }); await nap(400); };
        d.fate.version = "not"; await lose(c, d, "Save", "lost before"); await at(HALF);
        await other(d); await press(d, "Save"); await at(LINE);
      });
    }), T);

    it(`planted faults at ${width}px`, () => run(`T312.1 planted ${width}`, async c => {
      await atDesk(width, null, async d => {
        const b: Button = "Save a new version"; await own(d, b); const before = await said(d); await other(d); const store = N(kept(d.w)); await stage(d, LINE, b);
        const read = async () => [...atButton(await hear(d, LINE, b), LINE, b, before), ...N(kept(d.w)) === store ? [] : [`the store holds ${N(kept(d.w))}`]];
        await plant(c, d, "T312.1 After 1", "'Saved as v3' instead of the other window's line", read, () => on(d, 'line.textContent = "Saved as v3"'), () => on(d, `line.textContent = ${N(LINE)}`), /stands 0 times/);
        await plant(c, d, "T312.1 After 1", "the other window's version replaced", read, () => d.w.swapNewest({ zip: "Here" }), () => d.w.swapNewest({ city: "There" }), /the store holds/);
      });
      await atDesk(width, { ...PRICED, calls_provider_api: 0 }, async d => {
        const before = await said(d); await stage(d, HALF, "Save"); const read = async () => atButton(await hear(d, HALF, "Save"), HALF, "Save", before);
        await plant(c, d, "T312.1 After 2", "'Offer saved' in the corner beside it", read, () => on(d, 'window.showToast("Offer saved", "success")'), () => on(d, 'document.querySelectorAll("#toast-container > *, .toast").forEach(e => e.remove())'), /also said/);
        await plant(c, d, "T312.1 After 2", "only the short words", read, () => on(d, `line.textContent = ${N(NOT)}`), () => on(d, `line.textContent = ${N(HALF)}`), /stands 0 times/);
        await plant(c, d, "T312.1 After 2", "the line over Save", () => fits(d, HALF), () => on(d, 'const r = document.querySelector("[data-insp-host-save]").getBoundingClientRect(); line.dataset.was = line.style.top; line.dataset.left = line.style.left; line.style.top = r.top + "px"; line.style.left = Math.max(0, r.right - line.offsetWidth) + "px"'), () => on(d, "line.style.top = line.dataset.was; line.style.left = line.dataset.left"), /lies over 'Save'/);
        await on(d, "line.remove()"); await box(d, PRICE); const words = "Fixed price (bid): enter a price like 1299.00."; await stage(d, words, "Save", PRICE);
        await plant(c, d, "T312.1 After 3", "the earlier answer wipes the line at Save", () => refusedAt(d, PRICE, { words, before }), () => on(d, "line.hidden = true"), () => on(d, "line.hidden = false"), /0 times at Save/);
        set(d.w, PRICED);
      });
    }), T);
  });
});
