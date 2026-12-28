// @ts-nocheck
import { it } from "vitest";
import { mkdirSync } from "node:fs";
import { PARTS, world, openEditor, style, readRow, choose, canvas, measure, visit, drag, js, frames, panel, phone } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
import { text } from "./t41-stage";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
const say = t => process.stdout.write(`Q | ${t}\n`), R = v => Math.round(v * 10) / 10, J = JSON.stringify;
const box = b => `${R(b.width)}x${R(b.height)}${b.peer ? ` nb ${b.peer.map(Math.round).join(",")}` : ""} x${Math.round(b.x)} y${Math.round(b.y)}`;
const err = e => "FAILED " + String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 260);
const doc = on => on ? `document.querySelector("${phone}").contentDocument` : "document";
const inside = (p, one, on) => js(p, `(()=>{const d=${doc(on)},e=[...d.querySelectorAll('[data-question-id="${one.q}"]')].find(e=>e.checkVisibility());if(!e)return "none";const c=d.defaultView.getComputedStyle(e);return "min-height "+c.minHeight+" inline["+(e.getAttribute("style")||"").slice(0,120)+"]"})()`).catch(err);
const slots = (p, on) => js(p, `(()=>{const d=${doc(on)};return [...d.querySelectorAll(".lg-el-row")].filter(e=>e.querySelector('[data-question-id="sibling"]')).map(r=>[...r.children].map(e=>e.className+" basis["+(e.getAttribute("data-el-basis")||"")+"] "+(e.getAttribute("style")||"")+" "+Math.round(e.getBoundingClientRect().width)).join(" + ")).join(" ; ")||"no row"})()`).catch(err);
const content = async (s, one, change) => { const g = await s.send("GET", "/sections/" + one.id), raw = (g.section ?? g).content_json, c = typeof raw === "string" ? JSON.parse(raw) : raw; if (!change) return c; await change(c.components, c.components.findIndex(x => x.question_id === one.q)); await s.send("PATCH", "/sections/" + one.id, { content_json: typeof raw === "string" ? J(c) : c }); return c; };
const stored = async (s, one) => { const c = (await content(s, one)).components, a = c.find(x => x.question_id === one.q), b = c.find(x => x.question_id === "sibling"); return `stored part ${J(a.layout)} ${J(a.design_overrides?.size)} neighbour ${J(b?.layout)}`; };
const neighbour = (c, i) => { if (!c.some(x => x.question_id === "sibling")) c.splice(i + 1, 0, text("sibling", "Next part")); };
const shot = (p, name) => p.screenshot({ path: `${DIR}/${name}.jpg`, type: "jpeg", quality: 70 }).catch(e => say(`${name} picture ${err(e)}`));
const page = async (s, one, width, tag, extra) => { const q = await s.open(width, width === 390 ? 844 : 900); try { const b = await visit(q, one, width); await shot(q, tag + "-page"); return `page ${box(b)} ${await extra(q, false)}`; } catch (e) { return "page " + err(e); } finally { await q.context().close().catch(() => {}); } };
const view = async (p, one, mode, tag, extra) => { try { const b = await canvas(p, one, mode); await js(p, `document.querySelector("${phone}").scrollIntoView({block:"start",behavior:"instant"})`); await frames(p); await shot(p, `${tag}-canvas`); return `canvas ${mode} ${box(b)} ${await extra(p, true)}`; } catch (e) { return `canvas ${mode} ${err(e)}`; } };
const run = (entry, title, width, body) => it(title, async () => { mkdirSync(DIR, { recursive: true }); if (!PARTS.includes(entry)) return say(`${title} no such part`); const w = await world([entry]); let p; try { const one = w.parts.get(entry); if (!one) return say(`${title} not made ${[...w.failed]}`); await body(w.s, one, async () => p = await openEditor(w.s, one, width)); } catch (e) { say(`${title} stopped ${err(e)}`); } finally { await p?.context().close().catch(() => {}); await w.close(); } }, 280000);

// The words of 'Height' one after another, each saved, then the edge dragged.
export function heights(entry, width, short) { const title = `${entry}${short ? "-short" : ""}-h-${width}`; run(entry, title, width, async (s, one, open) => {
  if (short) await content(s, one, (c, i) => { c[i].children = [text("oneline", "Hi")]; });
  const mode = width === 390 ? "Phone" : "Desktop", see = on => (q) => inside(q, one, on), p = await open(); await style(p, one.q);
  for (const word of ["Auto", "Small", "Medium", "Large", "Custom"]) try {
    const tag = `${title}-${word}`; let d = "";
    if (word === "Custom") d = "dragged to " + R((await drag(p, one)).height) + "; "; else await choose(p, "h", word);
    const c = await view(p, one, mode, tag, see(true)); const r = await readRow(p, "h");
    const saved = await saveSection(p).then(() => "saved", err);
    say(`${title} | ${word} | ${d}panel '${r.picked}' | ${c} | ${saved} | ${await page(s, one, width, tag, see(false))} | ${await stored(s, one)}`);
  } catch (e) { say(`${title} | ${word} | ${err(e)}`); }
  if (entry === "part-reviews") { const q = await s.open(width, 900); await visit(q, one, width); const look = on => `(()=>{const d=${doc(on)},r=d.querySelector('[data-question-id="${one.q}"]');return [r,...r.querySelectorAll("*")].slice(0,9).map(e=>{const c=d.defaultView.getComputedStyle(e),b=e.getBoundingClientRect();return e.tagName+"."+String(e.className).slice(0,40)+" "+c.display+"/"+c.flexDirection+"/"+c.overflowX+" "+Math.round(b.width)+"x"+Math.round(b.height)+"@"+Math.round(b.x)+","+Math.round(b.y)}).join(" > ")})()`; say(`${title} | inside page | ${await js(q, look(false))}`); say(`${title} | inside canvas | ${await js(p, look(true))}`); await q.context().close(); }
}); }

// 'Beside next part' Yes by a real mouse press, then the words of 'Row width'.
export function press(entry) { const title = `${entry}-press`; run(entry, title, 1280, async (s, one, open) => {
  await content(s, one, neighbour); const p = await open(); await style(p, one.q);
  const find = `(()=>{const l=[...document.querySelectorAll("${panel} *")].find(e=>e.children.length===0&&/^Beside next part/.test(e.textContent.trim())&&e.checkVisibility());let r=l;while(r&&!r.querySelector("button"))r=r.parentElement;return r})()`;
  const state = () => js(p, `(()=>{const r=${find};return r?[...r.querySelectorAll("button")].filter(e=>e.checkVisibility()).map(e=>e.innerText+(e.getAttribute("aria-pressed")==="true"?"*":"")+(e.disabled?"(off)":"")).join("/")+" "+r.innerText.replace(/\\s+/g," ").slice(0,160):"no such row"})()`);
  const before = await state(); if (before === "no such row") return say(`${title} | ${before}`);
  const h = (await p.evaluateHandle(`[...${find}.querySelectorAll("button")].find(e=>e.innerText.trim()==="Yes")`)).asElement();
  await h.scrollIntoViewIfNeeded(); await h.click({ timeout: 4000 }); await frames(p); await p.waitForTimeout(700);
  say(`${title} | row before ${before} | after ${await state()}`); await shot(p, `${title}-pressed`);
  for (const word of ["Yes", "Small", "Medium", "Full"]) try {
    if (word !== "Yes") await choose(p, "w", word); const tag = `${title}-${word}`, c = await view(p, one, "Desktop", tag, q => slots(q, true));
    const saved = await saveSection(p).then(() => "saved", e => err(e).slice(0, 60));
    say(`${title} | ${word} | ${c} | ${saved} | ${await page(s, one, 1280, tag, q => slots(q, false))} | ${await stored(s, one)}`);
  } catch (e) { say(`${title} | ${word} | ${err(e)}`); }
}); }

// Both settings already stored, no press in the editor: the visitor's page, and what the editor's canvas shows.
export function kept(entry) { const title = `${entry}-kept`; run(entry, title, 1280, async (s, one, open) => {
  for (const [width, word] of [["s", "Small"], ["m", "Medium"], ["full", "Full"]]) try {
    await content(s, one, (c, i) => { neighbour(c, i); c[i].layout = { ...c[i].layout, row: "row_1", width }; c[i + 1].layout = { ...c[i + 1].layout, row: "row_1" }; });
    say(`${title} | ${word} | 1280 ${await page(s, one, 1280, `${title}-${word}-1280`, q => slots(q, false))} | 390 ${await page(s, one, 390, `${title}-${word}-390`, () => "")} | ${await stored(s, one)}`);
  } catch (e) { say(`${title} | ${word} | ${err(e)}`); }
  await content(s, one, (c, i) => { c[i].layout.width = "s"; }); const p = await open(); say(`${title} | canvas Small | ${await view(p, one, "Desktop", title, q => slots(q, true))}`);
}); }
