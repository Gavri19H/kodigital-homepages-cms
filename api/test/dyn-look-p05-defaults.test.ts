// P05 W21 · B176 to B180 (PLAN-P05 §5.1 W21): Theme › Part defaults › Shapes. Each value of the five controls is picked in
// the real Themes page and saved. The saved theme then holds a look and not the old setting, and draws in the four places,
// at 390 and 1280, what the old setting drew: on every part the old setting reached, and nowhere else.
//
// Which parts a setting reaches is read from the old drawing (the base code with the old setting stored), never from the
// map files. The drawing screen has one part of every kind of surface.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Looks } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook, rowRoles } from "../src/public/leadgen/look/project";
import { LOOK_ROLES } from "../src/public/leadgen/look/shape";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { READER } from "../scripts/dyn-look/map-gen/spec";
import { withFunnelOwnValues } from "../src/public/leadgen/designs/theme";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { PLACES, setup, type Place } from "./helpers/dyn-look-check7-pages";
import { closePages, differences, measureDocs, part, put, withScripts, type Drawing } from "./helpers/dyn-look-p05-draw";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SHAPES = "part-defaults/shapes/", TIMEOUT = 900_000;
const EXACT = "corners-exact-the-same-stored-corner-as-corners-above-in-px";
/** item | control | where the old setting is stored | the control's options and what each stored */
const CONTROLS = [
  ["B176", "corners", "dyn.shape.corners", { Square: "square", Soft: "soft", Rounded: "rounded", Round: "round", Pill: "pill" }],
  ["B178", "borders", "dyn.shape.border", { None: "none", Thin: "thin", Medium: "medium", Thick: "thick" }],
  ["B179", "shadows", "scales.shadow", { None: "none", Low: "low", Medium: "mid", High: "high" }],
  ["B180", "spacing", "scales.spacing", { Compact: "compact", Regular: "regular", Roomy: "roomy" }],
] as const;
const PLAIN = ["part-choice", "part-email", "part-picture", "part-card", "part-foldout", "part-dropdown", "part-picture-answers"];
/** The fixture's own screen for these settings: none of its parts has a shape of its own. Its Continue
 *  button is the only one here: a page draws one. */
const SCREEN = { ButtonAnswerGroup: "fixture answers", EmailInputQuestion: "fixture email", CardPanel: "fixture card", ContinueButton: "fixture button" } as Record<string, string>;
const FIXED = (fixture().screens.find(s => s.entry === "part-defaults")!.section.content_json as { components: Obj[] }).components.filter(p => SCREEN[p.type]);
const ENTRIES = [...PLAIN, ...FIXED.map(p => SCREEN[p.type]!), "question card"]; // the card around the parts: the shadow step reaches nothing else

/** HELD, REQUESTS.csv line 1584: the two corner rows need the product to read `with`. They switch on by themselves when the
 *  P01 steward's reader is in; before that, P05_RUN_HELD=1 runs them. Shadows (line 848, P02), spacing (line 849, P03) and
 *  borders (no proof run has passed the row yet) switch on when their row is mapped. The button height (S0, file line 2300:
 *  complete or out) switches on when its row names more than the button. */
const RUN_ALL = process.env.P05_RUN_HELD === "1" || process.env.P05_FINAL === "1";
const HELD = !READER.with && !RUN_ALL;
const unmapped = (control: string) => !RUN_ALL && MAP_ROWS.find(r => r.control === SHAPES + control)?.kind !== "look";
const not = (control: string) => `${SHAPES}${control} is not mapped yet`;
const WAITS = (control: string) => `line 1584, ${SHAPES}${control} waits until the product reads "with"`;
const HELD_ITEMS: Record<string, [why: string, held: boolean]> = { B176: [WAITS("corners"), HELD], B178: [not("borders"), unmapped("borders")], B179: [`line 848, ${not("shadows")}`, unmapped("shadows")], B180: [`line 849, ${not("spacing")}`, unmapped("spacing")] };
const HEIGHT = "part-defaults/buttons/exact-sizes/height", HEIGHT_PATH = "button_defaults.min_height_px";
const heightHeld = !RUN_ALL && !MAP_ROWS.some(r => r.control === HEIGHT && r.kind === "look" && rowRoles(r).length > 1);

type Seen = Record<string, (Drawing | null)[]>;
/** `funnel` = the funnel's own theme_json: beside the saved theme it names, or a whole theme of its own. */
type Theme = { dyn?: Obj; looks?: Looks; scales?: Obj; button_defaults?: Obj; funnel?: Obj };

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("the shared shapes of a theme are looks on every part they reach", () => {
  let editor: Editor, bare: Seen, plain: Seen;
  const parts = [...PLAIN.map((entry, i) => part(entry, i + 1)), ...FIXED], roots = [...parts.map(p => `[data-question-id="${p.question_id}"]`), `.lg-question-card:has([data-question-id="${parts[0]!.question_id}"])`]; // each screen has its own card

  /** The screen of all surfaces under a theme, drawn by the base code or by today's. A funnel's own values: the visitor
   *  page gets them merged into the saved theme, as serve.ts does; Studio reads them from the funnel. A funnel with a whole
   *  theme of its own is drawn without a saved theme, and not on the canvas, which this harness draws with the saved theme. */
  async function draw(t: Theme, atBase: boolean): Promise<Seen> {
    const h = await setup(), record = h.record as Obj, inline = !!t.funnel && !t.funnel.theme_id;
    const groups = ["scales", "button_defaults"] as const, before = groups.map(g => record[g]);
    const { theme_json } = h.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(h.funnel.id!) as { theme_json: string | null };
    const write = (json: string | null) => h.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(json, h.funnel.id!);
    const docs = async (theme: Theme, places: readonly Place[]) => {
      for (const g of groups) if (theme[g]) record[g] = theme[g]; else delete record[g];
      const set = lookFixture({ parts, theme: { dyn: theme.dyn ?? {}, looks: theme.looks } }), now = await drawFourPlaces(set, 390), out: Partial<Record<Place, string>> = {};
      for (const place of places) out[place] = atBase ? withScripts(await drawAtBase(set, place, 390), now[place]) : now[place];
      return out;
    };
    const ownPage = async (side: Renderer) => {
      const input = structuredClone(await side.resolve(h.env.DB, h.input.site_quote, { ...h.funnel, theme_json: JSON.stringify(t.funnel) }, h.variant));
      Object.assign(input.sections[0]!.section, { content_json: JSON.stringify({ components: parts }), continue_mode: "button" });
      return side.page(input, null);
    };
    if (t.funnel) write(JSON.stringify(t.funnel));
    try {
      if (!t.funnel) return await measureDocs(roots, await docs(t, PLACES));
      const studio = await docs(t, PLACES.filter(p => p !== "page" && !(inline && p === "canvas")));
      if (!inline) return await measureDocs(roots, { ...studio, ...await docs(withFunnelOwnValues({ id: h.themeId, ...t } as never, t.funnel) as Theme, ["page"]) });
      const today = await ownPage(h.today);
      return await measureDocs(roots, { ...studio, page: atBase ? withScripts(maskCode(await ownPage((await renderers()).base)).text, today) : today });
    } finally { write(theme_json); groups.forEach((g, i) => { if (before[i] === undefined) delete record[g]; else record[g] = before[i]; }); }
  }
  const oldSide = (path: string, value: unknown) => { const t: Theme = {}; put(t, path, value); return draw(t, true); };
  /** What `b` draws otherwise than `a`, as "<part>: <property> …"; what today's code draws otherwise with no setting at all is left out. */
  function faults(a: Seen, b: Seen): string[] {
    const out: string[] = [];
    for (const where of Object.keys(a)) ENTRIES.forEach((entry, i) => {
      const [x, y, x0, y0] = [a[where]![i], b[where]![i], bare[where]![i], plain[where]![i]];
      if (!x || !y) { if (!x !== !y) out.push(`${entry}: drawn on one side only [${where}]`); return; }
      const noise = x0 && y0 ? differences(x0, y0) : new Map<string, string>();
      for (const [what, how] of differences(x, y)) if (!noise.has(what)) out.push(`${entry}: ${what} (${how}) [${where}]`);
    });
    return out;
  }
  const corner = (seen: Seen, entry: string) => seen["page 390"]![ENTRIES.indexOf(entry)]!;
  const reached = (old: Seen) => [...new Set(ENTRIES.filter((_, i) => Object.keys(old).some(w => old[w]![i] && bare[w]![i] && differences(bare[w]![i]!, old[w]![i]!).size)))];

  /** A saved theme with no shapes of its own, used by no funnel. */
  async function newTheme(more: Obj = {}): Promise<string> {
    const { roles, typography: { headline_font, body_font, base_px }, controls: { field_height, button_size, corners } } = (fixture() as unknown as { theme: Obj }).theme as Record<"roles" | "typography" | "controls", Obj>;
    const made = await editor.call("POST", "/themes", { name: "Shapes", roles, typography: { headline_font, body_font, base_px }, controls: { field_height, button_size, corners }, ...more });
    expect(made.status, made.text.slice(0, 300)).toBeLessThan(300);
    return JSON.parse(made.text).item.id;
  }
  /** The theme as stored after one value was picked in the Themes page and saved. */
  async function saved(control: string, pick: { option: string } | { typed: string }, more?: Obj): Promise<Theme> {
    const { page, call } = editor, name = control.includes("/") ? control : SHAPES + control, theme = await newTheme(more);
    const open = async () => {
      await page.goto(`https://studio.test/admin/leadgen/themes?theme=${theme}`);
      await page.locator('[data-insp-screen="part-defaults"]').first().evaluate(el => (el as unknown as { click(): void }).click());
      await page.locator(`[data-insp-control="${name}"]`).first().waitFor({ state: "attached" });
      await page.evaluate("document.querySelectorAll('[data-insp-root] details, [data-insp-entry] details').forEach(d => { d.open = true; })");
      const row = page.locator(`[data-insp-control="${name}"]`).first();
      for (const tab of await page.locator("[data-insp-tab-btn]:visible").all()) { if (await row.isVisible()) break; await tab.click(); }
      return row;
    };
    const row = await open();
    if ("typed" in pick) {
      const box = row.locator("input:not([type=checkbox]):visible").first();
      await box.fill(pick.typed);
      await box.press("Tab");
    } else {
      const chip = row.locator(`[data-insp-option="${pick.option}"]`).first();
      if (await chip.getAttribute("aria-pressed") === "true") return {}; // the theme starts on it
      await chip.click();
    }
    const [reply] = await Promise.all([page.waitForResponse(r => /PATCH|PUT/.test(r.request().method())), page.locator("[data-insp-host-save]").first().click()]);
    expect(reply.status(), `${control}: the save`).toBe(200);
    const again = await open();
    if ("option" in pick) expect(await again.locator(`[data-insp-option="${pick.option}"]`).first().getAttribute("aria-pressed"), `${pick.option}: picked after a reload`).toBe("true");
    else expect(await again.locator("input:not([type=checkbox]):visible").first().inputValue(), "shown after a reload").toBe(pick.typed);
    const { dyn, looks, scales, button_defaults } = JSON.parse((await call("GET", `/themes/${theme}`)).text).item as Theme;
    return { dyn, looks, scales, button_defaults };
  }
  /** The setting is a look now: its old place is empty. */
  function isLook(t: Theme, path: string) {
    expect(path.split(".").reduce<any>((o, k) => o?.[k], t), `${path} is still stored`).toBeUndefined();
    expect(Object.keys(t.looks ?? {}), "the theme's looks").not.toEqual([]);
  }

  beforeAll(async () => {
    editor = await startEditor();
    bare = await draw({}, true);
    plain = await draw({}, false);
    for (const seen of [bare, plain]) expect(Object.keys(seen).flatMap(w => ENTRIES.filter((_, i) => !seen[w]![i]).map(e => `${e} [${w}]`)), "parts that are not drawn").toEqual([]);
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); await closePages(); });

  for (const [item, control, path, options] of CONTROLS) it.skipIf(HELD_ITEMS[item]?.[1])(`${HELD_ITEMS[item]?.[1] ? `HELD ${HELD_ITEMS[item]![0]} · ` : ""}${item} ${control}: every step is saved as a look and draws on every part the old step reached`, async () => {
    const wrong: string[] = [], parts = new Set<string>();
    for (const [option, value] of Object.entries(options)) {
      const t = await saved(control, { option }), old = await oldSide(path, value), now = await draw(t, false);
      reached(old).forEach(p => parts.add(p));
      if (Object.keys(t).length) isLook(t, path);
      wrong.push(...faults(old, now).map(f => `${option} · ${f}`));
    }
    expect(parts.size, `parts the old setting reached: ${[...parts].join(", ")}`).toBeGreaterThan(0);
    expect(wrong.slice(0, 20), `${wrong.length} differences`).toEqual([]);
  }, TIMEOUT);

  it.skipIf(HELD)(`${HELD ? `HELD ${WAITS(EXACT)} · ` : ""}B177 the exact size: it draws what the step of the same size draws, on every part`, async () => {
    const old = await oldSide("dyn.shape.corners", "round");
    const px = differences(corner(bare, "fixture button"), corner(old, "fixture button")), size = /→ (\d+)px/.exec([...px].find(([what]) => what.startsWith("border-top-left-radius"))?.[1] ?? "")?.[1];
    expect(size, "the Round step's size on a button").toBeDefined();
    const t = await saved(EXACT, { typed: size! });
    isLook(t, "dyn.shape.radius_px");
    const now = await draw(t, false);
    expect(faults(old, now).slice(0, 20), "against the old step").toEqual([]);
    expect(faults(await oldSide("dyn.shape.radius_px", Number(size)), now).slice(0, 20), "against the old exact size").toEqual([]);
  }, TIMEOUT);

  it.skipIf(heightHeld)(`${heightHeld ? `HELD ${HEIGHT} names only the button (S0, line 2300) · ` : ""}the buttons' exact height: it draws on every part the old one reached, the fields too`, async () => {
    const old = await oldSide(HEIGHT_PATH, 90);
    expect(reached(old), "parts the old height reached").toEqual(expect.arrayContaining(["part-email", "fixture button"]));
    const t = await saved(HEIGHT, { typed: "90" });
    isLook(t, HEIGHT_PATH);
    expect(faults(old, await draw(t, false)).slice(0, 20)).toEqual([]);
  }, TIMEOUT);

  // S0's answer in REQUESTS.csv file line 1854: a button with a corner of its own keeps it when the shared corner becomes a
  // look. What wins over what is the old drawing's own (measured 23 Dec on the base), and `own` names it: the step on the
  // saved theme also holds the answers drawn as buttons, and a step in a funnel's whole theme gives way to the shared
  // corner everywhere. HELD with the two rows (line 1584, HELD above).
  const ROUND = { shape: { corners: "round" } }, BUTTONS = ["part-choice", "fixture answers", "fixture button"], CONTINUE = ["fixture button"];
  /** The old drawing: only `own` draws another corner than the shared one, which does reach the rest. */
  function whoseCorner(old: Seen, shared: Seen, none: Seen, own: string[]) {
    const other = (a: Seen, b: Seen) => ENTRIES.filter(e => e !== "question card" && [...differences(corner(a, e), corner(b, e)).keys()].some(k => k.startsWith("border-top-left-radius")));
    expect(other(shared, old).sort(), "parts with a corner of their own").toEqual([...own].sort());
    expect(other(none, shared), "the shared corner reaches").toEqual(expect.arrayContaining(["part-choice", "part-email", "fixture answers", "fixture email", "fixture button"]));
  }
  describe.skipIf(HELD)(`${HELD ? `HELD ${WAITS("corners")} · ` : ""}B176, B177: a button's own corner beside the shared one`, () => {
    it.each<[string, Obj, Obj | null, string[]]>([
      ["the step on the saved theme", { dyn: { button_defaults: { radius: "xl" } } }, null, BUTTONS],
      ["the exact size on the saved theme", { button_defaults: { radius_px: 24 } }, null, CONTINUE],
      ["the exact size on a funnel beside its saved theme", {}, { button_defaults: { radius_px: 24 } }, CONTINUE],
    ])("%s", async (_name, more, beside, own) => {
      const funnel = beside ? { theme_id: (await setup()).themeId, ...beside } : undefined;
      // The base commit does not know a funnel's own values yet, so there today's code draws the old settings.
      const old = (shape: Obj) => draw({ ...more, dyn: { ...more.dyn, shape }, funnel }, !beside), atBase = await old(ROUND.shape);
      whoseCorner(atBase, await draw({ dyn: ROUND }, true), bare, own);
      const t = await saved("corners", { option: "Round" }, more);
      isLook(t, "dyn.shape.corners");
      expect(faults(atBase, await draw({ ...t, funnel }, false)).slice(0, 20), "Round").toEqual([]);
      const exact = await saved(EXACT, { typed: "14" }, more);
      isLook(exact, "dyn.shape.radius_px");
      expect(faults(await old({ radius_px: 14 }), await draw({ ...exact, funnel }, false)).slice(0, 20), "14 px").toEqual([]);
    }, TIMEOUT);

    // The Themes page cannot open a funnel without a saved theme: the product's own rows give the looks.
    it.each<[string, Obj, string[]]>([["step", { radius: "xl" }, []], ["exact size", { radius_px: 24 }, CONTINUE]])("the %s in a funnel's whole theme of its own", async (_name, button_defaults, own) => {
      const inline = { palette: {}, button_defaults, dyn: ROUND }, old = await draw({ funnel: inline }, true);
      whoseCorner(old, await draw({ funnel: { palette: {}, dyn: ROUND } }, true), await draw({ funnel: { palette: {} } }, true), own);
      const rows = MAP_ROWS.filter(r => r.control === SHAPES + "corners");
      const looks = Object.fromEntries(LOOK_ROLES.map(role => [role, effectiveLook(role, { old: { funnel: { theme: inline } }, rows })] as const).filter(([, v]) => Object.keys(v).length));
      expect(Object.keys(looks), "the shared corner is a look").not.toEqual([]);
      expect(faults(old, await draw({ funnel: { palette: {}, button_defaults, looks } }, false)).slice(0, 20)).toEqual([]);
    }, TIMEOUT);

    // REQUESTS.csv line 1896: the button's own step, with no shared corner stored, also draws on answers drawn as buttons.
    it("the button's step alone: Continue and the answers drawn as buttons take it, picture answers do not", async () => {
      const old = await oldSide("dyn.button_defaults.radius", "xl");
      const took = ENTRIES.filter(e => [...differences(corner(bare, e), corner(old, e)).keys()].some(k => k.startsWith("border-top-left-radius")));
      expect(took.sort(), "the parts with the step's corner").toEqual([...BUTTONS].sort());
      const t = await saved("part-defaults/buttons/corners", { option: "Extra large" });
      isLook(t, "dyn.button_defaults.radius");
      expect(faults(old, await draw(t, false)).slice(0, 20)).toEqual([]);
    }, TIMEOUT);

    // Planted by hand on the step of the saved theme, where the button and the answers keep 20 px.
    it("planted: the shared corner written on the button, or left out on the fields, is named", async () => {
      const own = { button_defaults: { radius: "xl" } }, old = await draw({ dyn: { ...own, ...ROUND } }, true);
      const at = async (looks: Obj) => faults(old, await draw({ dyn: own, looks: looks as Looks }, false)).filter(f => /: border-top-left-radius/.test(f)).map(f => f.split(":")[0]!);
      const nine = { "box.corners.all": 9 }, rest = { info_card: nine, picture: nine };
      expect(await at({ ...rest, input: nine }), "the fields and the button as they were").not.toEqual(expect.arrayContaining(["part-email"]));
      expect(await at({ ...rest, input: nine, button: nine }), "on the button too").toContain("fixture button");
      expect(await at(rest), "not on the fields").toContain("part-email");
    }, TIMEOUT);
  });

  // The same comparison with looks written by hand: whole it says nothing about that part, with the fault it names it.
  const all = (key: string, value: number): Obj => Object.fromEntries(["button", "answer_card", "input", "info_card", "picture"].map(role => [role, { [key]: value }]));
  it("planted: one element kind missing, a border on one kind only, another size, a step not drawn → each is named", async () => {
    const pill = await oldSide("dyn.shape.corners", "pill"), corner = (list: string[], entry: string) => list.filter(f => f.startsWith(`${entry}: border-top-left-radius`));
    const whole = all("box.corners.all", 999), { input: _i, ...missing } = whole;
    expect(corner(faults(pill, await draw({ looks: whole as Looks }, false)), "part-email"), "whole").toEqual([]);
    expect(corner(faults(pill, await draw({ looks: missing as Looks }, false)), "part-email"), "B176: no input").not.toEqual([]);
    expect(corner(faults(pill, await draw({ looks: all("box.corners.all", 9) as Looks }, false)), "part-email"), "B177: another size").not.toEqual([]);
    const thick = await oldSide("dyn.shape.border", "thick"), { button } = all("box.border.width", 3);
    expect(faults(thick, await draw({ looks: { button } as Looks }, false)).filter(f => f.startsWith("part-email: border-")), "B178: buttons only").not.toEqual([]);
    for (const [item, path, value] of [["B179", "scales.shadow", "high"], ["B180", "scales.spacing", "roomy"]] as const) {
      expect(faults(await oldSide(path, value), await draw({}, false)), `${item}: ${value} not drawn`).not.toEqual([]);
    }
  }, TIMEOUT);
});
