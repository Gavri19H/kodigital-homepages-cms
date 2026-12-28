// T53.2: two windows of the funnel page (Templates, Settings, Part and motion defaults, Short messages) save the funnel's
// own message; the saved theme stays Soft and Rounded. Every row in both orders; a case's line names the row.
import { afterAll, beforeAll, describe } from "vitest";
import { START, close, empty, funnelLook, funnelOwn, openWindow, pick, place, row, rows, save, themeLook, type, type Kit, type Look } from "./helpers/dyn-t53-two";
import { startSectionWindows } from "./helpers/section-answer-message";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SOLID = { style: "Solid" }, SQUARE = { corners: "Square" }, PILL = { corners: "Pill" };
describe.skipIf(!hasSqlite)("T53.2 the funnel page saves its own message", () => {
  let kit: Kit;
  beforeAll(async () => { kit = await startSectionWindows(); }, 60_000);
  afterAll(() => kit?.close());
  const { bothKept, firstStays, two, took, requests, stands } = rows("funnel", () => kit);

  row("T53.2-1 A Solid, then B Square", c => bothKept(c, { first: SOLID, second: SQUARE, sameBrowser: true }));
  row("T53.2-1 B Square, then A Solid", c => bothKept(c, { first: SQUARE, second: SOLID, sameBrowser: false, swap: true }));
  row("T53.2-2 A Pill, then B Square", c => firstStays(c, { first: PILL, second: SQUARE, sameBrowser: true }));
  row("T53.2-2 B Square, then A Pill", c => firstStays(c, { first: SQUARE, second: PILL, sameBrowser: false, swap: true }));
  row("T53.2-3 A Pill, then B Square, a double press on Save", c => firstStays(c, { first: PILL, second: SQUARE, sameBrowser: true, how: "spot" }));
  row("T53.2-3 B Square, then A Pill, Save again while the answer is out", c => firstStays(c, { first: SQUARE, second: PILL, sameBrowser: false, swap: true, how: "again" }));
  row("T53.2-4 B's Square is held until A's Pill is stored", c => firstStays(c, { first: PILL, second: SQUARE, sameBrowser: true, held: true }));
  row("T53.2-4 A's Pill is held until B's Square is stored", c => firstStays(c, { first: SQUARE, second: PILL, sameBrowser: false, swap: true, held: true }));
  // Ordered after the build: a new press after the refusal was read stores this window's choice, and only that one.
  row("T53.2-2 again: A Pill and Solid, B Square refused, B presses Save anew", c => firstStays(c, { first: { ...PILL, ...SOLID }, second: SQUARE, sameBrowser: true, again: true }));
  row("T53.2-2 again: B Square and Solid, A Pill refused, A presses Save anew", c => firstStays(c, { first: { ...SQUARE, ...SOLID }, second: PILL, sameBrowser: false, swap: true, again: true }));
  const inOneWindow = (first: Partial<Look>, second: Partial<Look>) => async (c: Parameters<Parameters<typeof row>[1]>[0]) => {
    const { at, a, b } = await two(c, true);
    for (const v of [first, second]) {
      await pick(a, v);
      took(c, a, await save(a));
      c.is("the saved theme after this save", await themeLook(kit, at), START);
    }
    requests(c, at, a);
    await stands(c, at, { ...START, ...first, ...second });
    await close(a, b);
  };
  row("T53.2-5 one window: Solid, then Square", inOneWindow(SOLID, SQUARE));
  row("T53.2-5 one window: Square, then Solid", inOneWindow(SQUARE, SOLID));
  // Ordered after the review: a saved theme without any part or motion setting, a funnel without values of its own.
  row("T53.2-5 bare theme: Stays for 5, then emptied, then one Save more", async c => {
    const at = await place(kit, undefined, { bare: true }), a = await openWindow(kit, at, "funnel", "A");
    c.is("set-up: the funnel's own values", await funnelOwn(kit, at), {});
    await type(a, "5"); took(c, a, await save(a));
    const held = await funnelOwn(kit, at);
    c.ok("5 isn't stored for the funnel", /:5\b/.test(JSON.stringify(held)), held);
    await empty(a); const s = await save(a);
    took(c, a, s); c.note(`emptied: ${JSON.stringify(s.fresh)}`);
    c.is("after emptying it the funnel's own values", await funnelOwn(kit, at), {});
    await pick(a, SQUARE); const more = await save(a);
    took(c, a, more); c.note(`one more: ${JSON.stringify(more.fresh)}`);
    c.is("after one Save more the funnel's own corner", (await funnelOwn(kit, at)).dyn?.toast?.corner, "square");
    c.ok("Stays for came back", !/:5\b/.test(JSON.stringify(await funnelOwn(kit, at))));
    c.note(`A sent [${a.sent.map(r => `${r.method} ${r.path.split("/")[1]} ${r.status}`).join(", ")}]`);
    await close(a);
  });
  // A look can't be emptied on this page: a second press leaves it picked, and the theme's choice is stored as the
  // funnel's own. So the look is given back where that can be done: 'Follow the theme' in the section editor.
  row("T53.2-5 last value: a look and Stays for of the funnel's own, the look given back, then Stays for emptied", async c => {
    const at = await place(kit, undefined, { bare: true, own: { style: "solid" } }), a = await openWindow(kit, at, "funnel", "A");
    await type(a, "5"); took(c, a, await save(a));
    const e = await openWindow(kit, at, "section", "the section editor", a);
    await e.page.locator("button:visible").filter({ hasText: /^\s*Follow the theme\s*$/ }).first().click(); await e.page.waitForTimeout(2000);
    c.is("after 'Follow the theme' the funnel's own look", await funnelLook(kit, at), {});
    await a.page.reload(); await close(a);
    const b = await openWindow(kit, at, "funnel", "B");
    await empty(b); const s = await save(b);
    took(c, b, s); c.note(`B says ${JSON.stringify(s.fresh)}`);
    c.is("values of the funnel's own left", await funnelOwn(kit, at), {});
    c.is("refused requests", [a, e, b].flatMap(w => w.sent).filter(q => q.status >= 400).length, 0);
    await close(b);
  });
});
