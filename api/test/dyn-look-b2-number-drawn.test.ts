// An emptied number box of the funnel's settings, on the VISITOR'S page (asked by P01, S0 24 December 07:21Z (3)). The older case,
// dyn-look-p05-emptied-number, reads what is stored; this one what is drawn: a number a look draws is typed and saved, the page
// shows it; emptied and saved, every visible element of the page is as before it was typed.
// The frame has only three number boxes that become a look, all of the sticky progress row, and the page draws none of them (REQUESTS,
// file line 2230: look/roles/progress_row.ts names no "stuck" selector). That case is an expected failure: once the
// row is drawn it is reported red, then take ".fails" away. The frame's other numbers and the theme's stand in their old field.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj, type Width } from "./helpers/dyn-look-editor-page";

const TIMEOUT = 180_000, QUOTE = "lgq_" + "61".padStart(26, "0");
/** The box, a number no default has, the element of the page and its style that takes it, and the widths where it does. */
const ROW = ["theme-progress/look/sticky-row-minimum-height", 93, '[data-frame-region="progress"]', "min-height", [390, 1280]] as const;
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
    // The row's own height is drawn on a sticky progress row only.
    both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ progress: { style: "bar", position: "under_header", sticky: true } }), FUNNEL);
  }, TIMEOUT);
  afterAll(async () => { await both?.stop(); });

  /** Types into the box in the real quote editor, presses Save; what the page says. */
  async function put(id: string, value: string): Promise<string> {
    const page = both.editor, screen = id.split("/")[0]!, control = page.locator(`[data-insp-control="${id}"]`), box = control.locator("input[data-insp-input]");
    await page.goto("about:blank");
    await page.goto(`https://editor.invalid/admin/leadgen/quotes/${QUOTE}/edit?funnel=${FUNNEL}`);
    await page.locator(`[data-insp-screen="${screen}"]`).first().evaluate((el: any) => el.click());
    await box.waitFor({ state: "attached" });
    await expect.poll(async () => await box.isEnabled() && !/Loading/.test(await control.innerText()), { timeout: 10_000, message: id + " can be typed into" }).toBe(true);
    for (const tab of await page.locator(`[data-insp-entry="${screen}"] [data-insp-tab-btn]`).all()) {
      if (await box.isVisible()) break;
      await tab.evaluate((el: any) => el.click());
      await control.evaluate((el: any) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    }
    await box.fill(value);
    await box.blur();
    const save = page.locator("[data-insp-host-save]:visible").first();
    await expect.poll(async () => await save.isVisible() && await save.isEnabled(), { message: `${id} set to "${value}" can be saved` }).toBe(true);
    await save.click();
    const said = page.locator("[data-insp-host-status]:visible").first();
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

  it("the sticky row's height is saved as a look, and emptied it is gone from the page and the funnel", async () => {
    const start = funnel(), { stored } = await typedAndEmptied(...ROW);
    expect(JSON.parse(stored.theme_json).looks).toEqual({ progress_row: { "state.stuck.min_height": 93 } });
    expect(JSON.parse(funnel().theme_json ?? "{}").looks ?? {}).toEqual({});
    expect(JSON.parse(funnel().frame_config_json)).toEqual(JSON.parse(start.frame_config_json));
  }, TIMEOUT);
  // Beside it, so the case above stays a real check of the saves while the drawing is missing.
  it.fails("the sticky row's height is drawn (REQUESTS, file line 2230)", async () => {
    const [id, px, selector, what, at] = ROW, was = await drawn(selector, what);
    expect(await put(id, String(px))).toBe("Saved.");
    const typed = await drawn(selector, what);
    await put(id, "");
    expect(typed).toEqual(number(was, px, at));
  }, TIMEOUT);

  // The save tells the server which boxes a person emptied. Without that list the look stays: so the case above can go red.
  it("without the list of emptied boxes the sticky row's height stays stored", async () => {
    const [id, px] = ROW;
    let taken = 0;
    expect(await put(id, String(px))).toBe("Saved.");
    await both.editor.route("**/funnels/*/frame", async route => {
      const body = route.request().postDataJSON() as Obj | null;
      if (!body?.cleared) return route.fallback();
      delete body.cleared; taken++;
      await route.fallback({ postData: JSON.stringify(body) });
    });
    await put(id, "");
    await both.editor.unroute("**/funnels/*/frame");
    const left = JSON.parse(funnel().theme_json ?? "{}").looks;
    console.log("B2 counter", JSON.stringify({ taken, left, drawn: await drawn(ROW[2], ROW[3]) }));
    await put(id, "");
    expect(taken, "the save names the emptied box").toBe(1);
    expect(left).toEqual({ progress_row: { "state.stuck.min_height": px } });
  }, TIMEOUT);
});
