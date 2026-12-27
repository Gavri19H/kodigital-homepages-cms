// Every number box on a part's own screens (REQUESTS 3214, 3217). 47 of them had no switch for an emptied value, so the
// old number stayed. The rule now stands once, in the inspector's reader (engine.ts inputValue) and writer (binder.ts):
// an emptied number box takes the stored number away. Each box by name in the real editor: type, save, empty, save, reload.
import { isDeepStrictEqual } from "node:util";
import "../src/admin/router";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 900_000;
/** Lists to pick from (Rating, Stars) are no box a person can empty. */
const LISTS = new Set(CATALOGUE.flatMap(e => e.controls).filter(c => c.t === "select").map(c => c.id));
const BOXES = SPEC_FILES.flatMap(file => Object.entries(file.bindings)).flatMap(([id, b]) =>
  id.startsWith("part-") && !id.startsWith("part-defaults/") && !LISTS.has(id) && b.kind === "scalar" && b.number && !b.valueMap ? [{ id, entry: id.split("/")[0]!, number: b.number, shown: b.absentOption }] : []);
/** The page needs these numbers: the server's sentence when they are emptied. */
const FILL = "Fill time must be between 0.2 and 60 seconds.";
const NEEDED: Record<string, string> = {
  "part-ring-loader/animation/takes": FILL, "part-line-chart/animation/takes": FILL, "part-scale/animation/takes": FILL, "part-bars-chart/animation/all-bars-take": FILL,
  "part-line-chart/content/points-on-the-line": "The line needs a whole number of points between 2 and 12.",
};
/** A number the server takes only from its own list. */
const FROM_LIST: Record<string, number> = { "part-slides/animation/wait-before-the-first-slide": 0.4 };
/** The choice a box waits for. */
const FIRST: Record<string, (part: Obj) => void> = {
  "part-cycle/animation/gap-between-words": part => { part.props.cycle.reveal = "one_by_one"; },
  "part-slides/animation/wait-before-the-first-slide": part => { delete part.props.dyn.show_as.peek; },
  // Cars as buttons: a list to open has no gap between answers.
  "part-car/animation/gap-between-answers": part => {
    part.type = "ButtonAnswerGroup"; part.props.vehicle_featured_makes = [448]; delete part.props.dyn.field_appearance;
  },
};
const leaves = (v: unknown, at = ""): [string, unknown][] => v === null || typeof v !== "object" ? [[at, v]] :
  Object.entries(v).flatMap(([k, x]) => leaves(x, at ? `${at}.${k}` : k));
const changed = (a: Obj, b: Obj) => {
  const was = new Map(leaves(a)), is = new Map(leaves(b));
  return Object.fromEntries([...new Set([...was.keys(), ...is.keys()])].filter(k => was.get(k) !== is.get(k)).map(k => [k, [was.get(k), is.get(k)]]));
};

/** What the visitor's page and Play are made of, for a page with this part alone. */
const drawn = async (part: Obj) => { const d = await drawFourPlaces(lookFixture({ parts: [part as never] }), 390); return { page: d.page, play: d.play }; };
/** The part without the values at these places ("part.props.fill.seconds"). */
function without(part: Obj, places: string[]): Obj {
  const out = structuredClone(part);
  for (const at of places) {
    const keys = at.split(".").slice(1), last = keys.pop()!;
    const parent = keys.reduce<Obj | undefined>((o, k) => o?.[k], out);
    if (parent) delete parent[last];
  }
  return out;
}

describe.skipIf(!hasSqlite)("an emptied number box on a part's screen", () => {
  let editor: Editor;
  /** What stands in the database before any case: the content of every section, the funnel's own theme, its saved theme. */
  let sections: Obj[], theme: Obj, saved: Obj;
  const savedTheme = async () => { const { updated_at: _at, ...theme } = JSON.parse((await editor.call("GET", `/themes/${editor.ids.theme}`)).text).item as Obj; return theme; };
  beforeAll(async () => {
    editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); });
    sections = editor.db.prepare("SELECT public_id, content_json FROM leadgen_sections").all() as Obj[];
    theme = editor.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(editor.ids.funnel) as Obj;
    saved = await savedTheme();
  }, TIMEOUT);
  /** Every case starts from that, whichever cases ran before it: the full test run cuts this file (scripts/ci/test-pieces.json). */
  beforeEach(async () => {
    for (const s of sections) editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(s.content_json, s.public_id);
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(theme.theme_json, editor.ids.funnel);
    // The numbers of the message and of the pop-up stand in the saved theme.
    if (!isDeepStrictEqual(await savedTheme(), saved)) await editor.call("PATCH", `/themes/${editor.ids.theme}`, saved);
    expect(await savedTheme(), "the saved theme is as before").toEqual(saved);
  });
  afterAll(async () => { await editor?.stop(); });
  /** The part, and the theme values its screen can write: the funnel's own and those of its saved theme. */
  async function stored(entry: string): Promise<Obj> {
    return { part: editor.part(entry), saved: await savedTheme(),
      own: JSON.parse((editor.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(editor.ids.funnel) as Obj).theme_json) };
  }
  const box = (id: string) => editor.page.locator(`[data-insp-control="${id}"] input[data-insp-input]`).first();
  /** Opens the part's screen afresh and shows the box: its tab, its folds, and a box that waits for another choice. */
  async function shows(id: string, entry: string): Promise<string> {
    await editor.open(entry, 1280);
    await box(id).waitFor({ state: "attached" });
    return box(id).inputValue();
  }
  async function put(id: string, value: string): Promise<void> {
    await box(id).evaluate((el: any, v) => { el.value = v; for (const type of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true })); }, value);
    await editor.save();
  }

  it("knows them", () => { expect(BOXES.filter(b => b.shown !== "").length).toBe(47); }); // 46 and Bars, All bars take

  it.each(BOXES.filter(b => b.shown !== "").map(b => [b.id, b] as const))("%s", { timeout: TIMEOUT }, async (id, { entry, number, shown }) => {
    const part = editor.part(entry);
    FIRST[id]?.(part);
    editor.setPart(entry, part);
    const before = await stored(entry), first = await shows(id, entry);
    expect(await box(id).isEnabled(), "the box can be typed into").toBe(true);
    // A number that was there before anybody typed: emptied, it goes too.
    if (first && first !== shown && !NEEDED[id]) {
      await put(id, "");
      console.log("OLD ONE", id, first, JSON.stringify(changed(before, await stored(entry))));
      expect(await shows(id, entry), "the number that was there").not.toBe(first);
      editor.setPart(entry, part);
      await shows(id, entry);
    }
    const step = number.step ?? 1, low = number.min ?? 0;
    const typed = FROM_LIST[id] ?? [1, 2, 3].map(n => Number((low + step * n).toFixed(4))).find(n => ![first, shown].includes(String(n)) && n <= (number.max ?? Infinity))!;
    await put(id, String(typed));
    // Some numbers are kept in the part's look, there a time stands in milliseconds.
    const full = await stored(entry), set = changed(before, full);
    const holds = Object.entries(set).filter(([, [, v]]) => v === typed || v === typed * 1000).map(([at]) => at);
    expect(holds.length, "the number is stored: " + JSON.stringify(set)).toBeGreaterThan(0);
    expect(await shows(id, entry), "the box after the save").toBe(String(typed));
    if (NEEDED[id]) {
      await expect(put(id, ""), "the save is refused in words").rejects.toThrow(NEEDED[id]);
      // The bar says that the part is marked; the reason stands in the list behind Checks.
      await expect.poll(() => editor.page.getByText("Not saved. Check the marked part.").first().isVisible(), { message: "the bar says it", timeout: 5000 }).toBe(true);
      await editor.page.getByRole("button", { name: /^Checks/ }).click();
      await expect.poll(() => editor.page.getByText(NEEDED[id]!).first().isVisible(), { message: "the page says it", timeout: 5000 }).toBe(true);
      expect(await stored(entry)).toEqual(full);
      expect(await shows(id, entry), "the old number is shown again").toBe(String(typed));
      return;
    }
    await put(id, "");
    const now = changed(full, await stored(entry));
    console.log("EMPTIED", id, JSON.stringify({ set, now }));
    // The number is gone from every place that held it, and nothing else changes.
    expect(now).toEqual(Object.fromEntries(holds.map(at => [at, [(set[at] as unknown[])[1], undefined]])));
    expect(await shows(id, entry), "the box afterwards").not.toBe(String(typed));
    // The page: the same as for a part that never had the number. (A number of the theme is no part of this drawing.)
    if (!holds.every(at => at.startsWith("part."))) return;
    const emptied = await drawn(editor.part(entry));
    const never = without(part, Object.keys(set));
    // Two numbers switch on a choice of their own when they are typed. That choice is another control and stays.
    if (id === "part-story/animation/each-slide-stays") never.props.dyn.show_as = { mode: "slides" };
    if (id === "part-car/animation/gap-between-answers") never.props.dyn.limit = { reveal: "one_by_one" };
    expect(emptied, "the page afterwards").toEqual(await drawn(never));
    console.log("ON THE PAGE", id, JSON.stringify(await drawn(full.part)) !== JSON.stringify(emptied));
  });
});
