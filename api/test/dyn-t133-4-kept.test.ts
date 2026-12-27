// T133: every setting reachable before is reachable after. The table is INVENTORY.md; compared is the stored field, never a row's id.
import { afterEach, describe, expect, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { asked, clean, enter, get, js, openName, openSettings, press, put, saveOwn, saveTop, startWorld, there, until, type Field, type Obj, type World } from "./helpers/dyn-t133-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 240_000 }, S = "T133.settings()", N = "T133.name()";
interface Kept { f: Field; to: string | boolean; is: (v: World) => unknown; want: unknown; of: "version" | "funnel" | "quote"; column: string }
const V = (k: string) => (v: World) => v.version("West")[k], F = (k: string) => (v: World) => v.funnel("West")[k], Q = (k: string) => (v: World) => v.quoteRow()[k];
const KEPT: Kept[] = [
  { f: "headline", to: "Hello", is: V("lander_headline"), want: "Hello", of: "version", column: "lander_headline" }, { f: "sub", to: "Good to see you", is: V("lander_subheadline"), want: "Good to see you", of: "version", column: "lander_subheadline" },
  { f: "shown", to: true, is: V("lander_enabled"), want: 1, of: "version", column: "lander_enabled" }, { f: "popup", to: true, is: v => !!JSON.parse(v.version("West").lander_cta_json ?? "{}").dynamic_popup, want: true, of: "version", column: "lander_cta_json" },
  { f: "auction", to: "Plain", is: v => v.kit.database.prepare("SELECT auction_name AS n FROM leadgen_auctions WHERE id = ?").get(v.version("West").auction_id)?.n, want: "Plain", of: "version", column: "auction_id" },
  { f: "bots", to: true, is: F("bot_check"), want: 1, of: "funnel", column: "bot_check" }, { f: "earlier", to: true, is: F("show_prior_answers"), want: 1, of: "funnel", column: "show_prior_answers" },
  { f: "pixel", to: "123456789012345", is: F("meta_pixel_id"), want: "123456789012345", of: "funnel", column: "meta_pixel_id" },
];
const quiet = (o: Obj, not: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => ![...not, "updated_at", "content_version"].includes(k)));

for (const width of [1280, 390]) describe(`T133 kept ${width}px`, () => {
  it(`T133.2 kept ${width} every setting of Settings stores the same field, alone, and stands there after a reload`, T, async () => {
    w = await startWorld(width); const page = w.page, wrong: string[] = [], east = () => JSON.stringify([w.version("East"), quiet(w.funnel("East"), [])]), was = east();
    for (const k of KEPT) try {
      await enter(w); await openSettings(w); const v = w.version("West"), f = w.funnel("West"), n = w.asked.length; await put(page, k.f, k.to); await saveOwn(page); if (k.f === "pixel") await asked(w, true, n);
      await until(page, () => k.is(w), x => x === k.want, 6000); await page.waitForTimeout(300); if (k.is(w) !== k.want) { wrong.push(`${k.f}: ${k.column} is ${JSON.stringify(k.is(w))}, want ${JSON.stringify(k.want)}; sent ${JSON.stringify(w.writes.at(-1)?.body)}`); continue; }
      if (JSON.stringify([quiet(w.version("West"), [k.column]), quiet(w.funnel("West"), [k.column])]) !== JSON.stringify([quiet(v, [k.column]), quiet(f, [k.column])])) wrong.push(`${k.f}: something else of West changed too: ${JSON.stringify([w.version("West"), w.funnel("West")])}`);
      await enter(w); await openSettings(w); const now = await get(page, k.f); if (typeof k.to === "string" ? !String(now).includes(k.to) : now !== k.to) wrong.push(`${k.f}: after a reload it shows ${JSON.stringify(now)}`);
    } catch (e) { wrong.push(`${k.f}: ${(e as Error).message.slice(0, 400)}`); }
    if (east() !== was) wrong.push("East changed"); clean("Settings", wrong);
  });
  it(`T133.2 kept ${width} Base visual design: the list holds today's design, another one is stored where there is one`, T, async () => {
    w = await startWorld(width); await enter(w); await openSettings(w); const page = w.page, was = w.version("West").funnel_design_id, all = await js<{ v: string; t: string; on: boolean }[]>(page, `[...T133.field(/^Base visual design$/i, ${S}).options].map(o => ({ v: o.value, t: o.text.trim(), on: o.selected }))`), next = all.find(o => o.v && !o.on && o.v !== was);
    // Today the CMS holds one design only: it must be named in the list, picked, and a Save of something else must not change what is stored.
    expect(all.filter(o => o.on).map(o => o.t)).toEqual(["Default Funnel Design"]); if (next) await put(page, "design", next.t); else await put(page, "headline", "Hello"); await saveOwn(page); await until(page, () => w.writes.length, n => n > 0); await page.waitForTimeout(800); expect(w.version("West").funnel_design_id).toBe(next ? next.v : was);
  });
  it(`T133.2 kept ${width} Picture from the Library is stored, also after Settings was opened twice`, T, async () => {
    w = await startWorld(width); const page = w.page; await enter(w); await openSettings(w); await press(page, /^Cancel$/, S); await enter(w); await openSettings(w); await press(page, /^Library$/);
    const picks = `T133.q("img, [role=option], button").filter(e => /hero/.test(e.src || T133.spoken(e) || e.innerHTML)).filter(e => !${S}?.contains(e) || e.closest("dialog, [role=dialog]"))`; if (!await until(page, () => js<number>(page, picks + ".length"), n => n > 0, 6000)) throw new Error("the library shows no picture hero.webp; there stands: " + await there(page));
    await js(page, `T133.hit(${picks}[0])`); await picture(page, "look-library").catch(() => {}); await page.locator("[data-t133-hit]").first().click({ timeout: 4000 }); await page.waitForTimeout(1200); await picture(page, "look-picked").catch(() => {}); if (await js<number>(page, "T133.press(/^(Use( this| picture| image)?|Select|Choose|Insert)$/).length")) await press(page, /^(Use( this| picture| image)?|Select|Choose|Insert)$/);
    const after = await there(page); await saveOwn(page).catch(e => { throw new Error("after the pick no Save: " + (e as Error).message.slice(0, 200) + "; there stands: " + after); }); await until(page, () => String(w.version("West").lander_hero_media_url), u => /hero/.test(u), 6000); expect(String(w.version("West").lander_hero_media_url), `sent ${JSON.stringify(w.writes)}; after the pick stood there: ${after}`).toMatch(/hero/);
  });
  it(`T133.2 kept ${width} the Facebook pixel ID asks before it is changed or emptied; no answer Yes, nothing stored`, T, async () => {
    w = await startWorld(width); const page = w.page, id = "123456789012345"; await enter(w);
    const change = async (v: string, yes: boolean) => { await openSettings(w); w.accept = yes; const n = w.asked.length; await put(page, "pixel", v); await saveOwn(page); const t = await asked(w, yes, n); await page.waitForTimeout(700); return t; };
    expect(await change(id, false), "the question before a new ID").toMatch(new RegExp("pixel.*" + id, "i")); expect([w.funnel("West").meta_pixel_id, w.writes.length], "Cancel stores nothing").toEqual([null, 0]);
    await enter(w); await change(id, true); await until(page, () => w.funnel("West").meta_pixel_id, x => x === id); expect(w.funnel("West").meta_pixel_id).toBe(id);
    await enter(w); expect(await change("", false), "the question before it is emptied").toMatch(/clear.*pixel/i); expect(w.funnel("West").meta_pixel_id).toBe(id);
    await enter(w); await change("", true); await until(page, () => w.funnel("West").meta_pixel_id || "", x => x === ""); expect(w.funnel("West").meta_pixel_id || "").toBe(""); expect(w.funnel("East").meta_pixel_id).toBeNull();
  });
  it(`T133.2 kept ${width} Cancel puts the stored values back`, T, async () => {
    w = await startWorld(width, { set: true }); const page = w.page; await enter(w); await openSettings(w); await put(page, "headline", "Typed"); await put(page, "auction", "Plain"); await press(page, /^Cancel$/, S); await page.waitForTimeout(400);
    if (!await js<boolean>(page, `!!${S}`)) await openSettings(w); expect(await get(page, "headline")).toBe("Good morning"); expect(await get(page, "auction")).not.toMatch(/Plain/); expect(w.writes).toEqual([]);
  });
  it(`T133.2 kept ${width} Name, Activity, a new Activity and each vertical store the quote's own fields`, T, async () => {
    w = await startWorld(width); const page = w.page, old = w.quoteRow(), stored = async (what: string, is: (v: World) => unknown, want: unknown) => { await saveTop(page); await until(page, () => JSON.stringify(is(w)), x => x === JSON.stringify(want), 6000); expect(is(w), what + "; there stands: " + (await there(page)).slice(0, 300)).toEqual(want); };
    await openName(w); await put(page, "name", "Summer", N); await stored("quote_name", Q("quote_name"), "Summer");
    await openName(w); const sw = `T133.sw(/^Boat$/, ${N})`; await js(page, `T133.hit(T133.seen(${sw}) ? ${sw} : [...${sw}.labels].find(T133.seen))`); await page.locator("[data-t133-hit]").first().click(); await stored("verticals_json", v => JSON.parse(v.quoteRow().verticals_json).sort(), ["Boat", "Home"]);
    await openName(w); await put(page, "activity", "Leisure", N); await stored("activity", Q("activity"), "Leisure"); await openName(w); expect(await get(page, "activity", N)).toBe("Leisure");
    await put(page, "activity", "New activity", N); await page.waitForTimeout(300); await js(page, `T133.hit(T133.q("input:not([type=checkbox])", ${N}).find(e => T133.after(T133.at("Activity", ${N})[0], e) && !/^lgq_/.test(e.value)))`); await page.locator("[data-t133-hit]").first().fill("Garden"); await stored("a new activity", Q("activity"), "Garden");
    expect(JSON.stringify(quiet(w.quoteRow(), ["quote_name", "activity", "verticals_json"]))).toBe(JSON.stringify(quiet(old, ["quote_name", "activity", "verticals_json"])));
  });
});
