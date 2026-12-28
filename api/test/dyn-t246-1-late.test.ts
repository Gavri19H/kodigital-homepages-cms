// T246, rows 1 and 2, from the page of the order alone: a Save begun before a switch-off never switches the site on again.
// Every trial has a shop of its own and prints the requests and the record before and after.
import { describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { LINE, photo, save, see, set, startRig, words, type Rig, type Site } from "./helpers/dyn-t234-rig";
import { arrive, brief, draft, flipped, kept, lose, lostThenCut, onAgain, print, switchOff, told, turnOff, whole, wrong, type Kept } from "./helpers/dyn-t246-steps";

const OLD = { ga4_measurement_id: "G-OLD" }, LONG = 170_000;
type Place = "a" | "b" | "c" | "d" | "e"; type Way = "ARRIVES" | "WRITES";
const PLACES: Record<Place, { site: Site; what: string; off(r: Rig): Promise<string[]> }> = {
  a: { site: "West", what: "West never on, Deactivate", off: async r => brief(await turnOff(r, "West")) },
  b: { site: "East", what: "East stored Off, Deactivate", off: async r => brief(await turnOff(r, "East")) },
  c: { site: "East", what: "East stored Off, switched back, SAVE", off: async r => brief(await switchOff(r, "East")) },
  d: { site: "East", what: "East stored Off, SAVE again, switched off, SAVE", off: async r => [...brief(await onAgain(r, "East")), ...brief(await switchOff(r, "East"))] },
  e: { site: "East", what: "East stored Off, SAVE again, Draft", off: async r => [...brief(await onAgain(r, "East")), ...brief(await draft(r))] },
};
const WANT: Record<Site, Kept> = { West: { on: false, address: "", settings: {} }, East: { on: false, address: "join", settings: OLD } };

async function trial(place: Place, way: Way, width: number): Promise<void> {
  const { site, what, off } = PLACES[place], r = await startRig(width), name = `${place} ${way} ${width}`;
  try {
    if (site === "East") { await r.page.waitForTimeout(1100); await r.send("East", { on: false }); await r.reload(); }
    const start = kept(r, site), before = whole(r, site); expect(wrong(start, WANT[site]), `set-up ${name}: how ${site} stands at first`).toBe("");
    const late = await lose(r, site, site === "West" ? "west1" : undefined);
    let did: string[] = [], after = null as ReturnType<typeof whole>, mid = start;
    const switched = async () => { did = await off(r); after = whole(r, site); mid = kept(r, site); await r.page.waitForTimeout(1100); };
    if (way === "ARRIVES") await switched();
    const answer = await arrive(r, late, way === "WRITES" ? switched : undefined), now = kept(r, site), end = whole(r, site);
    const saw = JSON.stringify({ place: what, way, switchOff: did, late: `${late.method} ${late.path.replace(/lgq_\w+/, "…")} If-Match ${late.headers["if-match"] ?? "none"} ${late.body}`, answer: `${answer.status} ${answer.text}`, before, after, end }); print(name, saw);
    if (way === "WRITES") expect(answer.ran, `set-up ${name}: the late Save came to a write. ${saw}`).toBe(true);
    expect(did.some(s => /-> (2\d\d|404)$/.test(s)), `set-up ${name}: the switch-off was answered (404: no row to switch off). ${saw}`).toBe(true); expect(mid.on, `set-up ${name}: right after the switch-off ${site} is Off. ${saw}`).toBe(false);
    const bad = wrong(now, WANT[site]); expect.soft(bad, `${name}: after the late Save ${site} is stored Off, all else as after the switch-off. ${saw}`).toBe("");
    if (!bad) { const red = await flipped(r, site, true, () => wrong(kept(r, site), WANT[site])); expect.soft(red, `${name}: an On put in by hand is noticed`).toMatch(/^on is true/); noteBreak("Row 1", `${name}: the stored On put in by hand after the late Save`, red); }
    // The next honest Save: reload, switch on, SAVE.
    await r.reload(); await set(r.page, site, { on: true }); const from = r.sent.length, fail = await save(r, site).then(() => "", e => String(e).slice(0, 500)), last = r.sent.slice(from);
    const then = JSON.stringify({ last: brief(last), fail, end: whole(r, site), page: await words(r.page) }); print(`${name}, the last SAVE`, then);
    if (bad) return; // the site was On already: this Save has nothing to say
    expect.soft(last.length > 0 && last.every(s => s.status >= 200 && s.status < 300), `${name}: the last SAVE is answered, nothing is refused. ${then}`).toBe(true);
    expect.soft(kept(r, site).on, `${name}: the last SAVE is stored On. ${then}`).toBe(true);
  } finally { await r.close(); }
}
for (const [width, places] of [[1280, ["a", "b", "c", "d", "e"]], [390, ["a"]]] as [number, Place[]][]) for (const place of places)
  it(`T246 row 1 place ${place} ${width}: ${PLACES[place].what}`, async () => { for (const way of ["ARRIVES", "WRITES"] as Way[]) await trial(place, way, width); }, LONG);

it("T246 row 1 place a 1280 without a switch-off: the late Save arrives and is taken", async () => {
  const r = await startRig(1280), want: Kept = { on: true, address: "west1", settings: {} };
  try {
    const late = await lose(r, "West", "west1"), before = whole(r, "West"), answer = await arrive(r, late), bad = wrong(kept(r, "West"), want);
    const saw = JSON.stringify({ late, answer, before, end: whole(r, "West") }); print("a without a switch-off", saw);
    expect.soft(answer.status, saw).toBeLessThan(300); expect.soft(bad, `West ends On at west1. ${saw}`).toBe("");
    if (!bad) { const red = await flipped(r, "West", false, () => wrong(kept(r, "West"), want)); expect.soft(red, "an Off put in by hand is noticed").toMatch(/^on is false/); noteBreak("Row 1", "without a switch-off: Off put in by hand", red); }
  } finally { await r.close(); }
}, LONG);

const STARTS = { "East On": "East", "East Off": "East", "West never on": "West" } as const;
for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const [start, site] of Object.entries(STARTS) as [keyof typeof STARTS, Site][]) it(`T246 row 2 ${start} ${width}`, async () => {
    const r = await startRig(width), want: Kept = { on: false, address: "next", settings: site === "East" ? OLD : {} }, calm = { head: "Off", LINE: 0, UNSURE: 0 };
    try {
      if (start === "East Off") { await r.page.waitForTimeout(1100); await r.send("East", { on: false }); await r.reload(); }
      const before = whole(r, site), did = await lostThenCut(r, site), now = await told(r, site), bad = wrong(kept(r, site), want);
      const saw = JSON.stringify({ before, did, end: whole(r, site), now, questions: r.questions.length, page: await words(r.page) }); print(`row 2 ${start} ${width}`, saw); await photo(r.page, `t246-row2-${start}`);
      expect.soft(bad, `stored Off at next${site === "East" ? ", with G-OLD" : ""}. ${saw}`).toBe(""); expect.soft(now, `the head says Off, neither line stands. ${saw}`).toEqual(calm);
      if (bad || JSON.stringify(now) !== JSON.stringify(calm)) return;
      const red = await flipped(r, site, true, () => wrong(kept(r, site), want)); expect.soft(red, "an On put in by hand is noticed").toMatch(/^on is true/); noteBreak("Row 2", `${start} ${width}: the stored On put in by hand`, red);
      await see(r.page, `const e = document.createElement("p"); e.id = "t246"; e.textContent = ${JSON.stringify(LINE)}; e.style.cssText = "color:#c0392b!important;display:block!important"; T234.button("${site}", "Save").parentElement.append(e); return true`);
      const line = await told(r, site); await see(r.page, `document.getElementById("t246").remove(); return true`); expect.soft(line.LINE, "a planted LINE is noticed").toBe(1); noteBreak("Row 2", `${start} ${width}: LINE put beside the buttons`, JSON.stringify(line));
    } finally { await r.close(); }
  }, LONG);
});
