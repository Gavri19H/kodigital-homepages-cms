// A plain section with nothing set: every gap between two parts, the editor's canvas beside the visitor's page, at 390 and 1280.
// Once in a funnel that sets its own space between parts (gap_px), once in one that doesn't. Prints a table; red where the canvas shows another gap.
import type { Frame } from "playwright";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { find, openAsold, parse, WIDTHS, type Obj, type Stored } from "./helpers/dyn-look-p05-asold";
import { part } from "./helpers/dyn-look-p05-draw";

const ENTRY = "part-headline", row = { ...MAP_ROWS.find(r => r.control === `${ENTRY}/style/more-placement/space-above-and-below-overrides-the-section-gap`)! };
const PLAIN = ["part-text", "part-text", "part-choice", "part-email", "part-divider", "part-card", "part-checkbox", "part-dropdown", "part-button"];
let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

interface Part { id: string; what: string; top: number; bottom: number; css: string }
/** Every drawn child of the section's card, in the order it is drawn, with what makes its space. */
const READ = `(() => { const cards = [...document.querySelectorAll(".lg-question-card")].filter(c => c.getClientRects().length), card = cards.find(c => c.querySelector('[data-question-id="q_gap_1"],[data-lg-dyn-id="q_gap_1"]'));
  if (!card) return null;
  const id = e => { const x = e.matches("[data-question-id],[data-lg-dyn-id]") ? e : e.querySelector("[data-question-id],[data-lg-dyn-id]"); return x ? x.getAttribute("data-question-id") || x.getAttribute("data-lg-dyn-id") : ""; };
  const css = getComputedStyle(card);
  // What the funnel's own button settings give (its Button and its answers), to see whether the canvas knows them.
  const look = sel => { const e = card.querySelector(sel); if (!e) return "none"; const s = getComputedStyle(e); return ["min-height", "padding-top", "border-top-width", "border-top-left-radius", "text-transform", "background-color", "color"].map(p => p + " " + s.getPropertyValue(p)).join(", "); };
  return { button: look(".lg-continue") + " | answer: " + look(".lg-btn-answer,[data-lg-choice]"), card: css.display + " gap " + css.rowGap, parts: [...card.children].filter(e => e.getClientRects().length && !/^(STYLE|SCRIPT)$/.test(e.tagName)).map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return { id: id(e), what: e.tagName.toLowerCase() + "." + [...e.classList].join("."), top: r.top, bottom: r.bottom, css: s.display + " " + s.position + " m " + s.marginTop + "/" + s.marginBottom + " p " + s.paddingTop + "/" + s.paddingBottom + " h " + Math.round(r.height) }; }) }; })()`;
type Seen = { button: string; card: string; parts: Part[] };
async function atRest(read: () => Promise<Seen | null>): Promise<Seen> {
  let last = "", same = 0, now: Seen | null = null;
  for (let i = 0; i < 60; i++) {
    now = await read().catch(() => null);
    const text = JSON.stringify(now);
    same = now && text === last ? same + 1 : 0;
    if (same === 6) return now!;
    last = text;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`it doesn't come to rest: ${last.slice(0, 300)}`);
}
const gaps = (s: Seen) => s.parts.slice(1).map((p, i) => ({ between: `${s.parts[i]!.id} > ${p.id}`, px: Math.round(p.top - s.parts[i]!.bottom), what: `${s.parts[i]!.what} [${s.parts[i]!.css}] > ${p.what} [${p.css}]` }));

it.each([["a space of its own between parts, 12 px", true], ["no space of its own", false]] as const)("the funnel has %s: the canvas shows every gap of the visitor's page", async (name, own) => {
  const { world: w, press, cam } = proof, full = structuredClone(w.read(ENTRY)), content = parse(full.section.content_json), at = find(content.components, ENTRY)!, head = at.list[at.index]!;
  if (!own) delete full.funnelTheme.button_defaults?.gap_px;
  content.components = [{ type: head.type, question_id: "q_gap_0", bind: head.bind, props: {} }, ...PLAIN.flatMap((entry, i) => { try { return [{ ...part(entry, 7000 + i) as Obj, question_id: `q_gap_${i + 1}` }]; } catch { return []; } })];
  const start: Stored = { ...full, section: { ...full.section, content_json: JSON.stringify(content) } }, wrong: string[] = [];
  await w.stored(ENTRY, start, async () => {
    const drawn = (await w.draw(ENTRY, w.read(ENTRY)));
    const page = await press.openControl(row, w.read(ENTRY), "q_gap_0");
    for (const width of WIDTHS) {
      const visitor = await cam.open(drawn.page, width, false);
      const seen = await atRest(() => visitor.evaluate(READ) as Promise<Seen | null>).finally(() => visitor.context().close());
      await page.locator(`[data-canvas-viewport="${width === 390 ? "mobile" : "desktop"}"]`).first().evaluate(e => (e as unknown as { click(): void }).click());
      const frame = await (await page.waitForSelector("#lg-studio-canvas-frame", { state: "attached" })).contentFrame() as Frame;
      const canvas = await atRest(() => frame.evaluate(READ) as Promise<Seen | null>);
      const there = new Map(gaps(canvas).map(g => [g.between, g]));
      console.log(`gaps ${name} | ${width} | card: page ${seen.card}, canvas ${canvas.card} | order in the canvas: ${canvas.parts.map(p => p.id || p.what).join(" ")}`);
      console.log(`settings ${name} | ${width} | page: ${seen.button}`);
      console.log(`settings ${name} | ${width} | canvas: ${canvas.button}`);
      for (const g of gaps(seen)) {
        const c = there.get(g.between);
        console.log(`gap ${name} | ${width} | ${g.between} | page ${g.px} | canvas ${c?.px ?? "not side by side"}${c?.px === g.px ? "" : ` | page: ${g.what} | canvas: ${c?.what}`}`);
        if (c?.px !== g.px) wrong.push(`${width} ${g.between}: page ${g.px}, canvas ${c?.px}`);
      }
      expect(seen.parts.length, "the parts are drawn").toBeGreaterThan(5);
    }
  });
  expect(wrong).toEqual([]);
}, 300_000);
