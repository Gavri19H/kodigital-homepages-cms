// T108: the numbers under the Scale stand on one line, at their places on the bar, for the visitor and in the canvas, the
// Preview and Play. A real Chromium over the real admin and visitor routers and one store (T41's stage); no stand-ins.
// Every digit is measured by a Range of its own, in the document it is drawn in: the box of a number doesn't show that its
// digits are stacked. Rows 7 and 8 save by hand; after each, rows 1 to 6 are gone through again with the new expectation.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canvas, closePreview, eyes, go_on, openStage, pick, picture, play, stored, tab, text, visitor, type Frame, type Obj, type Page, type Stage, type Tab } from "./helpers/t41-stage";
import { editSection, go } from "./helpers/t39-stage";
declare const document: any, NodeFilter: any, innerWidth: number; // eslint-disable-line @typescript-eslint/no-explicit-any

type Side = "left" | "centre" | "right";
interface Mark { words: string; digits: { x: number; right: number; y: number; bottom: number }[] }
interface Drawn { wide: number; scale: number; bar: { x: number; right: number; y: number; bottom: number }; numbers: Mark[]; labels: Mark[] }
/** [number, how it stands, where on the bar in %]; null = the numbers are off. */
type Expected = [string, Side, number][] | null;
const TO_100: Expected = [["0", "left", 0], ["50", "centre", 50], ["100", "right", 100]];
const TO_125: Expected = [["0", "left", 0], ["50", "centre", 40], ["100", "centre", 80], ["125", "right", 100]];
const PIXEL = 0.5; // nearest pixel
const PHONE = 390, DESKTOP = 1280, WINDOW = 1280, SLOW = 90_000;
const CONTENT = "part-scale/content/", ZONE_LABELS = "part-scale/style/zone-labels";

let s: Stage, quote: string, funnel: string, result: string, qid: string;

/** The Scale that shows in this document, or null while there is none. */
const measure = (f: Frame): Promise<Drawn | null> => f.evaluate(() => {
  const shows = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length > 0;
  const bar = [...document.querySelectorAll("[data-lg-dyn-scale-bar]")].find(shows);
  if (!bar) return null;
  const part = bar.closest('[data-component-type="Visual"]'), zones = [...part.querySelectorAll("[data-lg-dyn-scale-zone]")];
  const box = (r: any) => ({ x: r.left, right: r.right, y: r.top, bottom: r.bottom });
  const numbers: any[] = [], labels: any[] = [], walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const words = node.data.trim(), label = zones.some((z: any) => z.contains(node));
    if (!words || !shows(node.parentElement) || (!label && !/^\d+$/.test(words))) continue;
    const digits = [...node.data].flatMap((c: string, i: number) => {
      if (!c.trim()) return [];
      const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
      return [box(range.getBoundingClientRect())];
    });
    (label ? labels : numbers).push({ words, digits });
  }
  const b = bar.getBoundingClientRect();
  return { wide: innerWidth, scale: b.width / bar.offsetWidth, bar: box(b), numbers, labels };
});
/** Reads until nothing has moved for four readings in a row. */
async function settled(where: () => Promise<Frame>): Promise<Drawn> {
  let last = "", calm = 0, why = "no Scale shows";
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 150))) {
    const now = await where().then(measure).catch(e => { why = String(e).slice(0, 200); return null; }), said = JSON.stringify(now);
    calm = now && said === last ? calm + 1 : 0; last = said;
    if (calm >= 3) return now!;
  }
  throw new Error(`SET-UP: the Scale didn't come to rest: ${why}; last: ${last.slice(0, 600)}`);
}

const round = (n: number) => Math.round(n * 100) / 100;
const edges = (m: Mark) => ({ left: Math.min(...m.digits.map(d => d.x)), right: Math.max(...m.digits.map(d => d.right)), top: Math.min(...m.digits.map(d => d.y)), bottom: Math.max(...m.digits.map(d => d.bottom)) });
/** What is wrong with a drawn Scale, in words; an empty list = as the page asks. */
function wrong(d: Drawn, expected: Expected, wide: number): string[] {
  const out: string[] = [], room = PIXEL * d.scale, width = d.bar.right - d.bar.x;
  if (Math.abs(d.wide - wide) > 20) out.push(`the page is ${d.wide} wide, not ${wide}`);
  const names = d.labels.map(m => m.words);
  if (names.join() !== "Low,High") out.push(`labels: ${JSON.stringify(names)}`);
  const labelsTop = Math.min(...d.labels.map(m => edges(m).top));
  if (!(labelsTop >= d.bar.bottom)) out.push("the labels aren't under the bar");
  if (!expected) {
    if (d.numbers.length) out.push(`numbers show: ${JSON.stringify(d.numbers.map(m => m.words))}`);
    const line = edges(d.labels[0]!), gap = labelsTop - d.bar.bottom;
    if (!(gap < line.bottom - line.top)) out.push(`a row is kept free: ${round(gap)} px between bar and labels, a line is ${round(line.bottom - line.top)}`);
    return out;
  }
  const found = d.numbers.map(m => m.words);
  if (found.join() !== expected.map(e => e[0]).join()) return [...out, `numbers: ${JSON.stringify(found)}`];
  const middles = d.numbers.flatMap(m => m.digits.map(one => (one.y + one.bottom) / 2));
  if (Math.max(...middles) - Math.min(...middles) > room)
    out.push(`not on one line, the digits' middles under the bar: ${d.numbers.map(m => `${m.words}: ${m.digits.map(one => round((one.y + one.bottom) / 2 - d.bar.bottom)).join("/")}`).join(", ")}`);
  expected.forEach(([words, side, percent], i) => {
    const e = edges(d.numbers[i]!), want = d.bar.x + width * percent / 100, got = side === "left" ? e.left : side === "right" ? e.right : (e.left + e.right) / 2;
    if (Math.abs(got - want) > room) out.push(`${words} is ${round(got - want)} px beside its place (${side} at ${percent}%)`);
    if (e.top < d.bar.bottom - room) out.push(`${words} reaches into the bar`);
    if (e.bottom > labelsTop + room) out.push(`${words} reaches ${round(e.bottom - labelsTop)} px into the labels`);
  });
  return out;
}
async function right(what: string, where: () => Promise<Frame>, expected: Expected, wide: number) {
  const d = await settled(where), bad = wrong(d, expected, wide);
  expect(bad, `${what}: ${bad.join(" | ")} || seen: ${JSON.stringify(d, (_, v) => typeof v === "number" ? round(v) : v)}`).toEqual([]);
}

/* ---------- the operator ---------- */
async function editor(width = WINDOW) { const p = await s.open(width, 1000) as Tab; await go(p, editSection(result, quote)); return p; }
const frameOf = async (p: Page, css: string): Promise<Frame> => { const f = await (await p.locator(css).first().elementHandle({ timeout: 5000 }))?.contentFrame(); if (!f) throw new Error("no document in " + css); return f; };
const CANVAS = "#lg-studio-canvas-frame", SHEET = { [PHONE]: '[data-overlay-page="phone"] iframe', [DESKTOP]: '[data-overlay-page="desktop"] iframe' } as Record<number, string>;
const control = (p: Page, name: string) => p.locator(`[data-insp-control="${name}"]`).filter({ visible: true }).first();
const field = (p: Page, name: string, label: string) => control(p, CONTENT + name).locator(`input[aria-label="${label}"]`).first();
const FIELDS: [string, string, string][] = [["value", "Value", "50"], ["lowest", "Lowest", "0"], ["highest", "Highest", "100"], ["you-label", '\\"You\\" label', "You"],
  ["zones-2-to-6", "Up to 1", "50"], ["zones-2-to-6", "Label 1", "Low"], ["zones-2-to-6", "Up to 2", "100"], ["zones-2-to-6", "Label 2", "High"]];
const numbersSwitch = (p: Page) => control(p, CONTENT + "numbers-under-the-zone-edges").locator("input[type=checkbox]").first();
async function enter(p: Page, name: string, label: string, value: string) { const f = field(p, name, label); await f.fill(value); await f.press("Tab"); await p.waitForTimeout(200); }
/** Save in the top bar; a live section asks for whom first: Save for all. */
async function save(p: Tab) {
  const from = p.sent.length, all = eyes(p, "[data-insp-save-all]");
  await p.locator("#lg-section-save").click();
  await all.waitFor({ timeout: 10_000 });
  await all.click();
  const patch = () => p.sent.slice(from).find(x => x.method === "PATCH" && /\/sections\/lgs_\w+$/.test(x.path) && x.status);
  for (let i = 0; i < 60 && !patch(); i++) await p.waitForTimeout(200);
  if (patch()?.status !== 200) throw new Error(`the save: ${JSON.stringify(p.sent.slice(from).map(x => [x.method, x.path, x.status]))}`);
  await p.waitForTimeout(1200);
}
/** Result opened afresh: what the Scale's controls hold. */
async function controls() {
  const p = await editor();
  try {
    await pick(p, qid); await tab(p, "Content");
    const out: Obj = {};
    for (const [name, label] of FIELDS) out[label.replaceAll("\\", "")] = await field(p, name, label).inputValue();
    out.numbers = await numbersSwitch(p).isChecked();
    await tab(p, "Style");
    out.labels = await control(p, ZONE_LABELS).locator('button[aria-pressed="true"]').allInnerTexts();
    return out;
  } finally { await p.context().close(); }
}
const holds = (highest: string, numbers: boolean) => ({ Value: "50", Lowest: "0", Highest: highest, '"You" label': "You", "Up to 1": "50", "Label 1": "Low", "Up to 2": "100", "Label 2": "High", numbers, labels: ["Under the scale"] });

beforeAll(async () => {
  s = await openStage({ usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  const start = await s.section("Start", [text("t_start", "Welcome."), go_on("b_start")]), end = await s.section("End", [text("t_end", "Goodbye."), go_on("b_end")]);
  result = await s.section("Result", [text("t_result", "Your result."), go_on("b_result")]);
  const made = await s.funnel("Scales", start, [result, end]);
  ({ id: quote, funnel } = made);
  await s.send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" } } });
  s.link("one", quote, "scales");
  // A new Scale from the Add list, by hand, each value of the page entered.
  const p = await editor();
  const piece = p.locator('[data-part-id="part-scale"]').filter({ visible: true }).first();
  for (let i = 0; i < 25 && !await piece.count(); i++) { await p.locator('[data-rail-tab="add"]').click(); await p.waitForTimeout(250); }
  await piece.click();
  await control(p, CONTENT + "highest").waitFor();
  for (const [name, label, value] of FIELDS) await enter(p, name, label, value);
  if (!await numbersSwitch(p).isChecked()) await numbersSwitch(p).setChecked(true, { force: true });
  await tab(p, "Style");
  await control(p, ZONE_LABELS).getByRole("button", { name: "Under the scale", exact: true }).click();
  await p.waitForTimeout(300);
  await save(p);
  await p.context().close();
  qid = String(stored(s, result).components.find((c: Obj) => c.type === "Visual")?.question_id);
  expect(await controls(), "SET-UP: the saved controls").toEqual(holds("100", true));
}, 180_000);
afterAll(async () => { await s?.close(); }, 60_000);

/* ---------- rows 1 to 6, with whatever is expected now ---------- */
function rows(name: string, short: string, expected: Expected) {
  for (const width of [PHONE, DESKTOP]) it(`row 1 | visitor | ${width}${name}`, async () => {
    const p = await visitor(s, "scales", width);
    try {
      await p.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click();
      const at = async () => p.mainFrame();
      await settled(at);
      await picture(p, `${short}-visitor-${width}`);
      await right("visitor", at, expected, width);
    } finally { await p.context().close(); }
  }, SLOW);

  for (const width of [WINDOW, PHONE]) it(`row 2 | canvas on Phone, editor ${width} wide | 390${name}`, async () => {
    const p = await editor(width);
    try {
      await canvas(p, PHONE);
      expect(await p.locator('[data-canvas-switch="mobile"]').first().getAttribute("aria-pressed")).toBe("true");
      const at = () => frameOf(p, CANVAS);
      await settled(at);
      expect(await (await at()).locator(".lg-back").count(), "the page frame is drawn").toBeGreaterThan(0);
      await picture(p, `${short}-canvas-phone-editor-${width}`);
      await right("canvas", at, expected, PHONE);
    } finally { await p.context().close(); }
  }, SLOW);

  it(`row 3 | canvas on Desktop after a reload | 1280${name}`, async () => {
    const p = await editor();
    try {
      await eyes(p, '[data-canvas-switch="desktop"]').click();
      await p.waitForTimeout(800);
      await p.reload(); await p.waitForLoadState("load"); await p.waitForTimeout(700);
      const at = () => frameOf(p, CANVAS);
      await settled(at);
      expect(await p.locator('[data-canvas-switch="desktop"]').first().getAttribute("aria-pressed"), "still on Desktop after the reload").toBe("true");
      await picture(p, `${short}-canvas-desktop`);
      await right("canvas", at, expected, DESKTOP);
    } finally { await p.context().close(); }
  }, SLOW);

  for (const width of [PHONE, DESKTOP]) it(`row 4 | Preview | ${width}${name}`, async () => {
    const p = await editor();
    try {
      await eyes(p, "[data-preview-show]").click();
      const at = () => frameOf(p, SHEET[width]!);
      await settled(at);
      await picture(p, `${short}-preview-${width}`);
      await right("Preview", at, expected, width);
    } finally { await p.context().close(); }
  }, SLOW);

  for (const width of [PHONE, DESKTOP]) it(`row 5 | Preview, Replay twice | ${width}${name}`, async () => {
    const p = await editor();
    try {
      await eyes(p, "[data-preview-show]").click();
      const at = (w: number) => () => frameOf(p, SHEET[w]!), bad: string[] = [];
      for (const w of [PHONE, DESKTOP]) await settled(at(w));
      for (const press of [1, 2]) {
        for (const w of [PHONE, DESKTOP]) await (await at(w)()).evaluate(() => { (globalThis as Obj).__before = true; });
        await p.getByRole("button", { name: /replay/i }).filter({ visible: true }).first().click();
        for (const w of [PHONE, DESKTOP]) {
          const fresh = async () => { const f = await at(w)(); if (await f.evaluate(() => (globalThis as Obj).__before === true)) throw new Error(`the ${w} page wasn't replaced`); return f; };
          const d = await settled(fresh);
          if (w === width) bad.push(...wrong(d, expected, w).map(x => `press ${press}: ${x} || seen: ${JSON.stringify(d, (_, v) => typeof v === "number" ? round(v) : v)}`));
        }
      }
      await picture(p, `${short}-replay-${width}`);
      await closePreview(p);
      await p.locator(SHEET[width]!).filter({ visible: true }).waitFor({ state: "detached", timeout: 5000 });
      expect(bad, bad.join("\n")).toEqual([]);
    } finally { await p.context().close(); }
  }, SLOW);

  for (const width of [PHONE, DESKTOP]) it(`row 6 | Play this screen | ${width}${name}`, async () => {
    const p = await s.open(WINDOW, 1000) as Tab;
    try {
      const { frame } = await play(p, result, quote, funnel, width);
      const at = async () => frame;
      await settled(at);
      await picture(p, `${short}-play-${width}`);
      await right("Playing screen", at, expected, width);
    } finally { await p.context().close(); }
  }, SLOW);
}

describe("Highest 100", () => { rows("", "100", TO_100); });

describe("Highest 125", () => {
  it("row 7 | Save Highest 125, Result opened again", async () => {
    const p = await editor();
    try { await pick(p, qid); await tab(p, "Content"); await enter(p, "highest", "Highest", "125"); await save(p); } finally { await p.context().close(); }
    expect(await controls()).toEqual(holds("125", true));
  }, SLOW);
  rows(" | after row 7", "125", TO_125);
});

describe("Numbers under the zone edges off", () => {
  it("row 8 | Save the numbers off, Result opened again", async () => {
    const p = await editor();
    try { await pick(p, qid); await tab(p, "Content"); await numbersSwitch(p).setChecked(false, { force: true }); await p.waitForTimeout(300); await save(p); } finally { await p.context().close(); }
    expect(await controls()).toEqual(holds("125", false));
  }, SLOW);
  rows(" | after row 8", "off", null);
});
