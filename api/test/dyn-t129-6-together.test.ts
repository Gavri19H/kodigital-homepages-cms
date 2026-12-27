// T129, from the code review: the link into the event plan, two Saves at a time, a lost answer and Cancel, the way to the funnel's pixel.
import { describe, expect, it } from "vitest";
import { clean, enter, hit, inWorld, isOpen, js, opened, press, proven, saveField, says, set, spoil, store, until, type World } from "./helpers/dyn-t129-page";
import { EDITOR } from "./helpers/t02-nothing-lost";
import type { Page } from "playwright";

const AREA = /^PUT .*\/connectors(\?|$)/, FIELD = /^(PUT|POST|PATCH) (?!.*\/vault\/)/, ENDINGS = /ending/i, PIXEL = "333000333000333";
const plan = (page: Page) => page.locator("[data-l11-moment]:visible").count();
const times = (w: World, t: string) => w.raw().split(t).length - 1;
/** The orange dot or its words, however it says them. */
const MARKS = `T129.q("*").filter(e => /unsaved/i.test(T129.own(e) + " " + (e.getAttribute("aria-label") || "") + " " + (e.getAttribute("title") || "")))`;
const unsaved = (page: Page) => js<number>(page, `${MARKS}.length`);
const asksToLeave = (page: Page) => js<boolean>(page, `!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`);
/** Pine with the endings @old.com, stored before the page is loaded again. */
const withOld = async (w: World) => { spoil(w, a => { a.connectors[0].web.test_address_pattern = "@old.com"; }); await enter(w); };

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it("T129 together 1 the link into the event plan opens it; Look pressed and reloaded stays Look", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    const link = `${EDITOR}/admin/leadgen/quotes/${w.quote}/edit?screen=scr-event-plan#tab=dyn-connectors`;
    await page.goto(link, { waitUntil: "domcontentloaded" }); expect(await until(page, () => plan(page), n => n > 0, 12_000), "the plan stands there").toBeGreaterThan(0);
    await press(page, "Look"); await until(page, () => plan(page), n => n === 0); await page.waitForTimeout(500);
    const read = async () => { await page.reload({ waitUntil: "domcontentloaded" }); const themes = () => js<number>(page, "T129.pressable(/^Themes$/).length"); await until(page, async () => await themes() + await plan(page), n => n > 0, 12_000); await page.waitForTimeout(800);
      return [...await themes() ? [] : ["Look isn't picked at " + page.url()], ...await plan(page) ? ["the event plan stands there"] : []]; };
    await proven(`T129 together 1 ${width}`, read, "the plan's address put back before the reload", () => js(page, `history.replaceState(history.state, "", ${JSON.stringify(link)})`));
  }));
});

describe("1280px, together", () => {
  it("T129 together 2 a field Save while the page's Save hangs: both are stored once, nothing stays unsaved", { timeout: 60_000 }, () => inWorld(1280, { have: ["Pine"] }, async (w, page) => {
    await withOld(w); await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); w.hold = AREA; expect(await store(page)).toBe(true);
    expect(await until(page, () => w.held.length, n => n > 0), "the page's Save hangs").toBe(1); w.hold = null; w.names = ["Spruce"]; if (!await isOpen(page)) await opened(w, "Spruce");
    await set(page, ENDINGS, "@new.com"); const pressed = saveField(page, ENDINGS).then(() => "", (e: Error) => e.message.slice(0, 300)); // its Save may wait for the first one
    await page.waitForTimeout(800); for (const h of w.held.splice(0)) h.go(); expect(await pressed).toBe(""); await until(page, () => w.raw(), t => t.includes("@new.com")); await until(page, () => unsaved(page), n => n === 0); await page.waitForTimeout(800);
    const read = async () => [...times(w, '"Spruce"') === 1 && times(w, "@new.com") === 1 && !times(w, "@old.com") && !times(w, '"Pine"') ? [] : ["stored: " + w.raw().slice(0, 500)], ...await unsaved(page) ? ["it still says unsaved: " + (await says(page)).join(" | ").slice(0, 400)] : []];
    await proven("T129 together 2", read, "the old endings back in the store", () => spoil(w, a => { a.connectors = JSON.parse(JSON.stringify(a.connectors).replace("@new.com", "@old.com")); }));
  }));
  it("T129 together 3 the field Save's answer lost, then Cancel: the page knows it, and its next Save sends and ends in Saved", { timeout: 60_000 }, () => inWorld(1280, { have: ["Pine"] }, async (w, page) => {
    await withOld(w); await opened(w, "Pine"); await set(page, ENDINGS, "@new.com"); w.answer = { to: FIELD, as: "lost", times: 1 }; await saveField(page, ENDINGS);
    await until(page, () => w.raw(), t => t.includes("@new.com")); expect([w.answer.times, times(w, "@new.com")], "stored, its answer lost").toEqual([0, 1]); await page.waitForTimeout(500); if (await isOpen(page)) await press(page, "Cancel", {}, "T129.box()"); await page.waitForTimeout(400);
    const read = async () => await unsaved(page) || await asksToLeave(page) ? [] : ["no dot and no question: " + (await says(page)).join(" | ").slice(0, 400)];
    await proven("T129 together 3", read, "the dot and the question taken away", () => js(page, `(() => { ${MARKS}.forEach(e => { e.setAttribute("data-t129-hid", ""); e.style.setProperty("display", "none", "important"); }); window.t129pd = Event.prototype.preventDefault; Event.prototype.preventDefault = function () { if (this.type !== "beforeunload") window.t129pd.call(this); }; window.t129rv = Object.getOwnPropertyDescriptor(Event.prototype, "returnValue"); Object.defineProperty(Event.prototype, "returnValue", { configurable: true, get: () => true, set() {} }); })()`));
    await js(page, `(() => { document.querySelectorAll("[data-t129-hid]").forEach(e => e.style.removeProperty("display")); Event.prototype.preventDefault = window.t129pd; Object.defineProperty(Event.prototype, "returnValue", window.t129rv); })()`);
    const before = w.writes.length; expect(await store(page), "Save can be pressed").toBe(true); const saved = () => js<number>(page, "T129.says().filter(t => /^saved\\.?$/i.test(t)).length"); await until(page, saved, n => n > 0, 8000); await until(page, () => unsaved(page), n => n === 0); // the dot's clock ticks every 300 ms
    clean("T129 together 3, the next Save", [...w.writes.length > before ? [] : ["it sends nothing"], ...await saved() ? [] : ["no Saved: " + (await says(page)).join(" | ").slice(0, 400)], ...await unsaved(page) ? ["still unsaved"] : []]);
  }));
  it("T129 together 4 Funnel pixel on Facebook leads to the screen where the funnel's pixel is set", { timeout: 60_000 }, () => inWorld(1280, { have: ["Fern"] }, async (w, page) => {
    w.kit.database.prepare("UPDATE leadgen_funnels SET meta_pixel_id = ? WHERE public_id = ?").run(PIXEL, w.funnel); await enter(w); await opened(w, "Fern");
    // The link stands under the name "Funnel pixel": the first thing around that name that holds one.
    await hit(page, `(() => { const n = T129.q("*", T129.box()).find(e => /^funnel pixel/i.test(T129.own(e))); for (let p = n; p && p !== T129.box().parentElement; p = p.parentElement) { if (p.matches("a, button")) return p; const l = T129.q("a, button", p); if (l.length) return l[0]; } return null; })()`, "Funnel pixel");
    // The board of the funnel, where its Settings (with the pixel) stand one press away; straight to the box is on S0's list.
    const there = () => js<number>(page, "T129.pressable(/^Settings$/).length && T129.pressable(/^Pages$/).length");
    const read = async () => { await until(page, there, n => n > 0, 8000); return [...await there() ? [] : ["the funnel's Settings aren't there: " + (await says(page)).join(" | ").slice(0, 500)], ...await js<boolean>(page, "!!T129.plus()") ? ["the list of connections stands there"] : []]; };
    await proven("T129 together 4", read, "back to the list", () => enter(w));
  }));
});
