// @ts-nocheck -- a walk by hand: prints what was pressed and seen, no verdicts.
import { afterAll, beforeAll, it } from "vitest";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { mkdirSync } from "node:fs";
import { text, title } from "./helpers/t41-stage";
import { js, reset } from "./helpers/dyn-t317-pieces";
import { find, says } from "./helpers/dyn-t317-table";
import { box, drawn, edit, keep, onCanvas, onPage, PICTURE, put, saying, set, SETTING, stage } from "./helpers/dyn-corner-page";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures", FRAME = "#lg-studio-canvas-frame", R = Math.round;
const say = t => process.stdout.write(`H | ${t}\n`);
const READ = String.raw`(from => {
  const walk = r => [...r.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : []), ...(e.matches("iframe") && e.contentDocument ? walk(e.contentDocument) : [])]);
  const all = walk(from ? document.querySelector(from) ?? document : document), chrome = "script,style,template,[data-selection-wrap] > [data-selection-chrome],[data-selection-chrome],[data-resize-handle]";
  const root = id => all.find(e => (e.getAttribute("data-question-id") || e.getAttribute("data-lg-dyn-id")) === id && e.checkVisibility());
  const A = root("p_above"), P = root("p_part"), G = root("p_go"); if (!A || !P) return { gone: (A ? "" : "above ") + (P ? "" : "part"), ids: all.map(e => e.getAttribute("data-question-id")).filter(Boolean).join(",").slice(0, 200) };
  const z = A.getBoundingClientRect(), n = Math.round, b = r => [n(r.left), n(r.top - z.top), n(r.width), n(r.height)], view = A.ownerDocument.defaultView;
  const words = e => [e, ...walk(e)].filter(q => !q.closest(chrome) && q.checkVisibility()).flatMap(q => [...q.childNodes].filter(t => t.nodeType === 3 && t.data.trim()).flatMap(t => [...t.data.matchAll(/\S+/g)].map(m => { const r = t.ownerDocument.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); return [m[0], r.getBoundingClientRect(), new Set([...r.getClientRects()].map(c => n(c.top))).size]; }))).filter(w => w[1].width > 1 && w[1].height > 1);
  const aw = words(A), pw = words(P);
  const seen = e => { const s = view.getComputedStyle(e), r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && (!/^transparent$|, 0\)$|\/ 0\)$/.test(s.backgroundColor) || s.boxShadow !== "none" || (s.borderTopStyle !== "none" && parseFloat(s.borderTopWidth) > 0)); };
  const mine = [P, ...walk(P)].filter(e => !e.closest(chrome)), S = mine.find(seen) ?? P, s = S.getBoundingClientRect(), hit = (a, c) => Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1;
  const pic = e => [e, ...walk(e)].filter(q => q.matches("img") && q.checkVisibility()).map(q => b(q.getBoundingClientRect()));
  const draw = [A, ...walk(A)].filter(q => q.matches("svg,canvas") && q.checkVisibility()).map(q => q.getBoundingClientRect());
  const kids = ["p_part_in1", "p_part_in2", "p_part_pic"].map(id => [id, root(id)]).filter(k => k[1]).map(k => k[0].slice(7) + " " + b(k[1].getBoundingClientRect()));
  const cs = view.getComputedStyle(S);
  return { win: view.innerWidth, doc: A.ownerDocument.documentElement.scrollWidth, above: b(z), abovePics: pic(A), aboveDrawings: draw.map(b), part: b(P.getBoundingClientRect()), seen: b(s), ground: cs.backgroundColor + " pad " + cs.padding, kids, partPics: pic(P),
    partWords: pw.map(w => w[0] + (w[2] > 1 ? "(broken)" : "") + (w[1].left < s.left - 1 || w[1].right > s.right + 1 || w[1].top < s.top - 1 || w[1].bottom > s.bottom + 1 ? "(outside)" : "")).join(" "), partLines: new Set(pw.map(w => n(w[1].top))).size,
    aboveWords: aw.length, aboveLines: new Set(aw.map(w => n(w[1].top))).size, brokenAbove: aw.filter(w => w[2] > 1).map(w => w[0]).join(" "), underPart: aw.filter(w => hit(w[1], s)).map(w => w[0]).join(" "),
    gapToWords: (g => g.length ? Math.min(...g) : null)(aw.filter(w => Math.min(w[1].bottom, s.bottom) - Math.max(w[1].top, s.top) > 1).map(w => n(Math.max(s.left - w[1].right, w[1].left - s.right)))), next: G ? n(G.getBoundingClientRect().top - z.top) : null };
})`;
const look = from => `${READ}(${JSON.stringify(from)})`;
const brief = v => { if (v.gone !== undefined) return `not there: ${v.gone} (${v.ids})`; const [ax, , aw, ah] = v.above, [x, y, w, h] = v.seen;
  return `win ${v.win} doc ${v.doc}; above ${v.above}${v.abovePics.length ? " pic " + v.abovePics.join(" ; ") : ""}${v.aboveDrawings.length ? " drawing " + v.aboveDrawings.slice(0, 2).join(" ; ") : ""}; part ${v.part}, seen box ${v.seen} (${v.ground}); from the edges L ${x - ax} R ${ax + aw - x - w} T ${y} B ${ah - y - h}; inside ${v.kids.join(" ; ")}${v.partPics.length ? " pic " + v.partPics.join(" ; ") : ""} words '${v.partWords}' in ${v.partLines} lines; above ${v.aboveWords} words ${v.aboveLines} lines, broken '${v.brokenAbove}', under the part '${v.underPart}', gap ${v.gapToWords}; Continue at ${v.next}`; };
const card = (kids) => ({ type: "CardPanel", question_id: "p_part", props: {}, children: kids }), one = () => card([text("p_part_in1", "Free plan"), text("p_part_in2", "No card needed")]);
const CASES = [
  ["1-card-headline", title("p_above", "Find the plan that fits your week and start before Monday morning"), card([{ type: "ImageBlock", question_id: "p_part_pic", props: { logoMediaId: "still-picture.png", alt: "A picture" } }, text("p_part_in1", "Rated 4.8"), text("p_part_in2", "by 2,000 people")]), "", [["corner", "Top right"], ["corner", "Bottom left"], ["corner", "No"]]],
  ["2-columns-text", text("p_above", "You answer six short questions. We look at your days, your meals and your sleep, and we send you a plan that you can follow at home. Nothing to install and nothing to pay today."), box("Columns", "p_part", ["6 questions", "2 minutes"]), "", [["corner", "Bottom left"], ["corner", "Top right"], ["reset"]]],
  ["3-card-picture", PICTURE, one(), "fill", [["corner", "Bottom right"], ["corner", "Top left"], ["corner", "No"]]],
  ["4a-card-chart", { type: "Visual", question_id: "p_above", props: defaultVisualProps("bars") }, one(), "", [["width", "Medium"], ["corner", "Top left"], ["corner", "Bottom right"], ["reset"]]],
  ["4b-card-number", { type: "BigNumber", question_id: "p_above", props: { number: { num: 36 }, label: "days to your goal" } }, one(), "", [["width", "Medium"], ["corner", "Top left"], ["corner", "No"]]],
];
let s; beforeAll(async () => { mkdirSync(DIR, { recursive: true }); s = await stage(); }, 120_000); afterAll(async () => { await s?.close(); });
for (const width of [390, 1280]) for (const [name, above, part, first, presses] of CASES) it(`${name} ${width}`, async () => {
  let p, n = 0; const tag = `${name}-${width}`;
  const step = async (what, run) => { const t = Date.now(); try { say(`${tag} | ${what} | ${await run() ?? ""} | ${Date.now() - t}ms`); } catch (e) { say(`${tag} | ${what} | FAILED ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 700)}`); await p?.screenshot({ path: `${DIR}/${tag}-failed-${++n}.png` }).catch(() => {}); } };
  const at = await put(s, [above, part]);
  const page = what => step(`visitor's page ${what}`, async () => { const v = await onPage(s, at.slug, look, `${tag}-${String(++n).padStart(2, "0")}-page-${what.replace(/\W+/g, "_")}`); return `\n   390: ${brief(v[390])}\n   1280: ${brief(v[1280])}`; });
  const canvas = what => step(`canvas ${what}`, async () => { const v = await onCanvas(p, look); return `\n   Phone: ${brief(v[390])}\n   Desktop: ${brief(v[1280])}`; });
  const shots = what => step(`pictures ${what}`, async () => { const f = `${DIR}/${tag}-${String(++n).padStart(2, "0")}-${what.replace(/\W+/g, "_")}`;
    const word = await saying(p, "p_part"); await p.locator(`[data-canvas-switch="${width === 390 ? "mobile" : "desktop"}"]`).filter({ visible: true }).first().click(); await drawn(p);
    const lower = await js(p, `(() => { const e = [...document.querySelectorAll(".studio-cell-inspector *")].find(e => e.checkVisibility() && !e.children.length && e.textContent.trim() === "${SETTING}"); e?.scrollIntoView({ block: "center", behavior: "instant" }); return e ? (e.closest("[data-insp-control]") ?? e.parentElement).innerText.replace(/\\s+/g, " ").slice(0, 200) : "no such name"; })()`);
    await p.screenshot({ path: f + "-panel.png" });
    if (width === 390) { await js(p, `document.querySelector("${FRAME}").scrollIntoView({ block: "start", behavior: "instant" })`); await p.waitForTimeout(200); await p.screenshot({ path: f + "-canvas.png" }); }
    return `panel says '${word}', row reads '${lower}'`; });
  try {
    await page("before"); p = await edit(s, at); await p.setViewportSize({ width, height: width === 390 ? 844 : 900 }); await p.reload({ waitUntil: "domcontentloaded" }); await drawn(p);
    await step("open the part", async () => { const w = await saying(p, "p_part"), o = await says(p, SETTING); return `'${SETTING}' says '${w}', offers ${o.offered.join(" / ")}`; });
    if (first) await step("the picture above, its Row width", async () => { const w = await saying(p, "p_above", "Row width"), o = await says(p, "Row width"), full = o.offered.find(x => /full/i.test(x)); if (full && full !== w) { await set(p, "p_above", "Row width", full); await keep(p, at); } return `said '${w}', offers ${o.offered.join(" / ")}, now '${await saying(p, "p_above", "Row width")}'`; });
    await canvas("before");
    for (const [kind, word] of presses) { const what = kind === "reset" ? "Reset" : kind === "width" ? `Row width ${word}` : word;
      await step(`press ${what}`, async () => { const name = kind === "width" ? "Row width" : SETTING;
        if (kind === "reset") { await saying(p, "p_part"); await reset(p, SETTING); await drawn(p); } else await set(p, "p_part", name, word);
        return `'${name}' says '${await saying(p, "p_part", name)}'`; });
      await canvas(`after ${what}`);
      await step("Save and reload", async () => { p.asked.length = 0; await keep(p, at); return `'${SETTING}' says '${await saying(p, "p_part")}', 'Row width' says '${await saying(p, "p_part", "Row width").catch(e => "not found")}'; questions asked: ${p.asked.join(" / ") || "none"}`; });
      await canvas(`reloaded ${what}`); await shots(`editor ${what}`); await page(what); }
  } finally { await p?.context().close().catch(() => {}); }
}, 290_000);
