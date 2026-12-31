// An emptied number box of the funnel's settings, on the VISITOR'S page (asked by P01, S0 24 December 07:21Z (3)). The older case,
// dyn-look-p05-emptied-number, reads what is stored; this one what is drawn: a number a look draws is typed and saved, the page
// shows it; emptied and saved, every visible element of the page is as before it was typed.
// The frame has only three number boxes that become a look, all of the sticky progress row; the page drew none of them (REQUESTS,
// file line 2230: look/roles/progress_row.ts named no "stuck" selector). What they have to draw is not written here: it
// is what the page draws for the same number in the old field. The frame's other numbers and the theme's stand in their old field.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { layoutElement } from "./helpers/funnel-layout-element";
import { openPlace } from "./helpers/quote-tabs";
import { openParents } from "./helpers/part-style";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj, type Where, type Width } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 180_000, QUOTE = "lgq_" + "61".padStart(26, "0");
const BAR = { style: "bar", position: "under_header", sticky: true };
/** The box of the sticky row, a number no default has, its name in the look and in the old field. */
const ROWS = [
  ["theme-progress/look/sticky-row-minimum-height", 93, "state.stuck.min_height", "row_height_px"],
  ["theme-progress/look/space-above-sticky-row", 29, "state.stuck.above", "row_margin_top_px"],
  ["theme-progress/look/sticky-row-vertical-padding", 23, "state.stuck.pad_y", "row_padding_px"],
] as const;
/** The box, a number no default has, the element of the page and its style that takes it, and the widths where it does. */
const NUMBERS = [
  ["frame", "theme-frame/background/content-area/width-on-desktop", 611, '[data-frame-region="section_slot"]', "width", [1280]],
  ["frame", "theme-frame/background/content-area/side-margin-on-phones", 37, '[data-frame-region="section_slot"]', "left", [390]],
  ["theme", "part-defaults/buttons/exact-sizes/height", 87, 'button[data-question-id="q_next"]', "min-height", [390, 1280]],
] as const;

/** Every visible element of the page with its place and all its computed style. */
const drawing = () => {
  const w = globalThis as any, all = [...w.document.querySelectorAll("#lg-funnel-root, #lg-funnel-root *")].filter((e: any) => e.getClientRects().length);
  return all.length ? all.map((e: any) => {
    const r = e.getBoundingClientRect(), style = w.getComputedStyle(e);
    return { name: `${e.tagName} ${e.getAttribute("class") ?? ""}`, at: [r.left, r.top, r.width, r.height].map(n => Math.round(n * 100) / 100).join(" "), style: [...style].map((p: any) => `${p}:${style.getPropertyValue(p)}`).join(";") };
  }) : null;
};
const read = ([selector, what]: readonly [string, string]) => {
  const w = globalThis as any, e = w.document.querySelector(selector);
  if (!e?.getClientRects().length) return null;
  const r = e.getBoundingClientRect();
  return what === "width" || what === "left" ? Math.round(r[what]) : Math.round(parseFloat(w.getComputedStyle(e).getPropertyValue(what)) || 0);
};
/** The progress row: its class, its sizes and where it stands. */
const rowOf = () => {
  const w = globalThis as any, e = w.document.querySelector('[data-frame-region="progress"]');
  if (!e?.getClientRects().length) return null;
  const r = e.getBoundingClientRect(), css = w.getComputedStyle(e), px = (name: string) => Math.round(parseFloat(css.getPropertyValue(name)) || 0);
  return { sticky: e.classList.contains("lg-frame-progress--sticky"), min: px("min-height"), above: px("margin-top"), pad: [px("padding-top"), px("padding-bottom")], height: Math.round(r.height), width: Math.round(r.width) };
};
type Drawing = NonNullable<ReturnType<typeof drawing>>;
/** What differs, short enough to read: the element and the first three of its values. */
const differs = (a: Drawing, b: Drawing) => a.length !== b.length ? [`${a.length} elements before, ${b.length} after`] : a.flatMap((e, i) => {
  const was = [e.at, ...e.style.split(";")], is = [b[i]!.at, ...b[i]!.style.split(";")], off = was.flatMap((v, n) => v === is[n] ? [] : [`${v} -> ${is[n]}`]);
  return off.length ? [`${e.name}: ${off.slice(0, 3).join(", ")}`] : [];
});

describe("a number of the funnel's settings on the visitor's page", () => {
  let both: Both;
  const funnel = () => both.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  beforeAll(async () => {
    both = await startBoth();
    both.editor.on("dialog", d => { d.accept().catch(() => {}); });
    await both.show([text("q_words", "Some words"), next()]);
  }, TIMEOUT);
  const store = (progress: Obj, looks?: Obj, more: Obj = {}) => both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ progress: { ...BAR, ...progress }, ...more }), JSON.stringify({ engine: "dyn", ...(looks && { looks }) }), FUNNEL);
  // The row's own sizes are drawn on a sticky progress row only. A case that stops halfway leaves nothing to the next one.
  beforeEach(() => { store({}); both.db.prepare("DELETE FROM leadgen_dyn_quote_settings").run(); });
  afterAll(async () => { await both?.stop(); });

  /** Types into the box in the real quote editor, presses Save; what the page says. */
  async function put(id: string, value: string): Promise<string> {
    const page = both.editor, screen = id.split("/")[0]!;
    await page.goto("about:blank");
    await page.goto(`https://editor.invalid/admin/leadgen/quotes/${QUOTE}/edit?funnel=${FUNNEL}`);
    // T125/T127 moved Page frame and Progress to Layout. Part defaults remain in Settings.
    const settings = screen === "part-defaults";
    if (settings) {
      await openPlace(page, "templates");
      await page.locator('[data-template-view="settings"]').click();
      await page.locator('[data-insp-screen="part-defaults"]').click();
    } else await layoutElement(page, screen === "theme-frame" ? "background" : "progress");
    const frame = screen === "theme-frame";
    const key = id.endsWith("/width-on-desktop") ? "section_slot.max_width_px" : "mobile.side_margin_px";
    const box = frame ? page.locator(`[data-tplbox-panel="background"] input[data-frame-key="${key}"]`)
      : page.locator(`[data-insp-control="${id}"] input[data-insp-input]`);
    if (settings) await page.locator('[data-insp-entry="part-defaults"] select[data-defaults-list]').selectOption({ label: "Buttons" });
    else if (!frame) await page.locator(`[data-insp-entry="${screen}"] [data-insp-tab-btn="Look"]`).click();
    await box.waitFor({ state: "attached" });
    await openParents(box);
    await box.waitFor();
    await expect.poll(() => box.isEnabled(), { timeout: 10_000, message: id + " can be typed into" }).toBe(true);
    await box.fill(value);
    await box.blur();
    const save = page.locator("#lg-variant-save");
    await expect.poll(async () => await save.isVisible() && await save.isEnabled(), { message: `${id} set to "${value}" can be saved` }).toBe(true);
    await save.click();
    const said = page.locator("#lg-quote-ok, #lg-quote-error").filter({ visible: true }).first();
    await said.waitFor();
    return (await said.innerText()).trim();
  }
  const pages = async () => { const seen = {} as Record<Width, Drawing>; for (const width of WIDTHS) seen[width] = await both.measure("page", width, drawing, undefined); return seen; };
  const drawn = async (selector: string, what: string) => { const seen = {} as Record<Width, number>; for (const width of WIDTHS) seen[width] = await both.measure("page", width, read, [selector, what] as const); return seen; };
  const number = (was: Record<Width, number>, px: number, at: readonly Width[]) => ({ ...was, ...Object.fromEntries(at.map(width => [width, px])) });

  async function typedAndEmptied(id: string, px: number, selector: string, what: string, at: readonly Width[]) {
    const before = await pages(), was = await drawn(selector, what);
    expect(Object.values(was), "no default is this number").not.toContain(px);
    expect(await put(id, String(px))).toBe("Saved.");
    const stored = funnel(), typed = await drawn(selector, what);
    expect(await put(id, "")).toBe("Saved.");
    const after = await pages();
    console.log("B2 drawn", id, JSON.stringify({ was, typed, now: await drawn(selector, what), elements: before[390].length, stored, left: funnel() }));
    for (const width of WIDTHS) expect(differs(before[width], after[width]), `${width}: what still differs`).toEqual([]);
    return { was, typed, stored };
  }
  it.each(NUMBERS)("%s, %s: typed it is drawn, emptied the page is as before, at 390 and 1280", async (_owner, id, px, selector, what, at) => {
    const { was, typed } = await typedAndEmptied(id, px, selector, what, at);
    expect(typed).toEqual(number(was, px, at));
  }, TIMEOUT);

  const rows = async (where: Where = "page") => { const seen = {} as Record<Width, NonNullable<ReturnType<typeof rowOf>>>; for (const width of WIDTHS) seen[width] = await both.measure(where, width, rowOf, undefined); return seen; };
  it.each(ROWS)("%s: saved as a look, and emptied it is gone from the page and the funnel", async (id, px, key) => {
    const start = funnel(), { stored } = await typedAndEmptied(id, px, '[data-frame-region="progress"]', "min-height", []);
    expect(JSON.parse(stored.theme_json).looks).toEqual({ progress_row: { [key]: px } });
    expect(JSON.parse(funnel().theme_json ?? "{}").looks ?? {}).toEqual({});
    expect(JSON.parse(funnel().frame_config_json)).toEqual(JSON.parse(start.frame_config_json));
  }, TIMEOUT);
  it.each(ROWS)("%s: typed and saved, the page draws the row as the old field did", async (id, px, _key, old) => {
    const was = await rows();
    store({ [old]: px });
    const wanted = await rows();
    store({});
    expect(await put(id, String(px))).toBe("Saved.");
    const typed = await rows();
    console.log("B3 row", id, JSON.stringify({ was, wanted, typed }));
    for (const width of WIDTHS) expect(wanted[width], "the old field draws it").not.toEqual(was[width]);
    expect(typed).toEqual(wanted);
  }, TIMEOUT);
  it.each(["canvas", "preview"] as const)("all three, %s of the section editor: the row as the page draws it for the old fields", async where => {
    // Preview draws the funnel's frame only for a header with something special in it (quotes-handlers.ts, customHeader); the arrow is such a thing.
    const arrow = { back: { style: "arrow_only" } };
    store(Object.fromEntries(ROWS.map(([, px, , old]) => [old, px])), undefined, arrow);
    const wanted = await rows(), before = await rows(where);
    store({}, { progress_row: Object.fromEntries(ROWS.map(([, px, key]) => [key, px])) }, arrow);
    const page = await rows(), editor = await rows(where);
    console.log("B3 editor", where, JSON.stringify({ wanted, before, page, editor }));
    // Preview doesn't draw the old fields either ("before" in the log): an older gap of its own, not asked for here.
    expect(editor).toEqual(wanted);
  }, TIMEOUT);

  // "Keep on top" None takes the row's class off while that screen is open (dynamic/l3/client/stick.ts, applyScreenFrame).
  it.each(WIDTHS)("a screen that keeps nothing on top draws none of the three, the next screen draws them again, %s", async width => {
    const bare = (await rows())[width];
    store(Object.fromEntries(ROWS.map(([, px, , old]) => [old, px])));
    const wanted = (await rows())[width];
    store({}, { progress_row: Object.fromEntries(ROWS.map(([, px, key]) => [key, px])) });
    expect((await call(both.db, "PUT", "/api/admin/leadgen/dyn/l12/flow?quote_id=61", { v: 1, screens: [{ section: SEC.a, keep_on_top: "none" }] })).status).toBe(200);
    const first = await both.measure("page", width, rowOf, undefined);
    await both.page.locator('[data-question-id="q_next"]:visible').click();
    await both.page.locator(`[data-lg-section-id="${SEC.b}"]`).waitFor();
    await both.page.waitForTimeout(800);
    const second = await both.page.evaluate(rowOf);
    console.log("B3 none", width, JSON.stringify({ bare, wanted, first, second }));
    expect(bare.sticky && wanted.min === 93, "sticky without the screen's setting, or this case says nothing").toBe(true);
    expect(first).toEqual({ ...bare, sticky: false });
    expect(second).toEqual(wanted);
  }, TIMEOUT);

  // The save tells the server which boxes a person emptied. Without that list the look stays: so the case above can go red.
  // The save names an emptied box twice: in the list "cleared", or as null in the frame (a setting stored as a look).
  it("without the list of emptied boxes the sticky row's height stays stored", async () => {
    const [[id, px, key]] = ROWS;
    let taken = 0;
    expect(await put(id, String(px))).toBe("Saved.");
    await both.editor.route("**/funnels/*/frame", async route => {
      const body = route.request().postDataJSON() as Obj | null;
      const text = JSON.stringify(body?.frame_config_json ?? {}, (_, v) => v === null ? undefined : v);
      if (!body?.cleared && text === JSON.stringify(body?.frame_config_json ?? {})) return route.fallback();
      delete body!.cleared; body!.frame_config_json = JSON.parse(text); taken++;
      await route.fallback({ postData: JSON.stringify(body) });
    });
    await put(id, "");
    await both.editor.unroute("**/funnels/*/frame");
    const left = JSON.parse(funnel().theme_json ?? "{}").looks;
    console.log("B2 counter", JSON.stringify({ taken, left, drawn: await rows() }));
    await put(id, "");
    expect(taken, "the save names the emptied box").toBe(1);
    expect(left).toEqual({ progress_row: { [key]: px } });
  }, TIMEOUT);

  // Not a look: the pinned button's three numbers stand in props.dyn.button_look and the older sheet draws them (data-lg-pin-sizing).
  it("the pinned button's side inset, bottom inset and maximum width: typed, saved, drawn", async () => {
    const PIN = { "side-inset-when-pinned": 43, "bottom-inset-when-pinned": 31, "maximum-pinned-width": 333 }, page = both.editor;
    await both.show([text("q_words", "Some words"), next("q_next", { stick: { to: "bottom" } })]);
    const at = () => {
      const w = globalThis as any, e = w.document.querySelector('button[data-question-id="q_next"]');
      if (!e?.getClientRects().length) return null;
      const r = e.getBoundingClientRect();
      const footer = e.closest("[data-lg-pin-footer]");
      if (!footer) return null;
      const parent = footer.parentElement, css = w.getComputedStyle(parent), sticky = w.getComputedStyle(footer);
      const pad = parseFloat(css.paddingLeft), start = parent.getBoundingClientRect().left + parent.clientLeft + pad;
      const room = parent.clientWidth - pad - parseFloat(css.paddingRight);
      return { width: r.width, left: r.left, room, start, position: sticky.position, bottom: sticky.bottom, below: w.innerHeight - r.bottom };
    };
    const seen = async (where: Where) => ({ 390: await both.measure(where, 390, at, undefined), 1280: await both.measure(where, 1280, at, undefined) });
    const was = await seen("page");
    await page.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
    const entry = page.locator('[data-insp-entry="part-button"]:visible').first();
    for (let i = 0; i < 20 && !await entry.count(); i++) {
      await page.locator('[data-outline-qid="q_next"] [data-outline-row]').first().evaluate((el: any) => el.click());
      await page.waitForTimeout(150);
    }
    await entry.locator('[data-insp-tab-btn="Style"]').first().evaluate((el: any) => el.click());
    for (const [name, px] of Object.entries(PIN)) {
      const box = page.locator(`[data-insp-control="part-button/style/${name}"] input[data-insp-input]`).first();
      await box.evaluate((el: any) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
      await box.fill(String(px));
      await box.blur();
    }
    const sent = page.waitForResponse(res => res.request().method() === "PATCH"), all = page.locator("[data-insp-save-all]");
    sent.catch(() => {});
    await page.locator("#lg-section-save").click();
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    expect((await sent).status()).toBe(200);
    // The clean Save reopens this part and tab. Finish that navigation
    // before measure() can navigate the same editor to Preview or Canvas.
    await page.waitForURL(url => url.pathname === `/admin/leadgen/sections/${SEC.a}/edit`
      && url.searchParams.get("q") === "q_next" && url.searchParams.get("tab") === "style");
    const drawnNow = await seen("page");
    console.log("B3 pinned", JSON.stringify({ was, page: drawnNow, preview: await seen("preview"), canvas: await seen("canvas"),
      stored: both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) }));
    for (const at of Object.values(drawnNow)) {
      expect(at).toMatchObject({ position: "sticky", bottom: "31px" });
      const expected = Math.min(333, at!.room - 2 * 43);
      expect(Math.abs(at!.width - expected)).toBeLessThan(1);
      expect(Math.abs(at!.left - at!.start - (at!.room - expected) / 2)).toBeLessThan(1);
      expect(at!.below).toBeGreaterThanOrEqual(30);
    }
  }, TIMEOUT);
});
