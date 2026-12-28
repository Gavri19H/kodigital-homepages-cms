// T355.1-1: on a dark page colour picked in Templates the question's title stays readable, on phones too: its contrast
// against the pixels really painted behind it. A colour saved before leaves the card see-through on phones, as on 44786ac7a.
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Frame, Page } from "playwright";
import { SETTINGS, WIDTHS, choose, control, enter, inWorld, look, open, pick, save, shoot, visit, visitorPage, type World } from "./helpers/dyn-t355-1";
import { frameOf } from "./helpers/dyn-t355-2";
const COLOUR = SETTINGS[0]!, CLEAR = "rgba(0, 0, 0, 0)", DARK = ["Brand", "Text"];
const TITLE = `[...document.querySelectorAll("body *")].find(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === "Welcome"))`, CARD = `getComputedStyle(${TITLE}.closest(".lg-question-card")).backgroundColor`;
const light = (rgb: number[]) => { const [r, g, b] = rgb.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return Math.round((x + 0.05) / (y + 0.05) * 10) / 10; };
/** The first pixel of a picture: nothing stands left of it or above it, so its bytes are plain. */
const first = (png: Buffer) => { const parts: Buffer[] = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(png.subarray(i + 8, i + 8 + n)); i += n + 12; } return [...inflateSync(Buffer.concat(parts)).subarray(1, 4)]; };
/** The title's letters are taken away, and the page is photographed at five places where they stood: the worst contrast
 *  counts. Painted magenta the title must be magenta in the photograph: otherwise something covers it. */
async function readable(page: Page, f: Frame | Page): Promise<number> {
  const at = (await f.evaluateHandle(TITLE)).asElement()!; await at.evaluate(e => (e as any).scrollIntoView({ block: "center" })); const ink = await f.evaluate(`getComputedStyle(${TITLE}).color.match(/[\\d.]+/g).slice(0, 3).map(Number)`) as number[], fill = (v: string) => f.evaluate(`${TITLE}.style.${v ? `setProperty("-webkit-text-fill-color", "${v}")` : `removeProperty("-webkit-text-fill-color")`}`);
  const own = await at.evaluate(e => { const r = (e as any).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }) as number[]; // the preview is drawn smaller than it is
  const [left, top, k] = f === page ? [0, 0, 1] : await (await (f as Frame).frameElement()).evaluate(e => { const x = e as any, r = x.getBoundingClientRect(), k = r.width / x.offsetWidth; return [r.left + x.clientLeft * k, r.top + x.clientTop * k, k]; }) as [number, number, number];
  const b = { x: left! + own[0]! * k!, y: top! + own[1]! * k!, width: own[2]! * k!, height: own[3]! * k! }, photo = async (x: number, y: number) => first(await page.screenshot({ clip: { x: Math.round(b.x + b.width * x), y: Math.round(b.y + b.height * y), width: 1, height: 1 } }));
  await fill("transparent"); let worst = 99; try {
    await f.evaluate(`${TITLE}.style.background = "#f0f"`); const mark = await photo(0.5, 0.5); await f.evaluate(`${TITLE}.style.background = ""`); if (mark.join() !== "255,0,255") throw new Error(`the title is covered at ${JSON.stringify(b)}: ${mark}`);
    for (const [x, y] of [[0.1, 0.2], [0.9, 0.2], [0.5, 0.5], [0.1, 0.8], [0.9, 0.8]] as const) worst = Math.min(worst, contrast(ink, await photo(x, y)));
  } finally { await fill(""); } return worst;
}
const both = async (w: World) => { await look(w, COLOUR); try { return { preview: await readable(w.page, await frameOf(w)), visitor: await readable(visitorPage(w), visitorPage(w)) }; } catch (e) { await shoot(w, "covered"); throw e; } };
const card = async (w: World, option: RegExp) => { await pick(w, await control(w.page, /^Question card$/, /choice|list/), option); };
const css = (rule: string) => `{ document.getElementById("t355")?.remove(); const s = document.createElement("style"); s.id = "t355"; s.textContent = ${JSON.stringify(rule)}; document.head.append(s); }`;

for (const width of WIDTHS) describe(`${width}px`, () => {
  it(`T355.1-8 ${width} the title is readable on Brand and on Text, with the card of the Template and with Card`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
    const out: string[] = [], picked: string[] = [], judge = (what: string, c: Record<string, number>) => { console.log(`[card] ${width} ${what} ${JSON.stringify(c)}`); for (const [who, n] of Object.entries(c)) if (n < 4.5) out.push(`${what}: ${who} contrast ${n}`); };
    await open(w, "Background"); for (const kind of ["Template", "Card"]) { if (kind === "Card") await card(w, /^Card$/); for (const option of DARK) { await choose(w, COLOUR, option); await save(w); picked.push((w.row().frame as any).background.role); judge(`${option}, ${kind}`, await both(w)); await shoot(w, `card-${option}-${kind}`.toLowerCase()); } }
    // The measure itself, on the last of them: a see-through card on the dark colour is seen, a white one is let through.
    for (const [paint, sees] of [["transparent", true], ["#fff", false]] as const) for (const [who, page, f] of [["preview", w.page, await frameOf(w)], ["visitor", visitorPage(w), visitorPage(w)]] as const) {
      await f.evaluate(css(`#lg-funnel-root[data-frame-template] .lg-question-card.lg-question-card{background:${paint}!important}`)); const n = await readable(page, f); await f.evaluate(`document.getElementById("t355").remove()`); if (n < 4.5 !== sees) out.push(`the measure: ${who}, a card painted ${paint} gives ${n}`);
    }
    // Saved before: the colour without its mark, with Card and with the Template's card.
    for (const kind of ["card", undefined]) for (const role of picked.slice(0, 2)) {
      const frame = w.row().frame as any; frame.background = { ...frame.background, role: role.replace(/^phone_/, "") }; if (kind) frame.section_slot = { ...frame.section_slot, card: kind }; else delete frame.section_slot?.card;
      w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), w.funnel); await enter(w); await open(w, "Background"); await visit(w); const what = `saved before, ${frame.background.role}, ${kind ?? "template"}`, now = await visitorPage(w).evaluate(CARD);
      judge(what, await both(w)); if (width === 390 && now !== CLEAR) out.push(`${what}: the card is painted ${now}`);
    }
    if (out.length) console.log(`T355.1-8 ${width} WRONG\n${out.join("\n")}`); expect(out).toEqual([]);
  }));
});
