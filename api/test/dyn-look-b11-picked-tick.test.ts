// S2-B11 (S0 X56): the picked ✓ on picture-answer cards has one owner. The look value answer_card state.picked.tick
// draws it (look/css.ts TICK on the label RoleElement.tick names); the saved theme's dyn.card_look.selected_tick draws
// it when no look value is stored anywhere. Precedence part look > funnel look > saved theme field (draw-api §3).
// Measured in Chromium on the fixture funnel's picture-answer part (check 7's harness: real admin and page renderers):
// 1. Label style proof, visitor page, 390 and 1280, for Plain, Pill and Band: (a) look "show" with the field off draws
//    as the field on with no look; (b) look "hide" with the field on draws as the field off with no look. The picked
//    card's label box, its text, and its ::before / ::after (content, width, flex, float, margins, padding) are read;
//    the drawn boxes must match, and every computed difference is printed with its numbers (b11_diff lines).
// 2. The four precedence cases in page, canvas, preview and Play at 390 and 1280.
// 3. Planted: a drawing that writes only the custom property (--lg-look-tick) is flagged (no ✓ drawn).
// 4. Known differences (G2, KNOWN): Band's picked card colours follow the theme field, asserted as named and printed.
// Neutral values only.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { LOOK_SCOPE, ROLES, lookCss, type RoleDef } from "../src/public/leadgen/look/index";
import { PLACES, drawPlace, setup, teardown, type Check7Harness, type Place } from "./helpers/dyn-look-check7-pages";

const TIMEOUT = 300_000;
const WIDTHS = [390, 1280] as const;
const hasBrowser = existsSync(chromium.executablePath());
const test = hasBrowser ? it : it.skip;
const THEMES_KEY = "lg-funnel-themes";
const KEY = "state.picked.tick";
const GRID = '[data-component-type="ImageCardAnswerGrid"]';
type Obj = Record<string, unknown>;
type Tick = "show" | "hide";
type Label = "plain" | "pill" | "band";

let browser: Promise<Browser> | undefined;
afterAll(async () => {
  await (await browser?.catch(() => undefined))?.close();
  await teardown();
}, TIMEOUT);

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
/** Every ImageCardAnswerGrid node of a section's content JSON given `look` (undefined = none). */
function withPartLook(content: string, look: Obj | undefined): string {
  const doc = JSON.parse(content) as unknown;
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!isObj(node)) return;
    if (node.type === "ImageCardAnswerGrid") { if (look) node.look = look; else delete node.look; }
    for (const value of Object.values(node)) if (Array.isArray(value) || isObj(value)) walk(value);
  };
  walk(doc);
  return JSON.stringify(doc);
}

interface Case {
  /** The saved theme's card look (dyn.card_look); the field ON = selected_tick true. */
  card: Obj;
  /** Saved theme looks (answer_card), funnel looks (theme_json.looks.answer_card), part look (node.look.answer_card). */
  theme?: Tick; funnel?: Tick; part?: Tick;
}

/** One place drawn with the case stored: the saved theme in the themes store (and passed to the page), the funnel's
 *  theme_json looks in the database (and the page input), the part look on every picture-answer node. */
async function draw(h: Check7Harness, place: Place, c: Case): Promise<string> {
  const record: Obj = structuredClone(h.record);
  record.dyn = { ...(isObj(record.dyn) ? record.dyn : {}), card_look: c.card };
  if (c.theme) record.looks = { answer_card: { [KEY]: c.theme } };
  else delete record.looks;
  h.store.set(THEMES_KEY, JSON.stringify({ ...(JSON.parse(h.themesJson) as Obj), [h.themeId]: record }));
  const stored = String(h.funnel.theme_json ?? "{}");
  const own = JSON.parse(stored || "{}") as Obj;
  const themeJson = JSON.stringify(c.funnel ? { ...own, looks: { answer_card: { [KEY]: c.funnel } } } : own);
  const part = c.part ? { answer_card: { [KEY]: c.part } } : undefined;
  const contents = h.sections.map(s => s.content_json);
  h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(themeJson, h.funnel.id);
  try {
    h.sections.forEach(s => { s.content_json = withPartLook(String(s.content_json), part); });
    if (place !== "page") return await drawPlace(h, place, record, "answer_card");
    for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
    const input = structuredClone(h.input) as unknown as { funnel: Obj; sections: { section: Obj }[] };
    input.funnel.theme_json = themeJson;
    for (const s of input.sections) s.section.content_json = withPartLook(String(s.section.content_json), part);
    return h.today.page(input as unknown as Check7Harness["input"], record);
  } finally {
    h.sections.forEach((s, i) => { s.content_json = contents[i]!; });
    h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(stored, h.funnel.id);
    h.store.set(THEMES_KEY, h.themesJson);
  }
}

interface Drawn {
  found: boolean; content: string; tick: boolean; label: number[]; text: number[]; card: number[];
  before: Record<string, string>; after: Record<string, string>; labelCss: Record<string, string>; cardCss: Record<string, string>;
}
const PROPS = ["content", "display", "width", "height", "flex-grow", "flex-shrink", "flex-basis", "float", "margin-left",
  "margin-right", "margin-top", "margin-bottom", "padding-left", "padding-right", "padding-top", "padding-bottom",
  "white-space", "text-align"];
const CARD_PROPS = ["border-top-color", "border-top-width", "box-shadow", "background-color", "padding-left", "padding-bottom"];

/** In the page: the first picture-answer card (its screen shown as the visitor reaches it) put in the picked state as
 *  the visitor runtime does (.lg-selected, aria-checked), and its label measured. */
function measureInPage(arg: { grid: string; props: string[]; cardProps: string[] }): Drawn {
  const w = globalThis as unknown as {
    document: { querySelector(s: string): any; querySelectorAll(s: string): any[]; createRange(): any };
    getComputedStyle(el: unknown, pseudo?: string | null): { getPropertyValue(p: string): string };
  };
  const doc = w.document;
  const card = doc.querySelector(`${arg.grid} > .lg-card:has(> .lg-card-img + .lg-card-title)`);
  const none: Drawn = { found: false, content: "", tick: false, label: [], text: [], card: [], before: {}, after: {}, labelCss: {}, cardCss: {} };
  if (!card) return none;
  const screen = card.closest("[data-lg-section]");
  if (screen?.hidden) for (const s of doc.querySelectorAll("[data-lg-section]")) if (s.parentElement === screen.parentElement) s.hidden = s !== screen;
  for (const other of card.parentElement.children) { other.classList.remove("lg-selected"); other.setAttribute("aria-checked", "false"); }
  card.classList.add("lg-selected");
  card.setAttribute("aria-checked", "true");
  const label = card.querySelector(":scope > .lg-card-img + .lg-card-title");
  const box = (r: { left: number; top: number; width: number; height: number }) => [r.left, r.top, r.width, r.height].map(n => Math.round(n * 100) / 100);
  const read = (pseudo: string | null) => Object.fromEntries(arg.props.map(p => [p, w.getComputedStyle(label, pseudo).getPropertyValue(p)]));
  const range = doc.createRange();
  range.selectNodeContents(label);
  const content = w.getComputedStyle(label, "::after").getPropertyValue("content");
  return { found: true, content, tick: content.includes("✓"), label: box(label.getBoundingClientRect()),
    text: box(range.getBoundingClientRect()), card: box(card.getBoundingClientRect()),
    before: read("::before"), after: read("::after"), labelCss: read(null),
    cardCss: Object.fromEntries(arg.cardProps.map(p => [p, w.getComputedStyle(card).getPropertyValue(p)])) };
}

async function measure(html: string, width: number): Promise<Drawn> {
  const page: Page = await (await (browser ??= chromium.launch())).newPage({ viewport: { width, height: 900 } });
  try {
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await page.setContent(html, { waitUntil: "load" });
    // Sent as text with a no-op __name in scope (esbuild keeps inner function names by wrapping them in __name).
    const run = `((__name) => (${measureInPage.toString()})(${JSON.stringify({ grid: GRID, props: PROPS, cardProps: CARD_PROPS })}))((f) => f)`;
    await page.evaluate(run);
    await page.waitForTimeout(400);
    return await page.evaluate(run) as Drawn;
  } finally { await page.close(); }
}

/** Computed differences between two drawings, as "<where> <prop>: <a> vs <b>". */
function diffs(a: Drawn, b: Drawn): string[] {
  const out: string[] = [];
  for (const where of ["before", "after", "labelCss", "cardCss"] as const) {
    for (const p of where === "cardCss" ? CARD_PROPS : PROPS) {
      if (a[where][p] !== b[where][p]) out.push(`${where} ${p}: ${JSON.stringify(a[where][p])} vs ${JSON.stringify(b[where][p])}`);
    }
  }
  return out;
}

const LABELS: readonly Label[] = ["plain", "pill", "band"];
describe("label style proof: the look draws as the theme field (visitor page)", () => {
  for (const label of LABELS) {
    for (const width of WIDTHS) {
      test(`${label} ${width}: (a) show with the field off = the field on; (b) hide with the field on = the field off`, async () => {
        const h = await setup();
        const on = { label, selected_tick: true }, off = { label, selected_tick: false };
        const [fieldOn, showOff, fieldOff, hideOn] = [
          await measure(await draw(h, "page", { card: on }), width),
          await measure(await draw(h, "page", { card: off, theme: "show" }), width),
          await measure(await draw(h, "page", { card: off }), width),
          await measure(await draw(h, "page", { card: on, theme: "hide" }), width),
        ];
        for (const d of [fieldOn, showOff, fieldOff, hideOn]) expect(d.found, "a picture-answer card is drawn").toBe(true);
        const a = diffs(fieldOn, showOff), b = diffs(fieldOff, hideOn);
        console.log(`b11_proof ${label} ${width} (a) field-on label ${fieldOn.label} text ${fieldOn.text} card ${fieldOn.card} | show label ${showOff.label} text ${showOff.text} card ${showOff.card}`);
        console.log(`b11_proof ${label} ${width} (b) field-off label ${fieldOff.label} text ${fieldOff.text} card ${fieldOff.card} | hide label ${hideOn.label} text ${hideOn.text} card ${hideOn.card}`);
        for (const d of a) console.log(`b11_diff ${label} ${width} (a) ${d}`);
        for (const d of b) console.log(`b11_diff ${label} ${width} (b) ${d}`);
        expect(fieldOn.tick && showOff.tick, "both draw the tick").toBe(true);
        expect(fieldOff.tick || hideOn.tick, "neither draws the tick").toBe(false);
        expect({ label: showOff.label, text: showOff.text, card: showOff.card }, "(a) the same boxes")
          .toEqual({ label: fieldOn.label, text: fieldOn.text, card: fieldOn.card });
        expect({ label: hideOn.label, text: hideOn.text, card: hideOn.card }, "(b) the same boxes")
          .toEqual({ label: fieldOff.label, text: fieldOff.text, card: fieldOff.card });
      }, TIMEOUT);
    }
  }
});

// S0: "if one can't draw the same, say so, don't hide it". Named known differences (G2): today's drawing is asserted
// as named and printed (b11_known); a case fails once the two draw the same, so the name cannot go stale.
const G2_BAND_CARD = "G2: Band's picked card colours follow the theme field (answer-cards.ts card rule cannot read the look tick)";
const KNOWN: Readonly<Record<string, { reason: string; show: Record<string, string>; field: Record<string, string> }>> = {
  ...Object.fromEntries(WIDTHS.map(width => [`band ${width} picked card colours`, { reason: G2_BAND_CARD,
    show: { "background-color": "rgb(237, 244, 251)", "border-top-color": "rgb(15, 31, 61)" },
    field: { "background-color": "rgb(255, 255, 255)", "border-top-color": "rgba(0, 0, 0, 0)" } }])),
};
describe("known differences (G2)", () => {
  for (const width of WIDTHS) {
    const name = `band ${width} picked card colours`;
    test(`${name}: look show with the field off vs the field on (${KNOWN[name]!.reason})`, async () => {
      const known = KNOWN[name]!;
      const h = await setup();
      const fieldOn = await measure(await draw(h, "page", { card: { label: "band", selected_tick: true } }), width);
      const showOff = await measure(await draw(h, "page", { card: { label: "band", selected_tick: false }, theme: "show" }), width);
      const pick = (d: Drawn) => Object.fromEntries(Object.keys(known.show).map(p => [p, d.cardCss[p]]));
      const [show, field] = [pick(showOff), pick(fieldOn)];
      if (JSON.stringify(show) === JSON.stringify(field)) {
        throw new Error(`${name}: a named known difference now draws the same (${JSON.stringify(show)}); take it out of KNOWN (${known.reason})`);
      }
      console.log(`b11_known ${name}: look show, field off ${JSON.stringify(show)} vs field on ${JSON.stringify(field)}: ${known.reason}`);
      expect({ show, field }, known.reason).toEqual({ show: known.show, field: known.field });
    }, TIMEOUT);
  }
});

const CASES: readonly { name: string; c: Case; tick: boolean }[] = [
  { name: "(i) theme field on, no look", c: { card: { selected_tick: true } }, tick: true },
  { name: "(ii) part look hide over the theme field on", c: { card: { selected_tick: true }, part: "hide" }, tick: false },
  { name: "(iii) funnel look show over the theme field off", c: { card: { selected_tick: false }, funnel: "show" }, tick: true },
  { name: "(iv) part look hide over funnel look show", c: { card: { selected_tick: false }, funnel: "show", part: "hide" }, tick: false },
];
describe("precedence: part look > funnel look > saved theme field, in the four places", () => {
  for (const { name, c, tick } of CASES) {
    for (const place of PLACES) {
      for (const width of WIDTHS) {
        test(`${name}: ${place} ${width} ${tick ? "draws the tick" : "draws no tick"}`, async () => {
          const h = await setup();
          const drawn = await measure(await draw(h, place, c), width);
          expect(drawn.found, `a picture-answer card is drawn in ${place}`).toBe(true);
          expect(drawn.tick, `::after content ${drawn.content}`).toBe(tick);
        }, TIMEOUT);
      }
    }
  }
});

// A drawing that writes only the custom property: the page whose look sheet is a lookCss copy over roles that name no
// tick label (state.picked.tick then writes --lg-look-tick and nothing else) must show no tick, so the check above
// flags it.
describe("planted", () => {
  for (const width of WIDTHS) {
    test(`a look sheet writing only --lg-look-tick is flagged (page ${width})`, async () => {
      const h = await setup();
      const { breakpoints } = h.today.design(h.variant.funnel_design_id as string | null);
      const looks = { answer_card: { [KEY]: "show" } } as const;
      const noTick: RoleDef[] = ROLES.map(r => ({ ...r, elements: r.elements.map(({ tick: _tick, ...e }) => e) }));
      const real = lookCss(LOOK_SCOPE, looks, breakpoints);
      const planted = lookCss(LOOK_SCOPE, looks, breakpoints, { roles: noTick });
      expect(planted).toContain("--lg-look-tick:show");
      expect(planted).not.toContain("\\2713");
      const html = await draw(h, "page", { card: { selected_tick: false }, funnel: "show" });
      expect(html.split(real).length - 1, "the page carries the look sheet the writer draws").toBe(1);
      expect((await measure(html, width)).tick).toBe(true);
      const red = await measure(html.replace(real, planted), width);
      expect(red.found).toBe(true);
      expect(red.tick, "only the custom property: no tick drawn, flagged").toBe(false);
    }, TIMEOUT);
  }
});
