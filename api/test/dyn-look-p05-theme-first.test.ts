// P05 W20 · "Whole funnel look" (PLAN-P05 §5.1 W20; S0 rows 896, 1397, 1398, 1402), pressed in the real editor.
// A press gives the part's own values of an element kind to the looks of the ONE funnel open in Studio: never to a saved
// theme, never to another funnel, and no stored value that it does not carry is lost. "Written" is read from the database
// and the theme store; "draws" is the four places at 390 and 1280.
//
// Which kinds a press carries is the product's list look/funnel-look-roles.json. It is empty until a kind's last row
// lands, so these tests set it; the last block checks the product's own list.
//
// Cases that wait for another plan's work are HELD, each with its line in REQUESTS.csv. A held case switches on by itself
// when the code it waits for is there (WAITS below); P05_RUN_HELD=1 and P05_FINAL=1 run them all.
import { existsSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import type { Dialog } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../src/leadgen/vehicles/format";
import { withFunnelOwnValues } from "../src/public/leadgen/designs/theme";
import { checkoutOfferHandler } from "../src/public/leadgen/dynamic/l8/public-route";
import type { Looks } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { rowRoles } from "../src/public/leadgen/look/project";
import { todayRenderer } from "./helpers/dyn-look-base";
import { setup } from "./helpers/dyn-look-check7-pages";
import { captures, closePages, counts, differences, measure, measureVisitor, part, put, type Drawing } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { ACCOUNT, BESIDE, CARD_LISTED_NAME, PRESS_KINDS, besideTheme, cardListed } from "./helpers/dyn-look-p05-press-cases";
import { lookFixture } from "./helpers/dyn-look-places";
import { chooseElement, studioControl } from "./helpers/part-style";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const kinds = vi.hoisted(() => [] as string[]);
vi.mock("../src/public/leadgen/look/funnel-look-roles.json", () => ({ default: kinds }));
const PRODUCT_LIST = new URL("../src/public/leadgen/look/funnel-look-roles.json", import.meta.url);
const code = (path: string) => { const url = new URL(`../src/${path}`, import.meta.url); return existsSync(url) ? readFileSync(url, "utf8") : ""; };
const UNSAVED = "Save the section first, then use its look.";
/** P05 W20 part 2: the press route on the server. */
const pressRoute = () => code("public/leadgen/dynamic/r6-m02/press-route.ts").includes(UNSAVED);
/** P01's save that also takes the old value away. The press reaches it only through P05's route, so a case needs both. */
const saveClears = () => /\bclearOld\b/.test(code("public/leadgen/look/save.ts"));
const clearOld = () => saveClears() && pressRoute();
/** What a held case waits for, and how the product shows that it is there. */
const WAITS = {
  /** P01: the save at funnel level that also takes the old value away (the answer is line 1827); and P05's press route. */
  "line 1803": clearOld,
  /** P07: the Button and Card press stops writing the saved theme; then P01 as above. */
  "line 1476": () => besideTheme() && clearOld(),
  /** P07 alone: the same press while its kind is not in the list yet. */
  "line 1804": () => besideTheme(),
  "line 2101": () => cardListed(),
  /** P05 W20 part 2: the press of a listed kind asks for a saved section first. The server decides and sends the sentence. */
  "line 2045": pressRoute,
  "lines 1476 and 2101": () => besideTheme() && clearOld() && cardListed(),
  /** P01: old part_looks are read at funnel level. */
  "line 1473": () => /\b(part_looks|[pP]artLooks)\b/.test(["precedence", "project", "reader"].map(f => code(`public/leadgen/look/${f}.ts`)).join("\n")),
  /** P01's section scope (line 1204), then P06 A-4: the two settings no longer belong to the whole quote. */
  "line 857": () => MAP_ROWS.filter(r => PER_SCREEN.some(name => r.control === `screen-settings/look/${name}`)).every(r => !r.binding.owner?.startsWith("quote-area:")),
  /** P06 C-3 (U346, the pop-up) and C-4 (U015, the toast): the product carries the popup kind. */
  "line 882": () => (JSON.parse(code("public/leadgen/look/funnel-look-roles.json") || "[]") as string[]).includes("popup"),
};
const RUN_ALL = process.env.P05_RUN_HELD === "1" || process.env.P05_FINAL === "1";
/** `it`, or a skipped `it` with the line it waits for in its name. */
const waits = (line: keyof typeof WAITS) => {
  const on = RUN_ALL || WAITS[line]();
  return { it: it.skipIf(!on), name: (text: string) => on ? text : `HELD ${line} · ${text}` };
};
const PER_SCREEN = ["count-this-screen-in-the-progress-same-as-this-screen-being-", "keep-on-top-while-scrolling-this-screen-overrides-the-funnel"];
const P01_WRITE = waits("line 1803"), P07_PRESS = waits("line 1476"), P07_TODAY = waits("line 1804"), P01_READ = waits("line 1473"), SCREEN_SCOPE = waits("line 857"), POPUP = waits("line 882"), CARD = waits("line 2101"), SAVED_FIRST = waits("line 2045"), CARD_PRESS = waits("lines 1476 and 2101");
const LISTED = ["input", "answer_card", "button", "info_card", "popup"], TIMEOUT = 400_000;

const read = (o: unknown, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
type Entry = Record<string, unknown>;
/** The value a stored entry holds at a path, whether under its own key or inside a stored group. */
const held = (entry: Entry | undefined, path: string) => { const node: Obj = {}; for (const [k, v] of Object.entries(entry ?? {})) put(node, k, v); return read(node, path); };
/** What a press lost of `before`, apart from the values it may carry. */
const lost = (before: Entry, after: Entry | undefined, carried: string[]) => {
  const leaves = (v: unknown, at: string): string[] => v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => leaves(x, at ? `${at}.${k}` : k)) : [at];
  const node: Obj = {};
  for (const [k, v] of Object.entries(before)) put(node, k, v);
  return leaves(node, "").filter(p => !carried.includes(p) && JSON.stringify(held(after, p)) !== JSON.stringify(read(node, p)));
};
/** Rows of a listed kind that cannot be carried yet. */
const unlanded = (list: readonly string[], rows: readonly MapRow[]) =>
  rows.filter(r => !r.kind && r.binding.kind && rowRoles(r).some(role => list.includes(role))).map(r => r.control);

/** { look: "outline", corners: "square" } of a toast at the theme's own places (Themes › Short messages). */
const TOAST_VALUES = { style: "outline", corner: "square" };
const FA = "props.dyn.field_appearance", BORDER = `${FA}.border_colour`, FILL = `${FA}.box_fill`;

/** The three values of the per-value test: one the press carries, one with no look yet (while there is one), one behaviour. */
const unmapped = MAP_ROWS.find(r => r.entry === "part-email" && !r.kind && r.binding.path?.startsWith(FA));
const SAMPLE: Entry = { [BORDER]: "accent", [`${FA}.icon_colour`]: "accent", ...(unmapped && { [unmapped.binding.path!]: 22 }) };

// S0 row 1398: a stored group can hold values of several settings.
const GROUPS = [
  { entry: "part-amount", group: FA, stored: { number_size: 30, number_colour: "accent", icon_colour: "accent" }, carried: { number_size: 22, number_colour: "brand_primary" },
    look: { "text.size": 22, "text.colour": "brand_primary" }, role: "input" },
  { entry: "part-car", group: "props.dyn.choice_look", stored: { card_colour: "accent", car_look: "buttons", label: "hidden", subtitles: true }, carried: { card_colour: "surface_wash" },
    look: { "box.fill.colour": "surface_wash" }, role: "answer_card" },
] as const;

/** The live car list as the store reads it: two makes. */
const carList = { get: async (key: string) => {
  const snapshot = "2026-01-01", file = key === VEHICLE_LIVE_KEY ? { snapshot } : key === vehicleMakesKey(snapshot) ? { snapshot, makes: [
    { make_id: 448, name: "Toyota", slug: "toyota" }, { make_id: 474, name: "Honda", slug: "honda" }] } : null;
  return file && { httpEtag: key, text: async () => JSON.stringify(file) };
} };

it("planted: a lost value, a group deleted whole and a wrong element kind are each found", () => {
  expect(lost(SAMPLE, { [`${FA}.icon_colour`]: "accent", ...(unmapped && { [unmapped.binding.path!]: 22 }) }, [BORDER])).toEqual([]);
  expect(lost(SAMPLE, {}, [BORDER])).toHaveLength(unmapped ? 2 : 1);
  for (const { group, stored, carried } of GROUPS) {
    const paths = Object.keys(carried).map(k => `${group}.${k}`);
    expect(lost({ [group]: stored }, undefined, paths), "the group deleted whole").toHaveLength(Object.keys(stored).length - paths.length);
  }
});

describe.skipIf(!hasSqlite)("W20: the press of the whole funnel look", () => {
  let editor: Editor, quote: number, first: string, second: string, start: Obj[];
  const asked: string[] = [];
  const sql = (text: string, ...args: (string | number)[]) => editor.db.prepare(text).all(...args) as Obj[];

  beforeAll(async () => {
    editor = await startEditor();
    const send = async (method: string, path: string, body?: unknown) => {
      const res = await editor.call(method, path, body);
      if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 300)}`);
      return JSON.parse(res.text) as Obj;
    };
    first = editor.ids.funnel;
    quote = sql("SELECT quote_id FROM leadgen_funnels WHERE public_id = ?", first)[0]!.quote_id;
    // A second funnel of the same quote, on the same saved theme, with the same screens.
    const made = await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: "Second funnel" });
    second = made.public_id;
    const { token } = await send("GET", `/dyn/looks-move/${second}/compare`);
    await send("POST", `/dyn/looks-move/${second}`, { token });
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: editor.ids.theme } });
    const used = ["part-email", "part-phone", "part-amount", "part-car", "part-button", "part-card", "part-answer-toast", "part-text"];
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: used.map(e => ({ name: e, slots: [{ kind: "fixed", section_id: editor.ids.sections[e] }] })) });
    start = [...sql("SELECT id, content_json AS json FROM leadgen_sections").map(r => ({ ...r, table: "leadgen_sections", column: "content_json" })),
      ...sql("SELECT id, theme_json AS json FROM leadgen_funnels").map(r => ({ ...r, table: "leadgen_funnels", column: "theme_json" }))];
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); await closePages(); });
  beforeEach(() => {
    kinds.splice(0, kinds.length, ...LISTED);
    asked.length = 0;
    for (const r of start) editor.db.prepare(`UPDATE ${r.table} SET ${r.column} = ? WHERE id = ?`).run(r.json, r.id);
    editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'").run(quote);
  });

  const entries = (): Record<string, Entry> => JSON.parse(sql("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'part_looks'", quote)[0]?.json ?? "{}");
  /** Old data: written straight to the store, as earlier presses left it. */
  const old = (value: Record<string, Entry>) => editor.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'part_looks', ?)").run(quote, JSON.stringify(value));
  const own = (funnel: string): Obj => JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!.theme_json ?? "{}");
  // T334 writes M02 defaults beside the saved theme on this funnel. Keep
  // reading the quote separately so an old value cannot satisfy a new write.
  const defaults = (funnel: string): Record<string, Entry> => own(funnel).part_looks ?? {};
  const saved = async (theme: string = editor.ids.theme) => (await editor.call("GET", `/themes/${theme}`)).text;
  const everything = async () => JSON.stringify([entries(), own(first), own(second), await saved(), sql("SELECT content_json FROM leadgen_sections ORDER BY id")]);

  /** A part of a kind with only the values given, on that kind's screen. */
  function only(entry: string, values: Entry): Obj {
    const node = structuredClone(editor.part(entry));
    delete node.design_overrides;
    if (node.props) { delete node.props.dyn; for (const p of ["background", "shadow", "radius", "round_corners"]) delete node.props[p]; }
    for (const [path, value] of Object.entries(values)) put(node, path, value);
    editor.setPart(entry, node);
    return node;
  }
  const row = (entry: string) => editor.page.locator(`[data-insp-control^="${entry}/style/"][data-insp-control$="look-for-the-whole-funnel"]`).first();
  /** Opens a part from one of the two funnels and presses the box's first ("use") or second ("reset") button. */
  async function press(entry: string, funnel: string, which: "use" | "reset" = "use", beforehand?: () => Promise<void>, width: 390 | 1280 = 1280) {
    await editor.open(entry, width, `${editor.ids.quote}&funnel=${funnel}`);
    await beforehand?.();
    await editor.tab("Style");
    await row(entry).evaluate(el => {
      for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
      (el as any).scrollIntoView({ block: "center" });
    });
    await editor.page.waitForTimeout(500); // the box reads its funnels once it is on screen
    const before = await everything();
    await row(entry).locator("button:visible").nth(which === "use" ? 0 : 1).click();
    if (which === "reset") return;
    // T229.2 asks inside Studio. A refused preflight never opens a question.
    const question = editor.page.locator("dialog.studio-confirm:visible");
    for (let i = 0; i < 40 && await everything() === before; i++) {
      if (await question.isVisible()) {
        asked.push((await question.locator("b, p").allInnerTexts()).join(" "));
        await question.getByRole("button", { name: "Use", exact: true }).click();
        await question.waitFor({ state: "hidden" });
      }
      await editor.page.waitForTimeout(50);
    }
    await editor.page.waitForTimeout(400);
  }

  /** Picks another value of one of the part's own Style settings, as a person does, and does not save it. */
  async function edit(entry: string) {
    await editor.tab("Style");
    if (entry === "part-email") {
      // T115: the input's Width preset owns the Small (300px) step.
      const style = editor.page.locator('[data-insp-entry="part-email"] [data-insp-tab="Style"]');
      await chooseElement(style, "input");
      await studioControl(style.locator('[data-look-preset="part-email/style/width"] [data-look-control="chips"]')).pick("S");
    } else {
      await editor.page.locator(`[data-insp-control^="${entry}/style/"]:not([data-insp-control$="look-for-the-whole-funnel"]) button[aria-pressed="false"]:visible:enabled`).first().click();
    }
    await expect.poll(() => editor.page.locator("#lg-section-save").isEnabled(), { message: "the editor has something to save", timeout: 5_000 }).toBe(true);
  }

  /** Parts as a funnel draws them now, with everything stored for it. */
  async function draw(funnel: string, parts: Obj[]) {
    const mine = own(funnel), theme = withFunnelOwnValues(JSON.parse(await saved(mine.theme_id)).item, mine) as Obj;
    const { record, db, funnel: fixture } = await setup();
    // T334: give the four renderers the funnel and quote values separately.
    // The fixture helper already supplies looks, but not part_looks.
    const prior = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id=?").get(fixture.id!) as { theme_json: string | null };
    const setTheme = db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?");
    const groups = ["button_defaults", "card_defaults"], was = groups.map(g => record[g]);
    groups.forEach(g => { if (theme[g]) record[g] = theme[g]; else delete record[g]; });
    try {
      setTheme.run(JSON.stringify({ ...JSON.parse(prior.theme_json ?? "{}"), part_looks: mine.part_looks }), fixture.id!);
      // A Timer carries its id under another name, and is drawn only when the funnel has its timer.
      const timers = parts.some(p => p.props?.timer_id) ? [{ area: "variables", settings: { v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Countdown", start: "lgs_p05", seconds: 125 }] } }] : [];
      return await measure(parts.map(p => `[data-question-id="${p.question_id}"], [data-lg-dyn-id="${p.question_id}"]`), lookFixture({ parts, theme: { dyn: theme.dyn ?? {}, looks: theme.looks as Looks | undefined },
        funnelLooks: mine.looks, quoteAreas: [{ area: "part_looks", settings: entries() }, ...timers] }));
    } finally {
      setTheme.run(prior.theme_json, fixture.id!);
      groups.forEach((g, i) => { if (was[i] === undefined) delete record[g]; else record[g] = was[i]; });
    }
  }
  type Seen = Record<string, (Drawing | null)[]>;
  /** The parts under a headline on the first screen of the funnel's real visitor page, with the sample offer's own prices. The
   *  headline is measured last: beside another part, the boxes around a part count as its own (its place in the row). */
  async function visit(funnel: string, parts: Obj[]): Promise<Seen> {
    const top = { type: "QuestionHeadline", question_id: "q_p05_top", bind: "section_headline" };
    const today = await todayRenderer(), bindings = { ...env(editor.db), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() }, one = sql("SELECT * FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!;
    const input = await today.resolve(bindings.DB, { site_id: "p05", quote_id: one.quote_id, enabled: 1, settings_overrides_json: null }, one,
      sql("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id", one.id)[0]!) as Obj;
    const other = { ...input.sections[0], section: { ...input.sections[0].section, content_json: JSON.stringify({ components: [top, ...parts] }), dyn_json: null, display_mode: null } };
    input.sections = [other];
    input.pages = [{ ...input.pages[0], slots: [{ ...input.pages[0].slots[0], candidates: [other] }] }];
    input.popups = [];
    const offers = new Hono();
    offers.post("*", checkoutOfferHandler as never);
    return measureVisitor([...parts, top].map(p => `[data-question-id="${p.question_id}"], [data-lg-dyn-id="${p.question_id}"]`), today.page(input as never, JSON.parse(await saved()).item),
      async body => offers.request("/", { method: "POST", headers: { "content-type": "application/json" }, body }, bindings as never));
  }
  /** Properties that differ between part `i` of one drawing and part `j` of another. */
  const between = (a: Seen, i: number, b: Seen, j = i) => Object.keys(a).flatMap(where => {
    if (!a[where]![i] || !b[where]![j]) throw new Error(`part ${i} or ${j} is not drawn in ${where}`);
    return [...differences(a[where]![i]!, b[where]![j]!)].map(([what, how]) => `${what} (${how}) [${where}]`);
  });
  /** The same on the visitor page, where a look can also bring or take elements (a stepper, the pieces of a bar). */
  const seen = (a: Seen, i: number, b: Seen) => [...between(a, i, b), ...Object.keys(a).flatMap(where => counts(a[where]![i]!, b[where]![i]!).map(c => `${c} [${where}]`))];
  const about = (list: string[], property: RegExp) => list.filter(l => property.test(l));

  // X139 (T334, contract): a part's press is for "every email" of the OPEN funnel. It goes to that funnel's part_looks also while
  // the kind of box is listed; the quote's old store is neither written nor cleared, the part keeps its value, other kinds stay.
  // A Button keeps the way of the list. The cases below were written for the list's way and now hold the press to X139.
  P01_WRITE.it(P01_WRITE.name("per value: the open funnel's value lies over the old store, the others stay and draw as before"), async () => {
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: editor.ids.theme, looks: { input: { "box.border.colour": "brand_primary" } } }), second);
    old({ "part-email": SAMPLE });
    only("part-email", { [BORDER]: "brand_primary" });
    const pressedPart = editor.part("part-email"), other = own(second), quoteLooks = entries();
    const plain = part("part-email", 1), before = await draw(first, [plain]);
    await press("part-email", first);
    expect(held(defaults(first)["part-email"], BORDER), "the funnel's own look").toBe("brand_primary");
    expect(entries(), "the quote's old store").toEqual(quoteLooks);
    expect(own(second), "the other funnel's record").toEqual(other);
    expect(editor.part("part-email"), "the part keeps its value").toEqual(pressedPart);
    const change = between(before, 0, await draw(first, [plain]));
    expect(about(change, /^border-.*-color/), "the new border colour is drawn").not.toEqual([]);
    expect(change.filter(c => !/^border-.*-color/.test(c)), "nothing else changes").toEqual([]);
  }, TIMEOUT);

  // The quote's store would refuse this old colour today. The press doesn't touch that store, so it is taken all the same.
  P01_WRITE.it(P01_WRITE.name("an old value the quote's store would refuse: the press is stored on the funnel and leaves that value alone"), async () => {
    const CODE = "#ff0000";
    const route = await editor.call("PUT", `/dyn/r6-m02/part-looks?quote=${quote}`, { entry: "part-email", look: { [BORDER]: CODE } });
    expect(route.status, "the quote's store refuses the old value").toBe(400);
    old({ "part-email": { [BORDER]: CODE } });
    const plain = part("part-email", 1), was = own(first), other = own(second), quoteLooks = entries(), theme = await saved();
    only("part-email", { [BORDER]: "brand_primary" });
    const pressedPart = editor.part("part-email"), before = [await draw(first, [plain]), await draw(second, [plain])];
    await press("part-email", first);
    expect(asked, "one question").toHaveLength(1);
    const written = defaults(first)["part-email"];
    expect(held(written, BORDER), "the funnel's own look").toBe("brand_primary");
    expect(own(first), "nothing else on the funnel").toEqual({ ...was, part_looks: { ...was.part_looks, "part-email": written } });
    expect([own(second), entries(), editor.part("part-email"), await saved()], "the other funnel, the old store, the part and the saved theme").toEqual([other, quoteLooks, pressedPart, theme]);
    expect(about(between(before[0]!, 0, await draw(first, [plain])), /^border-.*-color/), "the new border colour is drawn over the old one").not.toEqual([]);
    expect(between(before[1]!, 0, await draw(second, [plain])), "the second funnel's drawing").toEqual([]);
  }, TIMEOUT);

  P01_WRITE.it(P01_WRITE.name("two funnels on one quote: each press stays in its own funnel, and the old value stays after both have pressed"), async () => {
    old({ "part-email": { [BORDER]: "accent" } });
    const plain = part("part-email", 1), other = own(second), before = await draw(second, [plain]);
    only("part-email", { [BORDER]: "brand_primary" });
    await press("part-email", first);
    expect(held(defaults(first)["part-email"], BORDER), "the first funnel's own look").toBe("brand_primary");
    expect(held(entries()["part-email"], BORDER), "the second funnel still draws from it").toBe("accent");
    expect(own(second), "the second funnel's record").toEqual(other);
    expect(between(before, 0, await draw(second, [plain])), "the second funnel's drawing").toEqual([]);
    const mine = own(first);
    only("part-email", { [BORDER]: "error" });
    await press("part-email", second);
    expect(held(defaults(second)["part-email"], BORDER), "the second funnel's own look").toBe("error");
    expect(own(first), "the first funnel's record").toEqual(mine);
    expect(entries(), "the old store, for a funnel without a look of its own").toEqual({ "part-email": { [BORDER]: "accent" } });
  }, TIMEOUT);

  P01_WRITE.it.each(GROUPS)(P01_WRITE.name("a group with several values, $entry: the pressed ones lie over it, the others stay and draw"), async ({ entry, group, stored, carried }) => {
    old({ [entry]: { [group]: stored } });
    const plain = part(entry, 1);
    // The sample car question is a dropdown, without a car list a typed box: a card colour is drawn only where its answers are cards.
    if (entry === "part-car") { plain.type = "ButtonAnswerGroup"; Object.assign((await setup()).env.MEDIA, carList); }
    const before = await draw(first, [plain]);
    only(entry, { [group]: carried });
    await press(entry, first);
    for (const [key, value] of Object.entries(carried)) expect(held(defaults(first)[entry], `${group}.${key}`), `${key} on the funnel`).toBe(value);
    expect(entries(), "the quote's old store").toEqual({ [entry]: { [group]: stored } });
    const now = await draw(first, [plain]);
    expect(between(before, 0, now), "the pressed values are drawn").not.toEqual([]);
    // The same page from one store alone: the old group with only the pressed values changed.
    const mine = own(first), { part_looks: _looks, ...rest } = mine;
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(rest), first);
    old({ [entry]: { [group]: { ...stored, ...carried } } });
    expect(between(now, 0, await draw(first, [plain])), "the values beside them draw as before").toEqual([]);
  }, TIMEOUT);

  const PRESSES = [
    ["part-button", "button", { "design_overrides.buttonBackground": "accent" }],
  ] as const;
  // A Card has no press before its kind is listed (line 2101), so its case is this one: the press once info_card is listed.
  const CARD_PRESSES = [
    ["part-card", "info_card", { "props.radius": "xl" }],
  ] as const;
  const FIELDS = [
    ["part-email", "input", { [BORDER]: "brand_primary" }],
  ] as const;
  const POPUPS = [
    ["part-answer-toast", "popup", { "props.dyn.answer_toast": { look: "outline", corners: "square" } }],
    ["part-popup", "popup", null], // the whole screen's settings, as the fixture has them
  ] as const;
  type Press = readonly [entry: string, role: string, values: Entry | null];
  const pressed = async (entry: string, role: string, values: Entry | null) => {
    const node = values && (entry === "part-answer-toast" ? editor.part(entry) : only(entry, values));
    if (entry === "part-answer-toast") { put(node!, "props.dyn.answer_toast", values!["props.dyn.answer_toast" as never]); editor.setPart(entry, node!); }
    const drawn = values && entry !== "part-answer-toast", plain = drawn ? part(entry, 1) : null; // a toast and a pop-up are not drawn at first
    const theme = await saved(), other = own(second), before = plain && [await draw(first, [plain]), await draw(second, [plain])] as const;
    await press(entry, first);
    expect.soft(await saved(), "the saved theme").toBe(theme);
    expect.soft(own(second), "the other funnel's record").toEqual(other);
    expect.soft(asked.join("\n"), "the question").toMatch(/Parts with their own look keep it\.$/);
    expect.soft(asked.join("\n"), "the question names no saved theme").not.toMatch(/saved theme/i);
    // X139: a field's look stands under its own kind of part; a Button's under its element.
    if (role === "input") for (const [path, value] of Object.entries(values!)) expect.soft(held(defaults(first)[entry], path), `this funnel's own ${entry} look`).toBe(value);
    else expect.soft(Object.keys(own(first).looks?.[role] ?? {}), `this funnel's own ${role} look`).not.toEqual([]);
    if (plain && before) {
      expect.soft(between(before[1], 0, await draw(second, [plain])), "the other funnel's drawing").toEqual([]);
      expect(between(before[0], 0, await draw(first, [plain])), "this funnel draws the new look").not.toEqual([]);
    }
  };
  const SAVED = "a funnel on a saved theme, %s: the theme and the other funnel stay, this funnel gets the look";
  P01_WRITE.it.each<Press>(FIELDS)(P01_WRITE.name(SAVED), pressed, TIMEOUT);
  P07_PRESS.it.each<Press>(PRESSES)(P07_PRESS.name(SAVED), pressed, TIMEOUT);
  CARD_PRESS.it.each<Press>(CARD_PRESSES)(CARD_PRESS.name(SAVED), pressed, TIMEOUT);
  POPUP.it.each<Press>(POPUPS)(POPUP.name(SAVED), pressed, TIMEOUT);

  // W20 part 1. The old press wrote the saved theme here, so the base is this case's planted fault.
  it("the toast press before its kind is listed: the funnel's own toast settings beside its saved theme, and nothing else", async () => {
    kinds.length = 0;
    const node = editor.part("part-answer-toast"), was = own(first), other = own(second), theme = await saved(), looks = entries();
    expect(was.theme_id, "the funnel stands on the saved theme").toBe(editor.ids.theme);
    put(node, "props.dyn.answer_toast", { look: "outline", corners: "square" });
    editor.setPart("part-answer-toast", node);
    await press("part-answer-toast", first);
    const now = own(first);
    expect.soft(await saved(), "the saved theme").toBe(theme);
    expect.soft(own(second), "the other funnel's record").toEqual(other);
    expect.soft(asked.join("\n"), "the question").toMatch(/Parts with their own look keep it\.$/);
    expect.soft(asked.join("\n"), "the question names no saved theme").not.toMatch(/saved theme/i);
    expect.soft(now.dyn?.toast, "the pressed values").toMatchObject(TOAST_VALUES);
    const { toast: _now, ...dyn } = now.dyn ?? {}, { toast: _was, ...dynWas } = was.dyn ?? {};
    expect({ ...now, dyn }, "every other value of the funnel, its saved theme included").toEqual({ ...was, dyn: dynWas });
    expect(entries(), "the quote's stored looks").toEqual(looks);
  }, TIMEOUT);

  // Values beside a deleted theme draw nothing, so a press must not bring them back to life.
  // The same for Button and Card: today's press, only without the saved-theme write.
  const beside = async (entry: string, _role: string, values: Entry) => {
    kinds.length = 0;
    const plain = part(entry, 1), was = own(first), other = own(second), theme = await saved(), before = [await draw(first, [plain]), await draw(second, [plain])];
    expect(was.theme_id, "the funnel stands on the saved theme").toBe(editor.ids.theme);
    only(entry, values);
    await press(entry, first);
    expect.soft(await saved(), "the saved theme").toBe(theme);
    expect.soft(own(second), "the other funnel's record").toEqual(other);
    expect.soft(own(first).theme_id, "this funnel stays on its saved theme").toBe(editor.ids.theme);
    expect.soft(asked, "one question").toHaveLength(1);
    expect.soft(asked[0], "the question").toMatch(/Parts with their own look keep it\.$/);
    expect.soft(between(before[1]!, 0, await draw(second, [plain])), "the other funnel's drawing").toEqual([]);
    expect(between(before[0]!, 0, await draw(first, [plain])), "this funnel draws the new look").not.toEqual([]);
  };
  P07_TODAY.it.each(PRESSES)(P07_TODAY.name(BESIDE), beside, TIMEOUT);

  // The corner in px wins over the corner's step (REQUESTS.csv line 2016). A step pressed on a funnel must draw there although
  // the funnel or its saved theme holds a px corner; the saved theme and the other funnel on it keep theirs. A press without a
  // corner leaves the px alone and does not speak of it. Planted: a press that takes the px corner from the funnel only.
  const CORNER = /Custom looks stay\. Exact card corners go\./;
  CARD.it.each([
    ["this funnel holds a corner in px, the step draws", true, { "props.radius": "xl" }],
    ["only the saved theme holds a corner in px, the step draws", false, { "props.radius": "xl" }],
    ["a press without a corner leaves this funnel's corner in px", true, { "props.dyn.card_colour.colour": "accent" }],
  ] as [string, boolean, Entry][])(CARD.name(CARD_LISTED_NAME), async (_name, mine, values) => {
    kinds.splice(0, kinds.length, "info_card"); // unlisted, a Card has no box to press
    const { roles, typography: { headline_font, body_font, base_px }, controls: { field_height, button_size, corners } } = JSON.parse(await saved()).item;
    const made = await editor.call("POST", "/themes", { name: "Card corner", roles, typography: { headline_font, body_font, base_px }, controls: { field_height, button_size, corners }, card_defaults: { radius_px: 12 } });
    expect(made.status, made.text.slice(0, 300)).toBeLessThan(300);
    const id = JSON.parse(made.text).item.id as string;
    for (const funnel of [first, second]) {
      const { card_defaults: _own, ...rest } = own(funnel);
      editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...rest, theme_id: id, ...(mine && funnel === first && { card_defaults: { radius_px: 14 } }) }), funnel);
    }
    const plain = part("part-card", 1), theme = await saved(id), other = own(second), before = [await draw(first, [plain]), await draw(second, [plain])];
    expect(JSON.parse(theme).item.card_defaults.radius_px, "the saved theme's corner in px").toBe(12);
    only("part-card", values);
    await press("part-card", first);
    expect.soft(await saved(id), "the saved theme").toBe(theme);
    expect.soft(own(second), "the other funnel's record").toEqual(other);
    expect.soft(own(first).theme_id, "this funnel stays on its saved theme").toBe(id);
    expect.soft(between(before[1]!, 0, await draw(second, [plain])), "the other funnel's drawing").toEqual([]);
    const corner = "props.radius" in values, change = between(before[0]!, 0, await draw(first, [plain]));
    expect.soft(asked, "one question").toHaveLength(1);
    expect.soft(CORNER.test(asked[0] ?? ""), "the question speaks of the exact corner").toBe(corner);
    const drawn = new Set(about(change, /^border-top-left-radius/).map(l => /\[([^\]]+)\]$/.exec(l)![1]));
    if (corner) expect([...drawn], "the pressed corner on the visitor page").toEqual(expect.arrayContaining(["page 390", "page 1280"]));
    else {
      expect.soft(own(first).card_defaults?.radius_px, "the corner in px").toBe(14);
      expect.soft([...drawn], "the corner stays as drawn").toEqual([]);
      expect(change, "the pressed colour is drawn").not.toEqual([]);
    }
  }, TIMEOUT);

  it("a funnel whose saved theme was deleted: the toast press stores the toast's values and no other old value", async () => {
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: "thm_deleted", scales: { shadow: "high" },
      dyn: { shape: { corners: "pill" }, button_defaults: { radius: "xl" }, toast: { place: "top" } } }), first);
    const node = editor.part("part-answer-toast"), other = own(second);
    put(node, "props.dyn.answer_toast", { look: "outline", corners: "square" });
    editor.setPart("part-answer-toast", node);
    await press("part-answer-toast", first);
    const { dyn: { toast = {}, ...dyn } = {}, looks: { popup = {}, ...looks } = {}, ...rest } = own(first);
    expect(Object.keys({ ...toast, ...popup }), "the toast's values are stored").not.toEqual([]);
    expect(toast.place, "the toast's own old value").toBeUndefined();
    expect({ dyn, looks, rest }, "other old values").toEqual({ dyn: {}, looks: {}, rest: {} });
    expect(own(second), "the other funnel's record").toEqual(other);
  }, TIMEOUT);

  // One screen in two funnels has one stored part. The press gives its value to the open funnel and leaves the part as it is
  // (X139), whatever the other funnel holds.
  P01_WRITE.it.each([["the same value: the part keeps it", "brand_primary"], ["another value: the part keeps it", "error"], ["no value: the part keeps it", null]] as [string, string | null][])(
    P01_WRITE.name("a screen shared by two funnels, the other one holds %s"), async (_name, theirs) => {
      if (theirs) editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: editor.ids.theme, looks: { input: { "box.border.colour": theirs } } }), second);
      only("part-email", { [BORDER]: "brand_primary" });
      const other = own(second), before = [await draw(first, [editor.part("part-email")]), await draw(second, [editor.part("part-email")])];
      await press("part-email", first);
      expect.soft(held(defaults(first)["part-email"], BORDER), "this funnel's own look").toBe("brand_primary");
      expect.soft(read(editor.part("part-email"), BORDER), "the value on the shared part").toBe("brand_primary");
      expect.soft(own(second), "the other funnel's record").toEqual(other);
      expect.soft(between(before[1]!, 0, await draw(second, [editor.part("part-email")])), "the other funnel draws as before").toEqual([]);
      expect(between(before[0]!, 0, await draw(first, [editor.part("part-email")])), "this funnel draws as before").toEqual([]);
    }, TIMEOUT);

  P01_WRITE.it(P01_WRITE.name("kind: a press on Email restyles every Email without its own value, and no Phone"), async () => {
    const email = part("part-email", 1), phone = part("part-phone", 2), keeps = part("part-email", 3);
    put(keeps, BORDER, "accent");
    const before = await draw(first, [email, phone, keeps]);
    only("part-email", { [BORDER]: "brand_primary" });
    await press("part-email", first);
    const after = await draw(first, [email, phone, keeps]), colour = /^border-.*-color/;
    expect(about(between(before, 0, after), colour), "Email").not.toEqual([]);
    expect(between(before, 1, after), "Phone").toEqual([]);
    expect(between(before, 2, after), "Email with its own colour").toEqual([]);
  }, TIMEOUT);

  it("a kind that is not in the list: today's write, and nothing else", async () => {
    kinds.length = 0;
    old({ "part-phone": { [`${FA}.icon_colour`]: "accent" } });
    const node = only("part-email", { [BORDER]: "brand_primary", [FILL]: "accent" }), before = await draw(first, [node]);
    const theme = await saved(), funnels = [own(first), own(second)];
    await press("part-email", first);
    expect(entries()["part-phone"], "another kind's old look").toEqual({ [`${FA}.icon_colour`]: "accent" });
    const written = defaults(first)["part-email"];
    expect([held(written, BORDER), held(written, FILL)]).toEqual(["brand_primary", "accent"]);
    expect(entries()["part-email"]).toBeUndefined();
    expect([own(first), own(second)]).toEqual([{ ...funnels[0], part_looks: { ...funnels[0]!.part_looks, "part-email": written } }, funnels[1]]);
    expect(await saved()).toBe(theme);
    expect(between(before, 0, await draw(first, [editor.part("part-email")])), "the pressed part draws the same").toEqual([]);
    expect(between(before, 0, await draw(first, [only("part-email", {})])), "a part without its own look draws the pressed one").toEqual([]);
  }, TIMEOUT);

  // Where a note stands is not a look (its row is behaviour). Red before the press plans what it sends: it sends the position
  // too, the route answers 400 "The option 'stick' isn't available", and the look is not saved either.
  it("a Legal note that sticks to the bottom: its look reaches the other notes, its position is neither sent nor stored for the kind", async () => {
    const COLOUR = "design_overrides.featureColor", STICK = "props.dyn.stick", plain = part("part-legal", 1);
    for (const path of [STICK, "design_overrides"]) put(plain, path, undefined);
    only("part-legal", { [COLOUR]: "accent", [STICK]: { to: "bottom" } });
    const before = await draw(first, [plain]), sent = editor.writes.length, refused: string[] = [];
    const answers = (res: { status(): number; url(): string }) => { if (res.status() >= 400) refused.push(`${res.status()} ${new URL(res.url()).pathname}`); };
    editor.page.on("response", answers);
    await press("part-legal", first);
    editor.page.off("response", answers);
    const kind = editor.writes.slice(sent).filter(w => /part-looks|theme/.test(w.path));
    expect.soft(asked, "the press got as far as its question").toHaveLength(1);
    expect.soft(refused, "refused").toEqual([]);
    expect.soft(kind.length, "saves for the kind").toBeGreaterThan(0);
    expect.soft(kind.filter(w => /stick/.test(w.body)).map(w => w.body), "the position is sent for the kind").toEqual([]);
    expect.soft(JSON.stringify([entries(), own(first), own(second)]), "the position is stored for the kind").not.toMatch(/stick/);
    expect.soft(read(editor.part("part-legal"), `${STICK}.to`), "the pressed note still sticks").toBe("bottom");
    const after = between(before, 0, await draw(first, [plain]));
    expect.soft(about(after, /^position/), "another note's place").toEqual([]);
    expect(about(after, /^color/), "another note takes the look").not.toEqual([]);
  }, TIMEOUT);

  // The guard beside it: only a place is left out. A layout is behaviour too, and the press stores it for the kind as today
  // (PLAN-P05 §5.1 W20). Planted: a press that leaves out every behaviour value.
  it("a Reviews part: its layout is still stored for the whole kind, and another Reviews part draws it", async () => {
    const plain = part("part-reviews", 1);
    delete (plain.props as Obj).layout;
    only("part-reviews", { "props.layout": "carousel" });
    const before = await draw(first, [plain]);
    await press("part-reviews", first);
    expect.soft(asked, "the press got as far as its question").toHaveLength(1);
    expect.soft(held(defaults(first)["part-reviews"], "props.layout"), "the layout stored for the kind").toBe("carousel");
    expect(about(between(before, 0, await draw(first, [plain])), /^flex-basis/), "another part takes the layout").not.toEqual([]);
  }, TIMEOUT);

  // S0 line 2045, the proposal of line 2035: the press of a LISTED kind moves the stored part's value, so with unsaved edits it
  // writes nothing and says why; after a press the editor holds the section as it is stored now, so the next Save is not refused
  // (412). Planted: today's press, which writes at once. A kind that is not listed keeps today's press.
  const SAVES = [["part-email", { [BORDER]: "brand_primary" }], ["part-button", { "design_overrides.buttonBackground": "accent" }]] as [string, Entry][];
  const BOTH = SAVES.flatMap(([entry, values]) => ([390, 1280] as const).map(width => [entry, width, values] as const));
  const shipped = () => kinds.splice(0, kinds.length, ...JSON.parse(readFileSync(PRODUCT_LIST, "utf8")));
  SAVED_FIRST.it.each(BOTH)(SAVED_FIRST.name("%s as a listed kind at %i, a press with unsaved edits: nothing is written and the box says to save first"), async (entry, width, values) => {
    only(entry, values);
    const before = await everything();
    await press(entry, first, "use", () => edit(entry), width);
    expect.soft(await everything(), "the funnels, the saved theme, the parts and the old store").toBe(before);
    const said = editor.page.getByText(UNSAVED, { exact: true }).filter({ visible: true }).first();
    expect.soft(await said.count(), "the message is on screen").toBe(1);
    const [button, text] = [await row(entry).locator("button:visible").first().boundingBox(), await said.count() ? await said.boundingBox() : null];
    // Where the person pressed: inside the window, at most three lines from the button's edge (Reset can stand between them).
    expect.soft(text && button && { above: text.y < button.y, far: text.y - (button.y + button.height) > 72, out: text.y + text.height > (await editor.page.evaluate(() => (globalThis as any).innerHeight)) },
      "the message stands under the pressed button").toEqual({ above: false, far: false, out: false });
    expect(await editor.page.locator("#lg-section-save").isEnabled(), "the edit is still there to save").toBe(true);
  }, TIMEOUT);

  it("an unlisted kind with unsaved edits: save first, then give both values to this funnel and leave the stored part alone", async () => {
    kinds.length = 0;
    only("part-email", { [BORDER]: "brand_primary" });
    const part = editor.part("part-email"), WIDTH = "design_overrides.size.width", before = await everything();
    // T334 requires Save for unlisted kinds too. The first press must
    // explain this, keep the draft and write nothing.
    await press("part-email", first, "use", () => edit("part-email"));
    expect(await row("part-email").innerText()).toContain(UNSAVED);
    expect(asked).toEqual([]);
    expect(await everything()).toBe(before);
    expect.soft(editor.part("part-email"), "the stored part").toEqual(part);
    await editor.save();
    // On the newer engine the save writes the picked width through its row: Small is 300px in the part's look.
    expect(editor.part("part-email").look?.input?.["size.width"], "the edit can still be saved").toBe("300px");
    const stored = editor.part("part-email"), other = own(second), quoteLooks = entries();
    await press("part-email", first);
    expect(asked).toHaveLength(1);
    expect.soft([BORDER, WIDTH].map(path => held(defaults(first)["part-email"], path)), "both values reach this funnel").toEqual(["brand_primary", "s"]);
    expect(editor.part("part-email")).toEqual(stored);
    expect([own(second), entries()]).toEqual([other, quoteLooks]);
  }, TIMEOUT);

  const thenSave = async (entry: string, width: 390 | 1280, values: Entry) => {
    only(entry, values);
    const looks = () => JSON.stringify([entries(), own(first)]), before = looks();
    await press(entry, first, "use", undefined, width);
    const given = looks(), part = JSON.stringify(editor.part(entry));
    expect(given, "the press gives the funnel the look").not.toBe(before);
    await edit(entry);
    await editor.save(); // throws when the save is refused, with the server's status and reason
    expect.soft(JSON.stringify(editor.part(entry)), "the edit is stored").not.toBe(part);
    expect(looks(), "the look stays on the funnel").toBe(given);
  };
  it.each(BOTH)("%s at %i, a press and then Save: the save is taken and the look stays on the funnel", async (...one) => { shipped(); await thenSave(...one); }, TIMEOUT);
  // The press that also takes the value from the stored part: the case where an old copy in the editor would be refused.
  P01_WRITE.it(P01_WRITE.name("a listed kind, a press and then Save: the save is taken and the look stays on the funnel"), () => thenSave(...BOTH[1]!), TIMEOUT);

  // The same with a stand-in for P01's save, which is not built. The page asks the server's real plan; its last request (save: true)
  // is answered here: what the plan says is stored, and the reply says only that it went well. The page must load the section again
  // by itself, also from an address that already names the part, the tab and the funnel. Planted: a page that only jumps there
  // keeps the old section, and its next Save is refused (412).
  // Only a Button's press asks this route (X139); an Email's is the case after this one, on the same addresses.
  const STAND_IN = [["part-button", "button", "box.fill.colour", "design_overrides.buttonBackground", "accent"]] as const;
  const ADDRESSES = ["the usual address", "an address with q, tab and #funnel"] as const;
  const STARTS = STAND_IN.flatMap(one => ([390, 1280] as const).flatMap(width => ADDRESSES.map(from => [one[0], width, from, one] as const)));
  SAVED_FIRST.it.each(STARTS)(SAVED_FIRST.name("with a STAND-IN for P01's save, %s as a listed kind at %i from %s: the press, then Save, is not refused, and the look is on the funnel and off the part"), async (entry, width, from, [, role, key, path, value]) => {
    const { page } = editor, ROUTE = "**/dyn/r6-m02/funnel-look", id = editor.ids.sections[entry]!, sent: Obj[] = [];
    // The other funnel holds the same value, so the part gives it up.
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...own(second), looks: { [role]: { [key]: value } } }), second);
    const node = only(entry, { [path]: value }), other = own(second), theme = await saved();
    await page.route(ROUTE, async route => {
      const body = JSON.parse(route.request().postData() ?? "{}") as Obj;
      sent.push(body);
      if (body.save !== true) return route.fallback();
      const plan = JSON.parse((await editor.call("POST", "/dyn/r6-m02/funnel-look", { ...body, save: false })).text) as { changes: Obj[] };
      for (const change of plan.changes) {
        if (change.scope === "funnel") {
          const mine = own(first);
          editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...mine, looks: { ...mine.looks, [role]: { ...mine.looks?.[role], ...change.changes } } }), first);
        } else {
          const part = structuredClone(editor.part(entry)), keys = path.split("."), last = keys.pop()!;
          delete read(part, keys.join("."))[last];
          editor.setPart(entry, part);
        }
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    try {
      let loads = 0;
      const count = () => { loads++; };
      await press(entry, first, "use", async () => {
        if (from !== "the usual address") {
          await page.goto(`https://studio.test/admin/leadgen/sections/${id}/edit?quote_id=${editor.ids.quote}&funnel=${first}&q=${node.question_id}&tab=style#funnel=${first}`);
          await expect.poll(() => page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { timeout: 10_000 }).toBe(entry);
        }
        page.on("load", count);
      }, width);
      await expect.poll(() => loads, { message: "the page loads the section again", timeout: 10_000 }).toBe(1);
      page.off("load", count);
      expect(sent.map(b => b.save === true), "the plan first, then the save").toEqual([false, true]);
      expect(asked, "one question").toHaveLength(1);
      expect.soft(own(first).looks?.[role]?.[key], "the funnel has the look").toBe(value);
      await expect.poll(() => page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { message: "the same part is open", timeout: 10_000 }).toBe(entry);
      const part = JSON.stringify(editor.part(entry));
      await edit(entry);
      await editor.save(); // throws when the save is refused
      expect.soft(JSON.stringify(editor.part(entry)), "the edit is stored").not.toBe(part);
      expect.soft(read(editor.part(entry), path), "the part does not get its old value back").toBeUndefined();
      expect.soft(own(first).looks?.[role]?.[key], "the look stays on the funnel").toBe(value);
      expect.soft(own(second), "the other funnel's record").toEqual(other);
      expect(await saved(), "the saved theme").toBe(theme);
    } finally { await page.unroute(ROUTE); }
  }, TIMEOUT);

  it.each(([390, 1280] as const).flatMap(width => ADDRESSES.map(from => [width, from] as const)))("part-email as a listed kind at %i from %s: the press, then Save, is not refused, and the look is on the funnel and on the part", async (width, from) => {
    const { page } = editor, node = only("part-email", { [BORDER]: "brand_primary" }), other = own(second), theme = await saved(), quoteLooks = entries();
    await press("part-email", first, "use", async () => {
      editor.writes.length = 0;
      if (from === "the usual address") return;
      await page.goto(`https://studio.test/admin/leadgen/sections/${editor.ids.sections["part-email"]}/edit?quote_id=${editor.ids.quote}&funnel=${first}&q=${node.question_id}&tab=style#funnel=${first}`);
      await expect.poll(() => page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { timeout: 10_000 }).toBe("part-email");
    }, width);
    expect(asked, "one question").toHaveLength(1);
    expect(editor.writes.map(w => `${w.method} ${w.path}`).filter(w => /r6-m02/.test(w)), "one save, in the funnel's own looks").toEqual(["PUT /api/admin/leadgen/dyn/r6-m02/part-looks"]);
    expect(held(defaults(first)["part-email"], BORDER), "the funnel has the look").toBe("brand_primary");
    const given = own(first), stored = JSON.stringify(editor.part("part-email"));
    await edit("part-email");
    await editor.save(); // throws when the save is refused
    expect.soft(JSON.stringify(editor.part("part-email")), "the edit is stored").not.toBe(stored);
    // On the newer engine this save writes the part's colour through its row.
    const part = editor.part("part-email");
    expect.soft(read(part, BORDER) ?? part.look?.input?.["box.border.colour"], "the part keeps its value").toBe("brand_primary");
    expect.soft(own(first), "the look stays on the funnel").toEqual(given);
    expect([own(second), await saved(), entries()], "the other funnel, the saved theme and the old store").toEqual([other, theme, quoteLooks]);
  }, TIMEOUT);

  // The funnel default of a Button is Filled, Outline or Soft. The reason stands on the page before anything is asked or sent.
  it.each([390, 1280] as const)("a listed Button that is a Text link at %i: the page says why it can't be the look for every Button, and sends nothing", async width => {
    kinds.splice(0, kinds.length, "button");
    only("part-button", { "props.dyn.button_look.look": "text_link" });
    const before = await everything();
    await press("part-button", first, "use", async () => { editor.writes.length = 0; }, width);
    expect.soft(await editor.page.getByText("A text link can't be the look for every", { exact: false }).filter({ visible: true }).count(), "the reason is on screen").toBeGreaterThan(0);
    expect.soft(asked, "questions").toEqual([]);
    // The editor's own drawings and its check of the open section store nothing; the press's plan is a request and counts.
    expect.soft(editor.writes.map(w => `${w.method} ${w.path}`).filter(w => !/\/(preview|check-save)$/.test(w)), "requests").toEqual([]);
    expect(await everything()).toBe(before);
  }, TIMEOUT);

  // P01's save is not built (line 1803): the server answers "not yet", and the page must say so and store nothing. The case ends
  // when that save is in.
  it.skipIf(!pressRoute() || saveClears()).each(BOTH)(`${pressRoute() ? saveClears() ? "ENDED, the save of line 1803 is there · " : "" : "HELD line 2045 · "}%s as a listed kind at %i, while the save is not built: the box says so and nothing is written`, async (entry, width, values) => {
    only(entry, values);
    const before = await everything();
    await press(entry, first, "use", undefined, width);
    expect.soft(await editor.page.getByText("This look can't be used for the whole funnel yet.", { exact: true }).filter({ visible: true }).count(), "the sentence is on screen").toBeGreaterThan(0);
    expect(await everything()).toBe(before);
  }, TIMEOUT);

  // REQUESTS.csv line 2057: the refile test cannot judge these buttons, because their press is meant to change the drawing. So
  // each kind is pressed here, with the product's own list of kinds and the values its fixture part holds. Button and
  // Card have their cases above. The refile test reads the same list (helpers/dyn-look-p05-press-cases.ts). Planted: a press whose stored look is taken away again.
  // Reset leaves these on purpose: the section cannot be saved without them (r6-m02/look-units.ts; full-u1-funnel-look-reset
  // guards it). Written out here, so a Reset that starts to leave more is seen.
  const KEPT: Record<string, string[]> = { "line-chart": ["props.line.shape", "props.line.area", "props.line.gradient"], "bars-chart": ["props.bars.direction"],
    legal: ["props.dyn.stick"] }; // where the note stands is no look (S0, REQUESTS line 2425)
  it.each(PRESS_KINDS)("the press on part-%s: another part of the kind draws the look on the visitor page, and Reset clears the pressed part", async kind => {
    shipped();
    const entry = `part-${kind}`, node = structuredClone(editor.part(entry)), plain = structuredClone(node); // the same part, without the look
    // What the old editor's button gives to the kind and what its Reset takes from the part, from its own saves.
    const looks = Object.values(captures()[`${entry}/style/look-for-the-whole-funnel`] ?? {}).flat()
      .map(w => w.owner === "quote-area:part_looks" ? w.path.slice(entry.length + 1) : w.path).filter(path => read(node, path) !== undefined);
    expect(looks, "the fixture part holds looks to give").not.toEqual([]);
    for (const path of looks) if (!KEPT[kind]?.includes(path)) put(plain, path, null);
    editor.setPart(entry, node);
    const before = await visit(first, [plain]);
    expect(seen(before, 0, await visit(first, [node])), "the values draw something on the part that holds them").not.toEqual([]);
    await press(entry, first);
    expect.soft(asked, "one question").toHaveLength(1);
    expect.soft(defaults(first)[entry], "the look is stored for the kind").toBeDefined();
    const after = await visit(first, [plain]);
    expect.soft(seen(before, 0, after), "the second part draws the look").not.toEqual([]);
    editor.setPart(entry, node); // the pressed part with its own values again
    await press(entry, first, "reset");
    await editor.save();
    expect.soft(looks.filter(path => read(editor.part(entry), path) !== undefined).sort(), "values Reset leaves on the pressed part").toEqual([...KEPT[kind] ?? []].sort());
    expect.soft(seen(after, 0, await visit(first, [plain])), "Reset on one part leaves the other as it was").toEqual([]);
    for (const r of start) editor.db.prepare(`UPDATE ${r.table} SET ${r.column} = ? WHERE id = ?`).run(r.json, r.id);
    old({});
    expect(seen(before, 0, await visit(first, [plain])), "without the stored look it draws as before").toEqual([]);
  }, TIMEOUT);
  // Asked for by the builder: the server refuses a Car look for the same reason as an Icon list. "buttons" is the case above.
  it.each(["logo_tiles", "dropdown", "list_circles"])("the press on a Car question with the look %s is stored for the kind", async look => {
    shipped();
    const node = structuredClone(editor.part("part-car"));
    put(node, "props.dyn.choice_look.car_look", look);
    editor.setPart("part-car", node);
    await press("part-car", first);
    expect.soft(asked, "one question").toHaveLength(1);
    expect(held(defaults(first)["part-car"], "props.dyn.choice_look.car_look")).toBe(look);
  }, TIMEOUT);
  // Create account is a whole screen: its look stands in the screen's own settings, not on a part. The other form is the same
  // screen without a look of its own. Planted: as above, the stored look is taken away again.
  it(ACCOUNT, async () => {
    shipped();
    const entry = "part-create-account", id = editor.ids.sections[entry]!, was = sql("SELECT content_json, dyn_json FROM leadgen_sections WHERE public_id = ?", id)[0]!;
    const form = () => JSON.parse(sql("SELECT dyn_json FROM leadgen_sections WHERE public_id = ?", id)[0]!.dyn_json ?? "{}") as Obj;
    const parts = JSON.parse(was.content_json).components as Obj[];
    const looks = [...new Set(Object.values(captures()[`${entry}/style/look-for-the-whole-funnel`] ?? {}).flat().map(w => w.path.replace(`${entry}.`, "")))].filter(path => read(form(), path.replace("dyn.", "")) !== undefined);
    expect(looks, "the fixture form holds looks to give").not.toEqual([]);
    const changes = (a: Seen, b: Seen) => parts.flatMap((_, i) => seen(a, i, b)), before = await visit(first, parts);
    // T229.2 moved M02's question into Studio. The account form still
    // asks its own native question before writing its section look.
    const answer = async (dialog: Dialog) => {
      if (dialog.type() !== "confirm" || !dialog.message().startsWith("Use this look for every create account form in ")) {
        await dialog.dismiss();
        return;
      }
      asked.push(dialog.message());
      await dialog.accept();
    };
    try {
      editor.page.on("dialog", answer);
      try { await press(entry, first); }
      finally { editor.page.off("dialog", answer); }
      expect.soft(asked, "one question").toHaveLength(1);
      const after = await visit(first, parts);
      expect.soft(changes(before, after), "the other form draws the look").not.toEqual([]);
      await press(entry, first, "reset");
      await editor.save();
      expect.soft(looks.filter(path => read(form(), path.replace("dyn.", "")) !== undefined), "values Reset leaves on the pressed form").toEqual([]);
      expect.soft(changes(after, await visit(first, parts)), "Reset on one form leaves the other as it was").toEqual([]);
    } finally { editor.db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE public_id = ?").run(was.dyn_json, id); }
    for (const r of start) editor.db.prepare(`UPDATE ${r.table} SET ${r.column} = ? WHERE id = ?`).run(r.json, r.id);
    old({});
    expect(changes(before, await visit(first, parts)), "without the stored look it draws as before").toEqual([]);
  }, TIMEOUT);

  P01_READ.it(P01_READ.name("old data reads as the theme's look, a part's own value as different here"), async () => {
    const panel = async () => {
      await editor.open("part-email", 1280);
      await editor.tab("Style");
      await editor.page.waitForTimeout(500);
      return editor.page.locator('[data-insp-entry="part-email"]:visible').first().innerText();
    };
    old({ "part-email": { [BORDER]: "accent" } });
    only("part-email", {});
    const text = await panel();
    expect(text).toMatch(/From theme look/i);
    expect(text).not.toMatch(/different here/i);
    only("part-email", { [BORDER]: "accent" }); // planted: the same value read at part level
    expect(await panel()).toMatch(/1 value different here/i);
  }, TIMEOUT);

  it("Reset to theme clears the part's own looks and leaves its other settings", async () => {
    only("part-email", { [BORDER]: "brand_primary", [FILL]: "accent", "props.dyn.answer_motion": { valid: "tick_appears" }, "props.dyn.label_for_input": true });
    const funnels = [own(first), own(second)];
    await press("part-email", first, "reset");
    await editor.save();
    const node = editor.part("part-email");
    expect([read(node, BORDER), read(node, FILL), node.look]).toEqual([undefined, undefined, undefined]);
    expect([node.props.dyn.answer_motion, node.props.dyn.label_for_input]).toEqual([{ valid: "tick_appears" }, true]);
    expect([own(first), own(second)]).toEqual(funnels);
  }, TIMEOUT);

  // R8-171: a setting of one screen lives on that screen (planted: the old quote-wide store, which is what the base does).
  SCREEN_SCOPE.it.each(PER_SCREEN)(SCREEN_SCOPE.name("a per-screen setting is stored on its screen only: %s"), async name => {
    const { page } = editor, id = editor.ids.sections["part-text"]!;
    const areas = () => sql("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ? ORDER BY area", quote);
    const screens = () => Object.fromEntries(sql("SELECT public_id, content_json, design_overrides_json, dyn_json FROM leadgen_sections").map(r => [r.public_id, JSON.stringify(r)]));
    // The count can be picked only in a funnel that has a progress step.
    const steps = JSON.parse(sql("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'progress'", quote)[0]?.json ?? "{}");
    const keep = (json: Obj) => editor.db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'progress'").run(JSON.stringify(json), quote);
    keep({ ...steps, sections: { hide_on: [], hide_unmapped: false, ...steps.sections, segments: [{ label: "Start", screens: [id, editor.ids.sections["part-email"]] }] } });
    await editor.open("part-text", 1280);
    await page.locator('[data-insp-screen="screen-settings"]').first().evaluate(el => (el as unknown as { click(): void }).click());
    const control = page.locator(`[data-insp-control="screen-settings/look/${name}"]`).first();
    await control.waitFor({ state: "attached" });
    await page.waitForTimeout(1_000); // the panel reads its records first
    const before = [areas(), screens()] as const;
    const pressed = await control.evaluate(el => {
      const all = [...(el as any).querySelectorAll("button, input[type=checkbox]")], next = all.find((b: any) => !b.disabled && b.getAttribute("aria-pressed") !== "true"); // a tick box: the other value
      next?.click();
      return !!next;
    });
    expect(pressed, "there is a value to pick").toBe(true);
    await page.waitForTimeout(1_000);
    // Saved wherever the product keeps it: the base writes the quote's settings, not the screen.
    if (await page.locator("#lg-section-save").isEnabled()) {
      const all = page.locator("[data-insp-save-all]"), sent = () => editor.writes.filter(w => !w.path.endsWith("/preview")).length, writes = sent();
      await page.locator("#lg-section-save").click();
      for (let i = 0; i < 100 && sent() === writes; i++) { if (await all.isVisible()) await all.click(); await page.waitForTimeout(50); }
      expect(sent(), "the save was sent").toBeGreaterThan(writes);
      await page.waitForTimeout(1_000);
      expect((await page.locator("[role=status]:visible, [role=alert]:visible").allInnerTexts()).filter(s => /could not/i.test(s)), "a refused save").toEqual([]);
    }
    const now = screens(), after = areas();
    keep(steps);
    expect.soft(after, "the funnel's settings").toEqual(before[0]);
    expect(Object.keys(now).filter(k => now[k] !== before[1][k]), "the screens that changed").toEqual([id]);
  }, TIMEOUT);
  it.todo("a per-screen value draws on its screen only: waits for P06 A-4's reader of the screen's own frame settings");


});

describe("W20: the product's list of carried kinds", () => {
  it("names only kinds whose every row has landed", () => {
    expect(unlanded(JSON.parse(readFileSync(PRODUCT_LIST, "utf8")), MAP_ROWS)).toEqual([]);
  });
  it("planted: a listed kind with one row not landed is named", () => {
    const row = MAP_ROWS.find(r => r.control === "part-email/style/border-colour")!;
    expect(unlanded(["input"], [row])).toEqual([]);
    expect(unlanded(["input"], [{ ...row, kind: "" } as MapRow])).toEqual([row.control]);
  });
});
