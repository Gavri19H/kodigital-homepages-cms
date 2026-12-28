// T284.1, from the order page alone: the funnel's name on top has its whole name as title at 390 and 1280, before and after a rename.
import { describe, it } from "vitest";
import { tab, toSites, words } from "./helpers/dyn-t234-rig";
import { FIRST, LONG, closeMenu, readBar, readMenu, rename, trial, type Trial } from "./helpers/dyn-t284";

async function row1(t: Trial) {
  const p = t.r.page;
  for (const name of ["Sites", "Live funnel", "Status"]) {
    if (!await tab(p, name)) throw new Error(`no tab ${name}; ${await words(p)}`);
    await readBar(t, name, FIRST); await readMenu(t, name, FIRST); await closeMenu(p);
  }
}
async function row2(t: Trial) {
  const p = t.r.page; await rename(t, LONG); await readBar(t, "after RENAME", LONG); await readMenu(t, "after RENAME", LONG); await closeMenu(p);
  await t.r.reload(); await toSites(p); await readBar(t, "after the reload", LONG); await readMenu(t, "after the reload", LONG);
}
for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T284.1 row 1 at ${width}`, () => trial("T284.1 row 1", width, row1), 120_000);
  it(`T284.1 row 2 at ${width}`, () => trial("T284.1 row 2", width, row2), 120_000);
});
