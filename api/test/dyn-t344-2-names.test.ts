// T344.2: ‘Show label’ hides the names of Named steps, on the canvas and on the visitor's page. From the page tasks/T344-order.md alone.
import { expect, it } from "vitest";
import { judge, picture, type Region } from "./helpers/cms-design";
import { says } from "./helpers/dyn-t125-page";
import { control, go, inWorld, js, openTab, pick, progressStyle, save, scan, stored, visitor, until, type World } from "./helpers/dyn-t127-page";
import { again, drawn, everyScreen, flip, labelStore, look, namedSteps, namesOf, noteFault, steps } from "./helpers/dyn-t344-steps";

const T = { timeout: 190_000 }, BOTH = { Welcome: ["Start", "Finish"], Details: ["Start", "Finish"] }, NONE = { Welcome: [], Details: [] };
const world = (width: number, run: (w: World, page: World["page"]) => Promise<void>) => inWorld(width, {}, run);
/** The words of this Save are older than T344 and not on its page: only that it doesn't call itself done. */
const UNDONE = /Unsaved changes|Not saved|not confirmed|no answer/i, line = (page: World["page"]) => until(page, () => says(page), s => s.some(t => UNDONE.test(t)), 8000).then(s => s.join(" | "));
async function off(w: World) { await flip(w, 0); await save(w); }

// Line 1: a funnel saved before keeps its names, however the switch is stored.
for (const [width, was] of [[1280, false], [390, false], [1280, null], [390, true]] as const) it(`T344.2 line 1 ${width}: saved before with the switch ${was === null ? "absent" : "stored as " + was}: names stay, the switch stands on, another Save changes neither`, T, () => world(width, async (w, page) => {
  await namedSteps(w, was); const c = await again(w), before = labelStore(w), whole = JSON.stringify(stored(w));
  expect.soft(namesOf(await everyScreen(w, width)), "the visitor sees the names").toEqual(BOTH); expect.soft(await drawn(page, true), "the canvas shows the names").toEqual(["Start", "Finish"]);
  await pick(w, await control(page, /^Position$/), /^Top of page$/); await save(w); expect(JSON.stringify(stored(w)), "the other setting is stored").not.toBe(whole);
  expect.soft(labelStore(w), "the store of the names").toEqual(before); expect.soft(namesOf(await everyScreen(w, width)), "after another Save").toEqual(BOTH);
  expect.soft((await again(w)).on, "‘Show label’ after another Save").toBe(1); expect(c.on, "‘Show label’ stands on").toBe(1);
}));

for (const width of [1280, 390]) {
  it(`T344.2 line 2 ${width}: off: the names are gone from the canvas before Save and from every screen of the visitor after it; bars and spoken words stay`, T, () => world(width, async (w, page) => {
    await namedSteps(w, true); await again(w); const canvasWas = await until(page, () => steps(page), s => s.bars.length > 1 && s.bars.every(b => !b.endsWith(" 0x0")), 8000), was = await everyScreen(w, width); await flip(w, 1); await flip(w, 0);
    const now = await drawn(page, false), canvas = await steps(page), unsaved = namesOf(await everyScreen(w, width)); if (width === 390) await js(page, `[...document.querySelectorAll("iframe")].find(f => f.checkVisibility() && f.contentDocument?.querySelector("[data-lg-dyn-seg]"))?.scrollIntoView({ block: "start" })`); await picture(page, "tpl-steps-off").catch(() => {});
    await save(w); const all = await everyScreen(w, width, "visitor-steps-off");
    expect.soft(now, "names on the canvas before Save").toEqual([]); expect.soft(canvas.bars, "bars on the canvas").toEqual(canvasWas.bars); expect.soft(canvas.told, "told on the canvas").toEqual(canvasWas.told);
    expect.soft(unsaved, "the visitor before Save").toEqual(BOTH); expect.soft(namesOf(all), "names on the visitor's page after Save").toEqual(NONE);
    for (const n of Object.keys(was)) { expect.soft(all[n]!.bars, "bars of " + n).toEqual(was[n]!.bars); expect.soft(all[n]!.told, "told on " + n).toEqual(was[n]!.told); expect(was[n]!.bars.length, "bars are read").toBeGreaterThan(1); }
  }));
  it(`T344.2 line 3 ${width}: reloaded it stands off without names; on again and saved, the names are back in both`, T, () => world(width, async (w, page) => {
    await namedSteps(w, true); await again(w); await flip(w, 1); await off(w); const c = await again(w); expect(c.on, "‘Show label’ after the reload").toBe(0);
    const bare = [await drawn(page, false), namesOf(await everyScreen(w, width))]; await flip(w, 1); const at = await drawn(page, true); await save(w); const back = namesOf(await everyScreen(w, width)), sw = (await again(w)).on;
    expect.soft(at, "canvas, on again").toEqual(["Start", "Finish"]); expect.soft(back, "visitor, on again").toEqual(BOTH); expect.soft(sw, "switch, on again").toBe(1); expect(bare, "canvas and visitor after the reload").toEqual([[], NONE]);
  }));
  it(`T344.2 line 4 ${width}: the one centred name is hidden too and leaves no empty line`, T, () => world(width, async (w, page) => {
    await namedSteps(w, true, true); await again(w); const was = await everyScreen(w, width); await flip(w, 1); await off(w); const now = await drawn(page, false), all = await everyScreen(w, width);
    expect(namesOf(was), "the centred name before").toEqual({ Welcome: ["Start"], Details: ["Finish"] }); expect.soft(now, "the canvas").toEqual([]); expect.soft(namesOf(all), "the visitor").toEqual(NONE);
    for (const n of Object.keys(was)) { expect.soft(all[n]!.bars, "bars of " + n).toEqual(was[n]!.bars); expect.soft(all[n]!.told).toEqual(was[n]!.told); expect.soft(all[n]!.high, `height on ${n}: with the name ${was[n]!.high}, the bar alone ${was[n]!.barHigh}`).toBeLessThanOrEqual(was[n]!.barHigh + 1); }
  }));
}
it("T344.2 line 2 1280, once wrong: a refused Save keeps the press and stores nothing, the next Save stores it", T, () => world(1280, async (w, page) => {
  await namedSteps(w, true); await again(w); const was = labelStore(w); await flip(w, 0); w.answer = { to: /leadgen/, as: "400", times: 1 }; await save(w);
  expect.soft(await line(page), "the line").toMatch(UNDONE); expect.soft((await control(page, /^Show label$/, /switch/)).on, "the press stays").toBe(0);
  expect.soft(labelStore(w), "nothing is stored").toEqual(was); expect.soft(namesOf(await everyScreen(w, 1280)), "the visitor").toEqual(BOTH); w.answer = null; await save(w); expect(namesOf(await everyScreen(w, 1280)), "after the next Save").toEqual(NONE);
}));
it("T344.2 line 3 390, once wrong: a lost answer: after the next reading page and visitor show what is stored", T, () => world(390, async (w, page) => {
  await namedSteps(w, true); await again(w); await flip(w, 0); w.answer = { to: /leadgen/, as: "lost", times: 1 }; await save(w); const said = await line(page); w.answer = null;
  expect.soft(said, "the line").toMatch(UNDONE); expect.soft((await again(w)).on, "the switch after a reload").toBe(0); expect(namesOf(await everyScreen(w, 390)), "the visitor").toEqual(NONE);
}));
it("T344.2 line 3 1280, another style and back: ‘Thin bar’ shows and hides its label as before, Named steps stays off", T, () => world(1280, async (w, page) => {
  const style = async (s: RegExp) => { await go(w, "Layout Progress"); await openTab(page, "Style"); await progressStyle(w, s); };
  await style(/^Thin bar/); await flip(w, 1); await save(w); const labels = async () => { const v = await visitor(w, 1280, "Welcome"); const t = await js<string[]>(v.page, `[...document.querySelectorAll("[data-lg-progress-label]")].filter(e => e.checkVisibility() && e.textContent.trim()).map(e => e.textContent.trim())`); await v.page.close(); return t; };
  const on = await labels(); await flip(w, 0); await save(w); const none = await labels(); expect(on.length, "‘Thin bar’ with its label").toBe(1); expect(none, "‘Thin bar’ without").toEqual([]);
  await style(/^Named steps/); await flip(w, 1); await flip(w, 0); await save(w); await style(/^Thin bar/); await save(w); await style(/^Named steps/); await save(w); const c = await again(w);
  expect.soft(c.on, "the switch, back on Named steps").toBe(0); expect(namesOf(await everyScreen(w, 1280)), "names, back on Named steps").toEqual(NONE);
}));
// Settings › Progress leads to the same panel in Layout: the switch stands in one place.
it("T344.2 line 1 1280: the switch is told by its own words, not by those of the other styles", T, () => world(1280, async (w, page) => {
  await namedSteps(w, null); await again(w);
  const told = await js<string[]>(page, `[...document.querySelectorAll('[data-insp-control$="show-step-names"]')].filter(e => e.checkVisibility()).flatMap(e => [e, ...e.querySelectorAll("[aria-label],[title]")]).flatMap(e => [e.getAttribute("aria-label"), e.getAttribute("title")]).filter(Boolean)`);
  expect(told.length, "words are there").toBeGreaterThan(0); expect([...new Set(told)].join(" | ")).toBe("Show the names of the steps");
}));

for (const width of [1280, 390]) it(`T344.2 design ${width}: tpl-steps and tpl-look keep the rules; one name left on the visitor's page is seen`, T, () => world(width, async (w, page) => {
  await namedSteps(w, true); await again(w); const bad: string[] = [];
  for (const [name, tab] of [["tpl-steps", "Style"], ["tpl-look", "Look"]] as const) { await openTab(page, tab); await scan(page); await js(page, "T127.place()"); await page.mouse.move(2, 2);
    await js(page, "innerWidth > 900 || T127.place()?.scrollIntoView({ block: 'start' })"); await page.waitForTimeout(400); await picture(page, name);
    const region: Region = { root: "[data-t127=place]", content: "[data-t127-own], [data-t125=canvas], [data-insp-drawing]" };
    for (const f of await judge(page, region)) if (!/^box inside 6px x \d/.test(f.says) /* the approved colour box, as in T127 */ && !(width === 390 && /^ends \d+ px under the window/.test(f.says))) bad.push(`${name} ${f.rule}: ${f.says}`); }
  let red: string[] = [], clean: string[] = ["not read"]; await everyScreen(w, width, "", async p => { await js(p, `document.querySelectorAll("[data-lg-progress-label]").forEach(e => e.style.setProperty("display", "none", "important"))`); clean = (await steps(p)).names;
    await js(p, `document.querySelector("[data-lg-progress-label]").style.removeProperty("display"); document.querySelector("[data-lg-progress-label]").style.display = "block"`); red = (await steps(p)).names; });
  expect(clean, "all names hidden").toEqual([]); expect(red, "one name left").toEqual(["Start"]); noteFault(`T344.2 one name left on the visitor's page ${width}`, JSON.stringify(red)); expect(bad).toEqual([]);
}));
