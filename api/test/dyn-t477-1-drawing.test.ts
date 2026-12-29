// Reuse the private B11 drawing and computed-style probes verbatim. No tolerated differences.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, describe, it } from "vitest";
import { PLACES, drawPlace, setup, teardown, type Check7Harness, type Place } from "./helpers/dyn-look-check7-pages";

const TIMEOUT = 300_000;
const WIDTHS = [390, 1280] as const;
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

for (const [index, place] of PLACES.entries()) {
  describe("piece " + (3 + index), () => {
    for (const width of WIDTHS) {
      it(`T477.1-21 P01:CRA-103 strict picked tick twins ${place} ${width}`, async () => {
        const h = await setup();
        const errors: string[] = [];
        for (const label of LABELS) for (const tick of [true, false]) {
          const field = await measure(await draw(h, place, { card: { label, selected_tick: tick } }), width);
          const look = await measure(await draw(h, place, {
            card: { label, selected_tick: !tick }, theme: tick ? "show" : "hide",
          }), width);
          const diff = diffs(field, look);
          if (!field.found || !look.found || field.tick !== tick || look.tick !== tick)
            errors.push(`${label} field/look saw ${field.tick}/${look.tick}, expected both ${tick}`);
          for (const key of ["label", "text", "card"] as const)
            if (JSON.stringify(field[key]) !== JSON.stringify(look[key])) diff.push(`${key} ${field[key]} vs ${look[key]}`);
          if (diff.length) errors.push(`${label} ${tick} expected identical field/look, saw ${diff.join(", ")}`);
        }
        if (errors.length) throw Error(errors.join(" | "));
      }, TIMEOUT);
    }
  });
}
