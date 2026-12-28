// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T229.3 (S0:PIXEL-QUESTION): the question before the Facebook pixel of a funnel is changed or cleared. The store is read, never the page's word.
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { enter, get, js, openMenu, openSettings, put, saveOwn, startWorld, there, until, type World } from "./helpers/dyn-t133-page";
import { answer, browserWindows, noteWindows, openQuestion, question } from "./helpers/dyn-t229-question";
import { gone, line, settle } from "./helpers/dyn-t229-pieces";
import { design } from "./helpers/dyn-t229-design";
import { picture } from "./helpers/cms-design";
for (const [n, x] of Object.entries({ enter, get, js, openSettings, put, saveOwn, startWorld, there, until, answer, browserWindows, noteWindows, openQuestion, question, gone, line, settle, design, picture, openMenu })) if (typeof x !== "function") throw new Error(`dyn-t229-3-pixel: ${n} is ${typeof x}`);

const OLD = "123456789012345", NEW = "987654321098765", N = JSON.stringify, T = { timeout: 120_000 };
const USE = { title: `Use Facebook pixel ${NEW}?`, line: `Instead of ${OLD}.`, action: "Use" }, CLEAR = { title: `Clear Facebook pixel ${OLD}?`, action: "Clear" };
let w: World, wrong: string[], checks: string[];
afterEach(async () => { await w?.close(); });

/** The rows of the store that belong to this order, without the two fields every save moves. */
const quiet = (o: any, not: string[] = []) => Object.fromEntries(Object.entries(o).filter(([k]) => ![...not, "updated_at", "content_version"].includes(k)));
const store = () => ({ pixel: w.funnel("West").meta_pixel_id, headline: w.version("West").lander_headline, rest: N([quiet(w.funnel("West"), ["meta_pixel_id"]), quiet(w.version("West"), ["lander_headline"]), quiet(w.funnel("East")), quiet(w.version("East")), quiet(w.quoteRow())]) });
const say = (what: string, ok: unknown, saw: unknown) => { if (!ok) wrong.push(`${what}; saw ${N(saw)}`); };
async function begin(width: number) {
  wrong = []; checks = []; w = await startWorld(width, { set: true }); noteWindows(w.page);
  w.page.on("request", r => { if (/double-count-check/.test(r.url())) checks.push(r.method() + " " + new URL(r.url()).search + " " + (r.postData() ?? "")); });
  await enter(w); await openSettings(w); if (await get(w.page, "pixel") !== OLD) throw new Error("set-up: the box shows " + N(await get(w.page, "pixel")));
}
/** A step of the page under test: what fails in it is a finding, never the end of the case. */
const step = async (what: string, go: () => Promise<unknown>) => { try { const s = await go(); if (typeof s === "string" && s) wrong.push(what + ": " + s); } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 600)); } };
const photo = async (name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w.page.screenshot({ path: `${dir}/t229-3-${name}-${w.page.viewportSize()!.width}.png` }); } };
/** Picture, marks and planted faults of a screen that is open anyway. */
const drawn = (screen: string, o: any = {}) => step("design of " + screen, async () => { if (o.root) await js(w.page, "!!T133.settings()"); wrong.push(...(await design(w.page, screen, w.page.viewportSize()!.width, { tabs: true, ...o })).map(x => `design ${screen} ${x}`)); });
/** Save is pressed: the question stands with these words, and nothing was written before its answer. */
async function asks(name: string, o: any) {
  const was = w.store(); await saveOwn(w.page);
  for (const end = Date.now() + 5000; Date.now() < end && !browserWindows(w.page).length && !String(await openQuestion(w.page) ?? "");) await w.page.waitForTimeout(100);
  await settle(w.page); await photo(name); await step("the question", () => question(w.page, o));
  say("no write before the answer", w.writes.length === 0 && w.store() === was, w.writes);
}
/** After an answer: the writes have come to rest. */
async function rest(ok: () => boolean) { await until(w.page, ok, Boolean, 6000); await w.page.waitForTimeout(1200); await settle(w.page); }
async function reloaded(want: string) { await step("after a reload", async () => { await enter(w); await openSettings(w); const v = await get(w.page, "pixel"); return v === want ? "" : `the box shows ${N(v)}, not ${N(want)}`; }); }
function end(row: string) { const all = `${row}: ${N({ wrong, stored: { ...store(), rest: undefined }, writes: w.writes, checks, browser: browserWindows(w.page) })}`; process.stdout.write(all + "\n"); expect(wrong, all).toEqual([]); }

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`Pictures ${width}: screens-funnel and screens-actions`, T, async () => {
    w = await startWorld(width, { versions: true }); noteWindows(w.page); await enter(w); await picture(w.page, "screens-funnel"); await openMenu(w); await w.page.waitForTimeout(300); await picture(w.page, "screens-actions");
  });
  for (const how of ["Cancel", "Escape"] as const) it(`T229.3 row 1 ${how} ${width}: Hello alone is stored, the pixel stays`, T, async () => {
    await begin(width); const was = store(); if (how === "Cancel") await drawn("screens-settings-more", { root: "[data-t133=settings]", fits: false, names: ["East", "West", "Plain", "Amber", "Winter"] });
    await put(w.page, "headline", "Hello"); await put(w.page, "pixel", NEW);
    await asks("row1-" + how.toLowerCase(), USE); if (how === "Cancel") await drawn("screens-ask-pixel"); await step(how, () => answer(w.page, how)); await step("the window", () => gone(line(w.page, USE.title)));
    await rest(() => w.version("West").lander_headline === "Hello"); const now = store();
    say("one write", w.writes.length === 1, w.writes); say("Hello alone is stored", now.headline === "Hello" && now.pixel === OLD && now.rest === was.rest, { was, now });
    await photo(`row1-${how.toLowerCase()}-after`); await reloaded(OLD); say("the pixel after the reload", store().pixel === OLD, store().pixel); end(`T229.3 row 1 ${how} ${width}`);
  });
  it(`T229.3 row 2 Use ${width}: twice fast, one write, the new pixel`, T, async () => {
    await begin(width); const was = store(); await put(w.page, "pixel", NEW); await asks("row2-use", USE); await step("Use twice fast", () => answer(w.page, "twice"));
    await rest(() => w.funnel("West").meta_pixel_id === NEW); const now = store();
    say("one write", w.writes.length === 1, w.writes); say("the new pixel alone is stored", now.pixel === NEW && now.headline === was.headline && now.rest === was.rest, { was, now });
    await reloaded(NEW); end(`T229.3 row 2 Use ${width}`);
  });
  it(`T229.3 row 2 Clear ${width}: no line, then no pixel is stored`, T, async () => {
    await begin(width); const was = store(); await put(w.page, "pixel", ""); await asks("row2-clear", CLEAR); await step("Clear", () => answer(w.page, "action"));
    await rest(() => !w.funnel("West").meta_pixel_id); const now = store();
    say("one write", w.writes.length === 1, w.writes); say("no pixel is stored, nothing else changed", !now.pixel && now.headline === was.headline && now.rest === was.rest, { was, now });
    await reloaded(""); end(`T229.3 row 2 Clear ${width}`);
  });
  it(`T229.3 row 3 ${width}: a warning of the double-count check is one short line of ours`, T, async () => {
    await begin(width); let answered = 0; // registered last, so it answers before the world's own "no warnings"
    await w.page.route(/double-count-check/, r => { answered++; return r.fulfill({ json: { warnings: [{ source: "facebook_postback", dataset_id: NEW, message: "zebra" }] } }); });
    await put(w.page, "pixel", NEW); await asks("row3", { ...USE, line: "Facebook could count the same event twice.", lineColour: "#8A5A00" });
    if (!answered) throw new Error("set-up: the page never asked the double-count check, checks " + N(checks));
    const words = String(await js(w.page, "document.body.innerText")) + " " + browserWindows(w.page).join(" "), times = words.split("Facebook could count the same event twice.").length - 1;
    say("the line stands once", times === 1, times); say("no zebra", !/zebra/i.test(words), words.match(/.{0,80}zebra.{0,80}/gi)); say("no line of row 1", !words.includes(USE.line), USE.line);
    say("no write yet", w.writes.length === 0, w.writes); end(`T229.3 row 3 ${width}`);
  });
});
