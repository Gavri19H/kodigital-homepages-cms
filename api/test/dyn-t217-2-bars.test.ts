// T217.2: the bar Show and the bars of an opened event. Written from the page of the task before any product code of the subject was read.
import { describe, it } from "vitest";
import { bar, barFaults, barPlants, button, check, inSpring, moved, openStart, pick, pickedOf, prove, shoot, shown, type Choice } from "./helpers/dyn-t217-page";
import type { Locator } from "playwright";

const ALL = /^\s*All moments\s*$/, SENDING = /^\s*Sending only\s*$/, EVENT = /^\s*Event\s*$/, USER = /^\s*User properties\s*$/, FIXED = /^\s*Fixed value\s*$/;
const asLook = (all: string[]) => all.map(says => ({ rule: "Look", says }));
/** Source: a bar at 1280; a list is right only at 390. */
async function source(cell: Locator, width: number): Promise<{ all: Choice[]; wrong: string[] }> {
  const all = await bar(cell, FIXED), list = await shown(cell, "select").filter({ has: cell.page().locator("option").filter({ hasText: FIXED }) }).count();
  if (all.length) return { all, wrong: barFaults("Source", all, pickedOf(all)) };
  return { all, wrong: width === 390 && list === 1 ? [] : [`Source is no bar, ${list} lists: ${(await cell.innerText()).replace(/\s*\n\s*/g, " | ")}`] };
}

for (const width of [390, 1280]) describe(width + "px", () => {
  it("T217.2 row 1 Show, before and after Sending only", () => inSpring(width, async ({ p, here }) => {
    const before = await bar(p, ALL), wrong = barFaults("Show", before, "All moments");
    if (JSON.stringify(before.map(c => c.text)) !== '["All moments","Sending only"]') wrong.push("Show must offer All moments and Sending only: " + JSON.stringify(before.map(c => c.text)));
    await shoot(p, "row3-show-before");
    const after = await pick(p, SENDING);
    wrong.push(...barFaults("Show after the press", after, "Sending only"), ...moved("Show", before, after));
    await shoot(p, "row3-show-after");
    if (here.puts.length) wrong.push("nothing is saved, saw " + here.puts.length + " PUTs");
    check(!wrong.length, `T217.2 row 1 ${width}`, wrong);
  }), 90_000);

  it("T217.2 row 2 Send as and Source of Start, before and after User properties", () => inSpring(width, async ({ p, here }) => {
    const cell = await openStart(p), before = await bar(cell, USER), wrong = [...barFaults("Send as", before, "Event"), ...(await source(cell, width)).wrong];
    await shoot(p, "row4-open");
    const after = await pick(cell, USER);
    wrong.push(...barFaults("Send as after the press", after, "User properties"), ...(await source(cell, width)).wrong.map(t => "after the press: " + t));
    await shoot(p, "row4-user-properties");
    if (here.puts.length) wrong.push("nothing is saved, saw " + here.puts.length + " PUTs");
    check(!wrong.length, `T217.2 row 2 ${width}`, wrong);
  }), 90_000);

  it("T217.2 rows 1 and 2 broken on purpose", () => inSpring(width, async ({ p }) => {
    const missed = await prove(p, `T217.2 row 1 ${width}`, barPlants(button(p, ALL), button(p, SENDING)), async () => asLook(barFaults("Show", await bar(p, ALL), "All moments")));
    const at = await bar(p, ALL);
    missed.push(...await prove(p, `T217.2 row 1 ${width}`, [{ rule: "Look", what: "a choice 6 px beside its place", at: button(p, SENDING), css: { position: "relative", left: "6px" } }], async () => asLook(moved("Show", at, await bar(p, ALL)))));
    const cell = await openStart(p);
    missed.push(...await prove(p, `T217.2 row 2 Send as ${width}`, barPlants(button(cell, EVENT), button(cell, USER)), async () => asLook(barFaults("Send as", await bar(cell, USER), "Event"))));
    const { all } = await source(cell, width), picked = pickedOf(all), other = all.find(c => c.text !== picked);
    const named = (text: string) => button(cell, new RegExp("^\\s*" + text + "\\s*$"));
    if (picked && other) missed.push(...await prove(p, `T217.2 row 2 Source ${width}`, barPlants(named(picked), named(other.text)), async () => asLook((await source(cell, width)).wrong)));
    check(!missed.length, `T217.2 broken ${width}`, missed);
  }), 120_000);
});
