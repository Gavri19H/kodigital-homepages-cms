// T227.1 row 1 and T227.2 row 1: the one table, read in each place and state. ONE loop over PLACES, one line per place and state;
// a later order only adds lines. Each line has a funnel of its own and writes what it saw into LOOP-<place>.md.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { noteBreak } from "./helpers/cms-design";
import { ALL, connections, eventPlan, inPlace, js, keep, noConnection, openStart, plantLine, plantStyle, refusedSettings, rowPoint, sendingOnly, shoot, W60, type Place, type Setup } from "./helpers/dyn-t227-page";

interface Line { row: string; place: Place; state: string; pic?: string; setup?: Setup; walk?(p: Page): Promise<void>; read(p: Page): Promise<string[]> }
type Plant = [string, string, () => Promise<() => Promise<unknown>>];
const C1 = "T227.1 row 1", P1 = "T227.2 row 1", SPRING: Setup = { plan: "spring" };
const PLACES: Line[] = [
  { row: C1, place: "connections", state: "as it opens", read: p => connections(p) },
  ...ALL.map((name): Line => ({ row: C1, place: "connections", state: name + " open", walk: p => openConnection(p, name), read: p => connections(p, { open: name }) })),
  { row: C1, place: "connections", state: "the question for the keys refused", pic: "state-keys-refused", setup: { keysRefused: true }, read: p => connections(p, { refused: true }) },
  { row: C1, place: "connections", state: "no connection", pic: "state-no-connection", setup: { have: [] }, read: noConnection },
  { row: P1, place: "plan", state: "as it opens", setup: SPRING, read: p => eventPlan(p) },
  { row: P1, place: "plan", state: "no connection", pic: "state-plan-no-connection", setup: { have: [] }, read: p => eventPlan(p) },
  { row: P1, place: "plan", state: "Sending only with nothing sent", pic: "state-sending-only-empty", setup: { have: ["Pine"] }, walk: sendingOnly, read: p => eventPlan(p) },
  { row: P1, place: "plan", state: "nine connections, scrolled right too", pic: "state-scrolled-right", walk: async p => { await js(p, `T227.scroller(T227.table("plan"))?.scrollTo(99999, 0)`); }, read: p => eventPlan(p, { side: true }) },
  { row: P1, place: "plan", state: "Save settings refused", setup: SPRING, walk: p => refusedSettings(p, false), read: p => eventPlan(p) },
  { row: P1, place: "plan", state: "Save settings refused, the longest refusal", setup: SPRING, walk: p => refusedSettings(p, true), read: p => eventPlan(p) },
  { row: P1, place: "plan", state: "the event Start opened", setup: SPRING, walk: openStart, read: p => eventPlan(p, { open: true }) },
  { row: P1, place: "plan", state: "Sending only with Start", pic: "state-sending-only", setup: SPRING, walk: sendingOnly, read: p => eventPlan(p) },
];
async function openConnection(p: Page, name: string) {
  const { row } = await rowPoint(p, name === "Lime" ? W60 : name), w = row.first!.word!;
  await p.mouse.click(w.left + 5, (w.top + w.bottom) / 2);
  await p.locator("button", { hasText: /^\s*Cancel\s*$/ }).filter({ visible: true }).first().waitFor({ timeout: 5000 }); await p.waitForTimeout(150);
}
function note(place: string, line: string) {
  const dir = process.env.DESIGN_PICS, file = `LOOP-${place}.md`, old = dir && existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : "";
  keep(file, old + line + "\n");
}
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const L of PLACES) it(`${L.row} ${L.place}: ${L.state}`, async () => {
    let seen: string[];
    try {
      seen = await inPlace(width, L.place, L.setup ?? {}, async (_w, p) => {
        try { await L.walk?.(p); } catch (e) { return ["WAY: " + (e as Error).message.slice(0, 1200)]; }
        const why = L.pic ? await shoot(p, L.pic) : null, out = await L.read(p);
        if (out.length && !L.pic) await shoot(p, `red-${L.place}-${L.state.replace(/\W+/g, "-")}`);
        return [...(why ? ["PICTURE: " + why] : []), ...out];
      });
    } catch (e) { seen = ["SET-UP: " + (e as Error).message.slice(0, 1200)]; }
    note(L.place, `${width} | ${L.row} | ${L.state} | ${seen.length ? "RED: " + seen.join(" ;; ").slice(0, 1500) : "right"}`);
    expect(seen, `${L.row} ${L.place} ${L.state} ${width}: ${JSON.stringify(seen)}`).toEqual([]);
  }, 60_000);

  /** Beside each kind of check one fault, in each place: the same reading must say something new, of that kind. */
  for (const place of ["connections", "plan"] as const) it(`${place === "plan" ? P1 : C1} ${place}: a planted fault of each kind turns red`, () => inPlace(width, place, place === "plan" ? SPRING : {}, async (_w, p) => {
    if (!await js<boolean>(p, `!!${`T227.table("${place}")`}`)) throw new Error(`no table to plant a fault in; the page reads: ${await js<string>(p, "T227.reads()")}`);
    const read = () => place === "plan" ? eventPlan(p) : connections(p), t = `T227.table("${place}")`, row = `T227.rowsAt(${t})[1]`, before = await read(), blind: string[] = [];
    const css = (find: string, name: string, value: string) => () => plantStyle(p, find, name, value), line = (how: "gone" | "step" | "double") => async () => { await plantLine(p, place, how); return () => plantLine(p, place, how, true); };
    const plants: Plant[] = [
      ["CARD", "corners 3", async () => { await js(p, `T227.card(${t}).style.setProperty("border-radius", "3px", "important")`); return () => js(p, `T227.card(${t}).style.removeProperty("border-radius")`); }],
      ["HEADS", "heads of 12 px", css(`T227.heads(${t})[0]`, "font-size", "12px")],
      ["NAMES", "a name that isn't bold", css(`T227.cells(${row})[0]`, "font-weight", "400")],
      ["LINES", "a line gone for 90 px", line("gone")], ["LINES", "a step in a line", line("step")], ["LINES", "a second line", line("double")],
      ...(place === "plan" ? [["SCROLL", "heads that scroll away", css(`T227.heads(${t})`, "position", "static")]] as Plant[] : [
        ["KIND", "a bold kind", css(`T227.cells(${row})[1]`, "font-weight", "600")], ["STATE", "a red state", css(`T227.cells(T227.rowsAt(${t})[0])[2]`, "color", "#C0392B")], ["ARROW", "an arrow in another colour", css(row, "color", "#C0392B")],
        ["FOOT", "+ Connection with a line around it", css("T227.plus()", "border", "1px solid #C0392B")]] as Plant[]),
    ];
    for (const [rule, what, put] of plants) {
      let red: string | undefined;
      for (let i = 0; i < 3 && !red; i++) { const undo = await put(); await p.waitForTimeout(60); red = (await read()).find(x => x.startsWith(rule) && !before.includes(x)); await undo(); }
      if (red) noteBreak(rule, `${place} ${width}: ${what}`, red.slice(0, 200)); else blind.push(`${rule} doesn't notice ${what}`);
    }
    expect(blind, `${place} ${width}: ${JSON.stringify(blind)}; before the plants: ${JSON.stringify(before).slice(0, 900)}`).toEqual([]);
  }), 120_000);
});
