// T154, the reviewer's press: walks like a person, prints every write with its path and body.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "vitest";
import { funnel, j, js, pickIn, quiet, reload, shot, press } from "./helpers/dyn-t121-themes";
import { changed, clickReset, clickSave, closeBox, dot, grounds, off, on, openMenu, reads, startVersion, stored, verdict, type World } from "./helpers/dyn-t154-version";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 300_000 };
for (const width of [390, 1280]) describe(`${width}px`, () => {
  const lines = (tag: string) => (what: string, x: unknown) => { const l = j(`${width} ${tag} | ${what} | ${typeof x === "string" ? x : j(x)}`); process.stdout.write(l + "\n"); const d = process.env.HAND_PICTURES; if (d) { mkdirSync(d, { recursive: true }); appendFileSync(join(d, `press-${width}.txt`), l + "\n"); } };
  const box = async (name: string) => (await reads(w.page, name, "#zzz", null))[0];
  const reset = async (name: string) => { await openMenu(w.page, name); const f = await off(w.page), o = await on(w.page); await closeBox(w.page); return f.length === 0 ? "off" : o.length === 0 ? "on" : `neither: ${j({ f, o })}`; };
  const wrote = (from: number) => w.writes.slice(from).map(x => `${x.method} ${x.path} -> ${x.status} body ${JSON.stringify(x.body)}`);

  it(`press ${width}: Reset on Page, Save, reload`, T, async () => {
    w = await startVersion(width); const page = w.page, say = lines("PRESS"), F: string[] = [], was = stored(w);
    say("second version", w.second); say("main version", w.mainA); say("Funnel A", String(w.a.public_id)); say("stored at first", was);
    await openMenu(page, "Page"); await shot(page, "press-1-menu"); await clickReset(page);
    say("phone grounds right after Reset, before Save", await grounds(page)); say("Page", await box("Page")); say("Border", await box("Border")); say("writes before Save", wrote(0)); await closeBox(page); await shot(page, "press-2-reset");
    await quiet(w); if (w.writes.length) F.push("sent before Save"); await clickSave(page); await quiet(w); say("writes at Save", wrote(0)); say("dot after Save", await dot(page)); await shot(page, "press-3-saved");
    if (w.writes.length !== 1) F.push(`${w.writes.length} writes at Save`);
    for (const x of w.writes) if (!x.path.includes(w.second)) F.push(`a write elsewhere: ${x.path}`);
    say("store changes", changed(w, was)); await reload(w);
    say("after reload Page", await box("Page")); say("after reload Border", await box("Border")); say("after reload grounds", await grounds(page)); say("after reload Reset in Page", await reset("Page")); say("after reload Reset in Border", await reset("Border"));
    F.push(...await reads(page, "Page", "#eef4ff", null), ...await reads(page, "Border", null, /success/i)); if (!(await grounds(page)).includes("#eef4ff")) F.push("the phone isn't #eef4ff"); await shot(page, "press-4-reloaded");
    say("writes in all", w.writes.length); say("asked", w.asked); const n = w.writes.length;
    await clickSave(page); await quiet(w); say("a second Save writes", wrote(n)); verdict(F);
  });

  it(`more ${width}: two Saves at once, a lost answer, picking and taking back`, T, async () => {
    w = await startVersion(width); const page = w.page, say = lines("MORE"); let n = 0, was = stored(w);
    await openMenu(page, "Accent"); await pickIn(page, "Success"); await closeBox(page); say("Accent picked Success on the version", await box("Accent")); say("Reset in Accent now", await reset("Accent"));
    await openMenu(page, "Accent"); await clickReset(page); await closeBox(page); say("Accent after Reset", await box("Accent")); say("Reset in Accent after Reset", await reset("Accent"));
    await quiet(w); say("writes", wrote(n)); say("store", changed(w, was)); await clickSave(page); await quiet(w); say("Save after pick and Reset writes", wrote(n)); say("store after it", changed(w, was)); n = w.writes.length; was = stored(w);
    await openMenu(page, "Page"); await clickReset(page); await closeBox(page);
    w.hold.write = () => true; await clickSave(page); await clickSave(page); await page.waitForTimeout(1500); say("two Saves at once: under way", wrote(n)); w.hold = {}; for (const h of w.held.splice(0)) h.go(); await quiet(w); say("two Saves at once: in all", wrote(n)); say("store after them", changed(w, was)); say("dot", await dot(page)); n = w.writes.length; was = stored(w);
    await openMenu(page, "Border"); await clickReset(page); await closeBox(page); say("Border after Reset", await box("Border")); w.lose = () => true; await clickSave(page); await quiet(w); say("lost answer: writes", wrote(n)); say("lost answer: dot", await dot(page)); say("lost answer: Border", await box("Border")); say("lost answer: Reset in Border", await reset("Border")); await shot(page, "more-lost");
    w.lose = undefined; n = w.writes.length; await clickSave(page); await quiet(w); say("Save again after the lost one", wrote(n)); say("dot", await dot(page)); say("store", changed(w, was)); await reload(w); say("after reload Border", await box("Border")); say("after reload Accent", await box("Accent")); say("after reload Page", await box("Page"));
  });

  it(`same ${width}: Same as funnel, the main version and Birch keep today's Reset`, T, async () => {
    w = await startVersion(width); const page = w.page, say = lines("SAME"); let was = stored(w), n = 0;
    try {
      await press(page, `T121.press(T121.q("button, [role=radio], [role=tab], label", T121.at("col")).find(e => /^same as funnel$/i.test(T121.text(e))))`, "Same as funnel"); await quiet(w);
      say("Same as funnel: Page", await box("Page")); say("Same as funnel: Reset in Page, Accent, Soft fill", [await reset("Page"), await reset("Accent"), await reset("Soft fill")]); await shot(page, "same-funnel");
      await openMenu(page, "Accent"); await clickReset(page); await closeBox(page); say("Same as funnel: Accent after Reset", await box("Accent")); await clickSave(page); await quiet(w); say("Same as funnel: writes", wrote(n)); say("store", changed(w, was));
    } catch (e) { say("Same as funnel walk stopped", String(e).slice(0, 600)); await shot(page, "same-stopped"); }
    n = w.writes.length; was = stored(w);
    try { await reload(w); await funnel(page, "Birch"); await quiet(w); say("Birch: Reset in Page, Accent, Soft fill", [await reset("Page"), await reset("Accent"), await reset("Soft fill")]); say("Birch writes", wrote(n)); await shot(page, "same-birch"); } catch (e) { say("Birch walk stopped", String(e).slice(0, 600)); }
    say("asked", w.asked);
    try { await page.goto(w.edit + `?variant=${w.mainA}#tab=themes`, { waitUntil: "domcontentloaded" }); await page.reload({ waitUntil: "domcontentloaded" }); await quiet(w); await js(page, "T121.places()"); say("main version: Reset in Page, Accent, Soft fill", [await reset("Page"), await reset("Accent"), await reset("Soft fill")]); await shot(page, "same-main"); } catch (e) { say("main walk stopped", String(e).slice(0, 600)); }
  });
});
