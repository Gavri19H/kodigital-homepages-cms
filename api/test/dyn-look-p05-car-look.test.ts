// P05 (TA2), S0's rule in REQUESTS line 2372, beside P06's dyn-look-p06-car-marker.test.ts: a funnel's shared Car look
// can hold a text colour, which only the Car dropdown has. Every other Car question leaves out that one setting and draws
// the rest. Here: the look stored as one whole group (and, on cards and pictures, setting by setting), Car questions
// shown as cards and as pictures, the hidden small line, a look with only a text colour, the dropdown, and no shared look.
// Drawn on the visitor page by the real renderers, as in P06's file; the answer is picked with a real click.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WIDTHS, close, dressed, goTo, html, opened, type Look, type Obj, type Width } from "./helpers/p06-element";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { applyPartLooksToNodes } from "../src/public/leadgen/dynamic/r6-m02/looks";
import type { Check7Harness } from "./helpers/dyn-look-check7-pages";
// Runs in the page; the tests' type check has no browser types.
declare const getComputedStyle: (el: unknown, pseudo?: string) => { content: string; backgroundColor: string; boxShadow: string; color: string; display: string };

const TIMEOUT = 300_000, GROUP = "props.dyn.field_appearance";
const KINDS = { "car-buttons": "ButtonAnswerGroup", "car-cards": "IconCardAnswerGrid", "car-pictures": "ImageCardAnswerGrid", "car-list": "DropdownQuestion" } as const;
type Kind = keyof typeof KINDS;
const SHOWN = ["car-buttons", "car-cards", "car-pictures"] as const;
const question = (name: Kind): Obj => ({ type: KINDS[name], question_id: "q_" + name.replace("-", "_"), internal_field: name.replace("-", "_"), answer_type: "enum",
  choices: [{ label: "Toyota", value: "448", analytics_id: "448" }, { label: "Honda", value: "474", analytics_id: "474" }],
  props: { choice_source: "vehicle", vehicle_asks: "make", ...(name === "car-list" ? {} : { vehicle_featured_makes: [448, 474] }) } });
const CARS: Obj = {
  "vehicles/live.json": { snapshot: "2026-10-05" },
  "vehicles/2026-10-05/makes.json": { snapshot: "2026-10-05", makes: [
    { make_id: 460, name: "Ford", slug: "ford" }, { make_id: 474, name: "Honda", slug: "honda" }, { make_id: 448, name: "Toyota", slug: "toyota" }] },
};
let h: Check7Harness;
beforeAll(async () => {
  h = await dressed({}, {}, (Object.keys(KINDS) as Kind[]).map(name => ({ name, mode: "page" as const, components: [question(name)] })));
  resetVehicleStoreMemo();
  h.env.MEDIA = { get: async (key: string) => key in CARS ? { text: async () => JSON.stringify(CARS[key]), httpEtag: '"t"' } : null } as unknown as typeof h.env.MEDIA;
}, TIMEOUT);
afterAll(close, TIMEOUT);

type Settings = Readonly<Record<string, Look>>;
/** The two ways a shared look is stored: setting by setting, or the whole group. */
const FORMS = { "setting by setting": (s: Settings): Obj => Object.fromEntries(Object.entries(s).map(([k, v]) => [`${GROUP}.${k}`, v])), "as one group": (s: Settings): Obj => ({ [GROUP]: s }) };

/** What a person sees of the question with this shared Car look (none = the funnel has no shared look). */
async function seen(name: Kind, width: Width, look?: Obj): Promise<Record<string, string>> {
  const stage = h.everyPart!, quote = stage.funnel.quote_id;
  h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='part_looks'").run(quote);
  if (look) h.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'part_looks', ?)").run(quote, JSON.stringify({ "part-car": look }));
  const popups = stage.input.popups;
  stage.input = await h.today.resolve(h.env.DB, h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=?").get(quote), stage.funnel, stage.variant);
  if (popups) stage.input.popups = popups;
  const page = await opened(await html(h, "page", name), width);
  try {
    const own = `[data-lg-section-id="${String(stage.sections.find(s => s.section_name === name)!.public_id)}"]`;
    await goTo(page, own);
    if (name === "car-list") {
      const list = page.locator(`${own} [data-lg-vehicle] select`).filter({ visible: true }).first();
      if (!await list.count()) throw new Error(`NOT DRAWN (not a red): ${name} at ${width}`);
      return { text: await list.evaluate(el => getComputedStyle(el).color) };
    }
    const button = page.locator(`${own} [data-lg-vehicle] button[data-lg-choice]`).filter({ visible: true }).first();
    if (!await button.count()) throw new Error(`NOT DRAWN (not a red): ${name} at ${width}`);
    await button.click();
    await button.and(page.locator(":is(.lg-selected,[data-selected='true'],[aria-checked='true'])")).waitFor({ state: "attached", timeout: 3000 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    return await button.evaluate(el => {
      const css = getComputedStyle(el), icon = el.querySelector(".lg-card-icon");
      const drawn = { tick: getComputedStyle(el, "::after").content, fill: css.backgroundColor, ring: css.boxShadow,
        icon: icon ? getComputedStyle(icon).color : getComputedStyle(el, "::before").backgroundColor,
        text: getComputedStyle(el.querySelector(".lg-answer-label,.lg-card-title") ?? el).color };
      // The car list has no small lines and the public page drops typed ones (config-dto.ts), so no visitor page draws one
      // on a Car question. One is put on the drawn answer to read whether the look hides it.
      const small = el.appendChild(el.ownerDocument.createElement("span"));
      small.className = "lg-card-desc";
      small.textContent = "Small line";
      return { ...drawn, small: getComputedStyle(small).display === "none" ? "hidden" : "shown" };
    });
  } finally { await page.close(); }
}

describe.each(SHOWN)("%s under a shared Car look with a text colour", name => {
  // Buttons, setting by setting: P06's file, all but the small line.
  const forms = (Object.keys(FORMS) as (keyof typeof FORMS)[]).filter(form => name !== "car-buttons" || form === "as one group");
  describe.each(WIDTHS)("%i", width => {
    it.each(["tick", "outline", "filled"].flatMap(marker => forms.map(form => [marker, form] as const)))("%s marker and icon colour stay, stored %s", async (marker, form) => {
      const rest = { marker, icon_colour: "error" }, none = await seen(name, width), alone = await seen(name, width, FORMS[form](rest));
      const part = marker === "tick" ? "tick" : marker === "outline" ? "ring" : "fill";
      expect(alone[part], `the ${marker} marker alone is drawn`).not.toBe(none[part]);
      expect(alone.icon, "the icon colour alone is drawn").not.toBe(none.icon);
      // Everything as without the text colour, the text too: it is left out, not drawn.
      expect(await seen(name, width, FORMS[form]({ ...rest, text_colour: "success" }))).toEqual(alone);
    }, TIMEOUT);

    it.each(Object.keys(FORMS) as (keyof typeof FORMS)[])("the small line stays hidden, stored %s", async form => {
      expect((await seen(name, width)).small, "without a shared look").toBe("shown");
      expect((await seen(name, width, FORMS[form]({ subtitles: false }))).small, "hidden alone").toBe("hidden");
      expect((await seen(name, width, FORMS[form]({ subtitles: false, text_colour: "success" }))).small, "hidden beside a text colour").toBe("hidden");
    }, TIMEOUT);

    it.each(Object.keys(FORMS) as (keyof typeof FORMS)[])("only a text colour, stored %s: as with no shared look", async form => {
      expect(await seen(name, width, FORMS[form]({ text_colour: "success" }))).toEqual(await seen(name, width));
    }, TIMEOUT);
  });
});

describe.each(WIDTHS)("the Car dropdown %i", width => {
  it.each(Object.keys(FORMS) as (keyof typeof FORMS)[])("keeps its text colour, alone and beside a marker, stored %s", async form => {
    const none = await seen("car-list", width), alone = await seen("car-list", width, FORMS[form]({ text_colour: "success" }));
    expect(alone.text).not.toBe(none.text);
    expect(await seen("car-list", width, FORMS[form]({ text_colour: "success", marker: "tick" }))).toEqual(alone);
  }, TIMEOUT);
});

describe("the funnel's parts in memory", () => {
  const nodes = (Object.keys(KINDS) as Kind[]).map(question);
  it.each<[string, unknown]>([["no shared look", undefined], ["an empty one", {}], ["another kind of part's", { "part-headline": { "props.dyn.text_look.align": "center" } }]])("%s → the very same list", (_what, looks) => {
    expect(applyPartLooksToNodes(nodes, looks)).toBe(nodes);
  });
});
