import { describe, expect, it } from "vitest";
import type { Route } from "playwright";
import { picture } from "./helpers/cms-design";
import { LINE, UNSURE, open, save, see, set, shown, startRig, tab, words, type Rig, type Site } from "./helpers/dyn-t234-rig";
import { arrive, brief, draft, kept, lose, told, type Kept, type Late } from "./helpers/dyn-t246-steps";
import { byName, check, dot, gone, line, lineCount, notWhole, settle, stands, toTop } from "./helpers/dyn-t252-pieces";
import { design, messages } from "./helpers/dyn-t252-design";

const places = {
  a: "West's switch-on never arrives",
  b: "West's switch-on is stored but its answer breaks off",
  c: "Draft already marked with East stored Off",
  d: "West switched back off without saving",
  e: "East's address is stored but its answer breaks off",
};
type Place = keyof typeof places;
const siteOf = (place: Place): Site => place === "e" ? "East" : "West";
const addressOf = (place: Place) => place === "e" ? "next" : "west1";
const store = (r: Rig) => ({ East: kept(r, "East"), West: kept(r, "West") });
function expected(place: Place, on = false): Record<Site, Kept> {
  return {
    East: { on: on && place === "e", address: place === "e" ? "next" : "join", settings: { ga4_measurement_id: "G-OLD" } },
    West: { on: on && place !== "e", address: place === "b" || on && place !== "e" ? "west1" : "", settings: {} },
  };
}
function compare(what: string, actual: unknown, want: unknown) {
  expect.soft(actual, `${what} — saw ${JSON.stringify(actual)}, wanted ${JSON.stringify(want)}`).toEqual(want);
}
const report = (phase: string, value: unknown) => process.stdout.write(`\n[T252 ${phase}] ${JSON.stringify(value)}\n`);

async function marked(r: Rig, want: boolean) {
  const p = r.page;
  const chip = await byName(p.locator('[aria-label="Funnel status"]').filter({ visible: true }), "Draft", 'button, [role=radio]');
  const state = await chip.evaluate((e: any) => ({
    colour: (globalThis as any).getComputedStyle(e).backgroundColor, pressed: e.getAttribute("aria-pressed"), checked: e.getAttribute("aria-checked"),
  }));
  compare(`Draft ${want ? "marked" : "unmarked"} ${JSON.stringify(state)}`, state.colour === "rgb(27, 58, 92)", want);
}
async function prepare(r: Rig, place: Place): Promise<Late | undefined> {
  const { page } = r, site = siteOf(place);
  if (place === "c") {
    await page.waitForTimeout(1100);
    await r.send("East", { on: false });
    await r.reload();
    check(await tab(page, "Status"), "Status before the lost Save", await words(page));
    await marked(r, true);
  }
  if (place === "b" || place === "e") {
    await set(page, site, { on: true, address: addressOf(place) });
    await r.cutNext();
    const sent = await save(r, site, { cut: true, once: true });
    const cut = await r.wasCut();
    check(cut && sent.length === 1 && sent[0]!.status === 200, "one stored Save with answer cut", { cut, sent: brief(sent) });
    compare("before Draft, stored despite cut", kept(r, site), expected(place, true)[site]);
    return;
  }
  const late = await lose(r, site, "west1");
  if (place === "d") await set(page, site, { on: false });
  return late;
}

async function pressDraft(r: Rig, place: Place, retry = false) {
  const from = r.w.asked.length, sent = await draft(r), asked = r.w.asked.slice(from);
  await settle(r.page);
  report(retry ? "Draft again" : "Draft", { asked, sent: brief(sent), stored: store(r) });
  const names = ["East", "West"].filter(name => name !== (place === "c" ? "East" : place === "e" ? "West" : ""));
  compare(`sites named in ${JSON.stringify(asked)}`,
    asked.map(question => ["East", "West"].filter(name => new RegExp("\\b" + name + "\\b").test(question))), [names]);
  return sent;
}

async function after(r: Rig, place: Place, phase: string, pic?: string) {
  const { page } = r, site = siteOf(place);
  compare(phase + " storage", store(r), expected(place));
  if (phase === "after LATE") check(await tab(page, "Status"), "Status after LATE", await words(page));
  await marked(r, true);
  compare(phase + " Status messages", await line(page, UNSURE).count() + await line(page, LINE).count(), 0);
  if (pic === "row1-a" && phase === "after Draft") await picture(page, "launch-status");
  const said = await told(r, site), fields = await shown(page, site);
  compare(phase + " " + site, said, { head: "Off", LINE: 0, UNSURE: 0 });
  compare(phase + " no red line", await see(page, "T234.red()"), []);
  compare(phase + " switch and boxes", fields, { on: false, address: addressOf(place), id: site === "East" ? "G-OLD" : "" });
  const dirty = place !== "b" && place !== "e";
  if (dirty) compare(phase + " unsaved west1", await dot(page, true), "");
  await toTop(page.locator('[data-panel="activation"]:visible'));
  if (pic) await picture(page, pic + (phase === "after LATE" ? "-late" : "-draft"));
  const other = site === "East" ? "West" : "East";
  compare(phase + " " + other, await told(r, other), { head: "Off", LINE: 0, UNSURE: 0 });
}

async function finish(r: Rig, place: Place, pic?: string, late?: Late) {
  await after(r, place, "after Draft", pic);
  if (late) {
    await r.page.waitForTimeout(1100);
    report("LATE", { answer: await arrive(r, late), stored: store(r) });
    await after(r, place, "after LATE", pic);
  }
  await lastSave(r, place, pic);
}

async function lastSave(r: Rig, place: Place, pic?: string) {
  const { page } = r, site = siteOf(place);
  // No reload and no retyping. Even an unsaved address must survive Draft.
  await set(page, site, { on: true });
  const last = await save(r, site, { once: true });
  const result = await told(r, site);
  report("last SAVE", { last: brief(last), stored: store(r), result });
  compare("last SAVE accepted " + JSON.stringify(brief(last)), last.every(s => s.status >= 200 && s.status < 300), true);
  compare("last SAVE stores only the chosen site On", store(r), expected(place, true));
  compare("last SAVE clears errors", result, { head: "On", LINE: 0, UNSURE: 0 });
  compare("last SAVE no refusal", await see(page, "T234.red()"), []);
  if (pic) await picture(page, pic + "-save");
}

/** Surely stored Off. West after its lost Save is unsure: named by the caller, never counted. */
const sureOff = (r: Rig, unsure = "") => (["East", "West"] as const).filter(s => s !== unsure && !r.stored(s).on);
async function firstDraftLost(r: Rig) {
  const { page } = r;
  r.loseNext();
  const sent = await pressDraft(r, "a");
  check(sent[0]?.status === -1, "first Draft request never arrived", brief(sent));
  await marked(r, false);
  compare("UNSURE on Status", await stands(line(page, UNSURE)), "");
  await messages(page, "launch-status-unsure");
  await open(page, "East");
  await open(page, "West");
  compare("both rows open", await see(page, '["East","West"].map(s => !!T234.button(s, "Save"))'), [true, true]);
  compare("UNSURE above tabs and in West", (await told(r, "West")).UNSURE, 2);
  await messages(page, "launch-site-fullest");
  await design(page, "launch-site-fullest", sureOff(r, "West"), true);
}

const readErrors = {
  a: "Could not read the live sites. Try again.",
  c: "Reload to see which sites are live.",
};
type ReadPlace = keyof typeof readErrors;

async function noBrowserWords(r: Rig, phase: string) {
  const visible = await r.page.locator("body").innerText();
  compare(phase + " browser words", visible.split("\n").filter(s => /Failed to fetch|NetworkError|AbortError|JSON/i.test(s)), []);
}

async function failedReading(r: Rig, place: ReadPlace, width: number) {
  const { page, w } = r, before = w.asked.length;
  const activation = (url: URL) => url.pathname.endsWith("/activation");
  let started = 0;
  const held: Route[] = [];
  const intercept = async (route: Route) => {
    if (started || w.asked.length === before || route.request().method() !== "GET") return route.fallback();
    started = Date.now();
    if (place === "c") return route.abort();
    // Keep the request unanswered until the page times out on its own.
    held.push(route);
  };
  await page.route(activation, intercept);
  try {
    await pressDraft(r, place);
    const message = line(page, readErrors[place]);
    const reason = await stands(message, Math.max(0, (started || Date.now()) + 20_000 - Date.now()));
    await toTop(page.locator('[data-panel="activation"]:visible'));
    await picture(page, place === "a" ? "launch-status-unread" : "launch-status-reload");
    await noBrowserWords(r, "Status after failed reading");
    const wanted = expected(place);
    compare("after failed reading", store(r), { ...wanted, East: { ...wanted.East, on: place === "a" } });
    await marked(r, place === "c");
    check(started, "GET /activation after confirming Draft", { asked: w.asked.slice(before), stored: store(r) });
    check(!reason, readErrors[place] + " once on Status within 20 seconds", reason);
    compare("whole, uncovered " + readErrors[place], await notWhole(message), "");
    if (width === 1280) compare("one line on Status", await lineCount(message), 1);
    const box = await message.boundingBox(), tabs = await line(page, "Launch").boundingBox();
    check(box && tabs && box.y + box.height <= tabs.y + 1, "reading error above the tabs", { box, tabs });
  } finally {
    await page.unroute(activation, intercept);
    for (const route of held) await route.abort();
  }
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const place of Object.keys(places) as Place[]) it(`T252.1 row 1 place ${place} ${width} ${places[place]}`, async () => {
    const r = await startRig(width);
    try {
      const late = await prepare(r, place);
      await pressDraft(r, place);
      await finish(r, place, "row1-" + place, late);
    } finally { await r.close(); }
  }, 90_000);

  it(`T252.1 row 2 ${width} first Draft lost, Draft again, then LATE and SAVE`, async () => {
    const r = await startRig(width);
    try {
      const late = await prepare(r, "a");
      await firstDraftLost(r);
      await pressDraft(r, "a", true);
      await finish(r, "a", "row2", late);
    } finally { await r.close(); }
  }, 120_000);

  for (const place of ["a", "c"] as const) it(`T252.1 row 3 place ${place} ${width} live sites read ${place === "a" ? "unanswered" : "cut off"}`, async () => {
    const r = await startRig(width), p = r.page;
    try {
      const late = await prepare(r, place);
      check(late, "West Save lost", store(r));
      await failedReading(r, place, width);
      if (place === "a") {
        const from = r.w.asked.length;
        await draft(r);
        const asked = r.w.asked.slice(from);
        compare("retry names East alone " + JSON.stringify(asked), asked.map(q => q.match(/\b(East|West)\b/g)), [["East"]]);
        compare("reading error cleared on retry", await gone(line(p, readErrors.a)), "");
        await noBrowserWords(r, "Draft retry");
        await finish(r, place, undefined, late);
      } else {
        const west = await told(r, "West");
        compare("West after interrupted read", west, { head: "Off", LINE: 0, UNSURE: 0 });
        compare("West switch", (await shown(p, "West"))?.on, false);
        await noBrowserWords(r, "West after interrupted read");
        // West is open here. The page-wide alert above Launch is outside this panel.
        const panel = p.locator('[data-panel="activation"]:visible');
        const red = await panel.locator("*").evaluateAll((elements: any[]) => elements.filter(e =>
          e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.innerText?.trim() &&
          !e.closest("button") && (e.matches('[role=alert]') ||
            (globalThis as any).getComputedStyle(e).color === "rgb(192, 57, 43)")).map(e => e.innerText));
        compare("no refusal in West", red, []);
        await lastSave(r, place);
      }
      compare("reading error gone after Save", await gone(line(p, readErrors[place])), "");
      await noBrowserWords(r, "last SAVE");
    } finally { await r.close(); }
  }, 60_000);

  it(`T252.1 row 1 Design launch-site ${width} West before and after Draft`, async () => {
    const r = await startRig(width), p = r.page;
    try {
      await open(p, "West");
      await design(p, "launch-site-empty", sureOff(r));
      await set(p, "West", { on: true, address: "west1" });
      compare("typed west1", await dot(p, true), "");
      await design(p, "launch-site-typed", sureOff(r));
      await lose(r, "West", "west1");
      await design(p, "launch-site-lost", sureOff(r, "West"));
      await draft(r);
      await open(p, "West");
      await design(p, "launch-site", sureOff(r));
      await set(p, "West", { on: true });
      await save(r, "West", { once: true });
      await open(p, "West");
      await design(p, "launch-site-saved", sureOff(r));
    } finally { await r.close(); }
  }, 120_000);

  it(`T252.1 row 1 place e launch-review ${width} before Publish anyway`, async () => {
    const r = await startRig(width), p = r.page;
    try {
      await set(p, "East", { address: "next" });
      check(await see(p, 'T234.mark(T234.button("East", "Save"), "save")'), "East Save", await words(p));
      await p.locator("[data-t234-save]").click();
      await line(p, "Publish anyway").first().waitFor({ timeout: 6000 });
      await settle(p);
      await picture(p, "launch-review");
    } finally { await r.close(); }
  }, 60_000);
});
