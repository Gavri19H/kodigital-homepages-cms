// T53.2: two windows of the funnel page (Templates, Settings, Part and motion defaults, Short messages) save the funnel's
// own message; the saved theme stays Soft and Rounded. Every row in both orders; a case's line names the row.
import { afterAll, beforeAll, describe } from "vitest";
import { START, close, empty, funnelLook, funnelOwn, openWindow, pick, place, row, rows, save, shows, start, themeLook, type, type Kit, type Look } from "./helpers/dyn-t53-two";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SOLID = { style: "Solid" }, SQUARE = { corners: "Square" }, PILL = { corners: "Pill" };
describe.skipIf(!hasSqlite)("T53.2 the funnel page saves its own message", () => {
  let kit: Kit;
  beforeAll(async () => { kit = await start(); }, 60_000);
  afterAll(() => kit?.close());
  const { bothKept, firstStays, refused, two, took, requests, stands } = rows("funnel", () => kit);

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
  // A choice can't be emptied on this page (a second press leaves it picked): picking what the theme says gives it back.
  row("T53.2-5 last value: a look and Stays for of the funnel's own, the look back to the theme's, then Stays for emptied", async c => {
    const at = await place(kit, undefined, { own: { style: "solid", corner: "rounded" } }), a = await openWindow(kit, at, "funnel", "A");
    await type(a, "5"); took(c, a, await save(a));
    c.note(`own at the start ${JSON.stringify(await funnelOwn(kit, at))}`);
    await pick(a, { style: "Soft" });
    const one = await save(a); took(c, a, one);
    c.note(`then own ${JSON.stringify(await funnelOwn(kit, at))}`);
    await empty(a); const last = await save(a);
    took(c, a, last);
    const left = await funnelOwn(kit, at);
    c.note(`at the end own ${JSON.stringify(left)}, sent [${a.sent.map(q => `${q.method} ${q.status} ${q.body}`).join(", ")}]`);
    c.is("values of the funnel's own left", left, {});
    c.is("refused requests", a.sent.filter(q => q.status >= 400).length, 0);
    await close(a);
  });
  // The Look panel's Reset takes a Cards setting of the funnel away and reads the theme again, as B's pick still waits for Save.
  row("T53.2-2 a Reset between: B picks Outline, A saves Solid, B resets the card's shadow, B saves", async c => {
    const at = await place(kit, undefined, { values: { card_defaults: { shadow: "lg" } } });
    const a = await openWindow(kit, at, "funnel", "A"), b = await openWindow(kit, at, "funnel", "B"), p = b.page;
    await pick(b, { style: "Outline" }); await pick(a, SOLID);
    took(c, a, await save(a));
    const card = p.locator('[data-look-kind="info_card"]').first();
    // Pressed by script: the panel's inner tabs may be closed, and they aren't what is asked here.
    await card.locator("[data-look-kind-toggle]").evaluate((e: any) => e.click());
    const reset = card.locator("[data-look-key]").filter({ has: p.locator("[data-look-note]") }).locator("[data-look-reset]");
    for (let i = 0; i < 20 && !await reset.count(); i++) {
      await card.locator("[data-look-tab-toggle], [data-look-tab]").evaluateAll(all => all.forEach((e: any) => { if (/^BUTTON$/.test(e.tagName)) e.click(); }));
      await p.waitForTimeout(400);
    }
    if (!await reset.count()) throw new Error(`set-up: no row with a note; the panel: ${await card.evaluate((e: any) => e.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500))}`);
    c.note(`rows with a note: ${JSON.stringify(await card.locator("[data-look-key]").filter({ has: p.locator("[data-look-note]") }).evaluateAll(all => all.map(e => `${e.getAttribute("data-look-key")}: ${e.querySelector("[data-look-note]")!.textContent}`)))}`);
    await reset.first().evaluate((e: any) => e.click()); await p.waitForTimeout(300);
    await card.locator("[data-look-save]").evaluate((e: any) => e.click()); await p.waitForTimeout(2500);
    c.is("set-up: the card's shadow is taken away", (await funnelOwn(kit, at)).card_defaults ?? null, null);
    const s = await save(b);
    await refused(c, b, s, { style: "Outline" });
    c.is("the funnel's own message settings", (await funnelLook(kit, at)).style, "Solid");
    await close(a, b);
  });
});
