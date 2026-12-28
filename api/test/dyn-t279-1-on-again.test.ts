// T279, rows 1 and 2, from the page of the order alone: a Save begun before a switch-off never changes the site, also when it is On again; a new logo refuses no valid Save.
// Every trial has a shop of its own and prints the requests and the record before and after.
import { describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { LINE, photo, save, see, set, shown, startRig, words, type Rig } from "./helpers/dyn-t234-rig";
import { arrive, brief, flipped, kept, lose, print, told, turnOff, whole, wrong } from "./helpers/dyn-t246-steps";
import { AT, PLACES, ahead, lateAfter, logo, onAtJoin, type Place } from "./helpers/dyn-t279-ways";

const LONG = 170_000, CALM = { head: "On", LINE: 0 };
const look = async (r: Rig) => { const { head, LINE } = await told(r, "East"); return { head, LINE }; };
/** Address next, Save: what was sent, what is stored, what stands on the screen. */
async function toNext(r: Rig) {
  await set(r.page, "East", { address: "next" }); const from = r.sent.length, fail = await save(r, "East").then(() => "", e => String(e).slice(0, 500));
  return { sent: r.sent.slice(from).map(s => s.status), requests: brief(r.sent.slice(from)), fail, bad: wrong(kept(r, "East"), AT("next")), now: await look(r), end: whole(r, "East"), page: await words(r.page) };
}
/** Each red put in by hand: another address in the store, and LINE beside the buttons. */
async function plantAddress(r: Rig, row: string, name: string, right: string, other: string): Promise<void> {
  const put = (slug: string) => r.w.kit.database.prepare("UPDATE leadgen_site_quotes SET slug = ? WHERE site_id = 'east'").run(slug);
  put(other); const red = wrong(kept(r, "East"), AT(right)); put(right); expect.soft(red, `${name}: another address put in by hand is noticed`).toMatch(/^address is /); noteBreak(row, `${name}: the address ${other} put in by hand`, red);
}
async function plantLine(r: Rig, row: string, name: string): Promise<void> {
  await see(r.page, `const e = document.createElement("p"); e.id = "t279"; e.textContent = ${JSON.stringify(LINE)}; e.style.cssText = "color:#c0392b!important;display:block!important"; T234.button("East", "Save").parentElement.append(e); return true`);
  const line = await look(r); await see(r.page, `document.getElementById("t279").remove(); return true`); expect.soft(line.LINE, `${name}: a planted LINE is noticed`).toBe(1); noteBreak(row, `${name}: LINE put beside the buttons`, JSON.stringify(line));
}

async function trial(place: Place, width: number): Promise<void> {
  const r = await startRig(width), name = `${place} ${width}`;
  try {
    await ahead(r); const before = whole(r, "East"), { late, off, on, mid, answer } = await lateAfter(r, place), bad = wrong(kept(r, "East"), AT("join"));
    const saw = JSON.stringify({ place: PLACES[place].what, late: `If-Match ${late.headers["if-match"] ?? "none"} ${late.body}`, off, on, answer: `${answer.status} ${answer.text}`, before, mid, end: whole(r, "East") }); print(`row 1 ${name}`, saw);
    expect.soft(answer.status, `${name}: LATE is answered 412, saw ${answer.status}. ${saw}`).toBe(412);
    expect.soft(bad, `${name}: after LATE East is stored On at join with G-OLD, saw ${bad || "just that"}. ${saw}`).toBe("");
    if (!bad) {
      await plantAddress(r, "Row 1", name, "join", "next");
      const red = await flipped(r, "East", false, () => wrong(kept(r, "East"), AT("join"))); expect.soft(red, `${name}: an Off put in by hand is noticed`).toMatch(/^on is false/); noteBreak("Row 1", `${name}: Off put in by hand`, red);
    }
    await r.reload(); const now = await look(r), row = await shown(r.page, "East"); await photo(r.page, `t279-row1-${place}`);
    expect.soft({ ...now, on: row.on, address: row.address, id: row.id }, `${name}: after the reload the row says On, join, G-OLD, no LINE, saw ${JSON.stringify({ ...now, ...row })}. ${await words(r.page)}`).toEqual({ ...CALM, on: true, address: "join", id: "G-OLD" });
    if (bad) return; // the site stands at next already: the last Save has nothing to say
    const last = await toNext(r), then = JSON.stringify(last); print(`row 1 ${name}, the last Save`, last);
    expect.soft(last.fail === "" && last.sent.every(s => s === 200), `${name}: the last Save is answered 200. ${then}`).toBe(true);
    expect.soft(last.bad, `${name}: the last Save is stored On at next. ${then}`).toBe(""); expect.soft(last.now, `${name}: the head says On, no LINE. ${then}`).toEqual(CALM);
  } finally { await r.close(); }
}

/** (g) and (h): a logo, then Address next, Save, without a reload. */
async function afterLogo(kind: "g" | "h", width: number): Promise<void> {
  const r = await startRig(width), name = `${kind} ${width}`;
  try {
    await ahead(r); let steps: string[] = [];
    if (kind === "h") { steps = brief(await turnOff(r, "East")); expect(kept(r, "East").on, `set-up ${name}: Deactivate stores Off. ${steps.join(" | ")}`).toBe(false); steps.push(...await onAtJoin(r)); }
    const dates = await logo(r), last = await toNext(r), saw = JSON.stringify({ steps, dates, last }); print(`row 2 ${name}`, { steps, dates, last });
    expect.soft(last.sent, `${name}: one Save, answered 200. ${saw}`).toEqual([200]); expect.soft(last.bad, `${name}: stored On at next. ${saw}`).toBe(""); expect.soft(last.now, `${name}: the head says On, no LINE. ${saw}`).toEqual(CALM);
    if (last.bad || last.now.LINE) return;
    await plantAddress(r, "Row 2", name, "next", "join"); await plantLine(r, "Row 2", name);
  } finally { await r.close(); }
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const place of Object.keys(PLACES) as Place[]) it(`T279.1 row 1 ${place} ${width}: ${PLACES[place].what}`, () => trial(place, width), LONG);
  it(`T279.1 row 2 g ${width}: a new logo, Address next, Save`, () => afterLogo("g", width), LONG);
  it(`T279.1 row 2 h ${width}: Deactivate, on again, a new logo, Address next, Save`, () => afterLogo("h", width), LONG);
  it(`T279.1 row 2 i ${width}: a Save under way, a new logo, nobody switched off`, async () => {
    const r = await startRig(width);
    try {
      await ahead(r); const late = await lose(r, "East", "next"), dates = await logo(r), answer = await arrive(r, late), bad = wrong(kept(r, "East"), AT("next"));
      const saw = JSON.stringify({ late: late.body, dates, answer, end: whole(r, "East") }); print(`row 2 i ${width}`, saw);
      expect.soft(answer.status, `i ${width}: LATE is answered 200. ${saw}`).toBe(200); expect.soft(bad, `i ${width}: East is On at next. ${saw}`).toBe("");
      if (!bad) await plantAddress(r, "Row 2", `i ${width}`, "next", "join");
    } finally { await r.close(); }
  }, LONG);
});
