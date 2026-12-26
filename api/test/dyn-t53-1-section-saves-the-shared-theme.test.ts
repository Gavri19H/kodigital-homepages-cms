// T53.1: two windows of the section editor (Question, Yes / No, Content, 'Message after an answer') save into the saved
// theme. Every row in both orders; a case's line names the row, the requests with their times, and what was wrong.
import { afterAll, beforeAll, describe } from "vitest";
import { START, place, row, rows, start, themesPage, type Kit } from "./helpers/dyn-t53-two";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SOLID = { style: "Solid" }, OUTLINE = { style: "Outline" }, SQUARE = { corners: "Square" };
describe.skipIf(!hasSqlite)("T53.1 the section editor saves the shared theme", () => {
  let kit: Kit;
  beforeAll(async () => { kit = await start(); }, 60_000);
  afterAll(() => kit?.close());
  const { bothKept, firstStays } = rows("section", () => kit);

  row("T53.1 set-up: the Themes page shows Soft and Rounded", async c => c.is("the Themes page shows", await themesPage(kit, await place(kit)), START));
  row("T53.1-1 A Solid, then B Square", c => bothKept(c, { first: SOLID, second: SQUARE, sameBrowser: true }));
  row("T53.1-1 B Square, then A Solid", c => bothKept(c, { first: SQUARE, second: SOLID, sameBrowser: false, swap: true }));
  row("T53.1-2 A Solid, then B Outline", c => firstStays(c, { first: SOLID, second: OUTLINE, sameBrowser: true }));
  row("T53.1-2 B Outline, then A Solid", c => firstStays(c, { first: OUTLINE, second: SOLID, sameBrowser: false, swap: true }));
  row("T53.1-3 A Solid, then B Outline, a double press on Save for all", c => firstStays(c, { first: SOLID, second: OUTLINE, sameBrowser: true, how: "spot" }));
  row("T53.1-3 B Outline, then A Solid, Save and Save for all again", c => firstStays(c, { first: OUTLINE, second: SOLID, sameBrowser: false, swap: true, how: "again" }));
  row("T53.1-4 B's Square is held until A's Solid is stored", c => bothKept(c, { first: SOLID, second: SQUARE, sameBrowser: true, held: true }));
  row("T53.1-4 A's Solid is held until B's Square is stored", c => bothKept(c, { first: SQUARE, second: SOLID, sameBrowser: false, swap: true, held: true }));
  row("T53.1-5 both Solid, A first", c => bothKept(c, { first: SOLID, second: SOLID, sameBrowser: true }));
  row("T53.1-5 both Solid, B first", c => bothKept(c, { first: SOLID, second: SOLID, sameBrowser: false, swap: true }));
});
