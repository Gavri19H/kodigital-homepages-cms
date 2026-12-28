// @ts-nocheck -- see helpers/dyn-t342-a and dyn-t342-a-launch.
// T342 DESIGN of offer-rules, launch-check and launch-errors at 390 and 1280: judge(), the finished measure of Offer rules (dyn-t290), the rules of the page, planted faults.
// NOT HERE: Side panel, Canvas, Layout of a section: no part of a section is opened on these screens.
import { describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { settle } from "./helpers/dyn-t249";
import { UNSURE, shot } from "./helpers/dyn-t305";
import { calm, press } from "./helpers/dyn-t324";
import { measure, plantAll, top } from "./helpers/dyn-t290";
import { judge, labels, noteBreak, picture, twice } from "./helpers/cms-design";
import { LANDER, answer } from "./helpers/dyn-t272-kinds";
import { SHORT, elsewhere, place, refused, rules, say } from "./helpers/dyn-t342-a";
import { errors, launch, pressCheck, read, refusalFaults, rowFaults, step, warned } from "./helpers/dyn-t342-a-launch";
vi.setConfig({ testTimeout: 100_000 });
const N = JSON.stringify;
/** Each fault put into the page by a style, seen by the same measure under its own rule, then taken out. */
async function plant(t, screen, faults, measureNow) {
  const clean = (await measureNow()).map(f => f.says);
  for (const [rule, what, code] of faults) { await t.p.evaluate(`(() => { window.__t342 = []; const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), all = [...document.querySelectorAll("body *")].filter(e => e.checkVisibility() && !e.closest("script, style")), text = t => all.filter(e => own(e) === t).pop(), put = (e, o) => { if (!e) throw new Error("nothing to plant in: ${what}"); const old = e.getAttribute("style"); window.__t342.push(() => old === null ? e.removeAttribute("style") : e.setAttribute("style", old)); for (const k in o) e.style.setProperty(k, o[k], "important"); }; ${code} })()`);
    const red = (await measureNow()).find(f => f.rule === rule && !clean.includes(f.says)); await t.p.evaluate("for (const f of window.__t342.reverse()) f()"); await settle(t.p); if (red) noteBreak(rule, `${screen} ${t.width}: ${what}`, red.says); step(t, "planted: " + what, "seen under " + rule, red?.says ?? "nothing", red ? [] : ["not noticed: " + what]); }
}
const move = (text, css) => `put(text(${N(text)}), ${N(css)})`;

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T342 Design offer-rules ${width}`, () => rules("Design offer-rules", width, async t => {
    const { p, o } = t; await o.fresh(); await top(p); await shot(p, "offer-rules"); const rest = await measure(p, "offer-rules"); say(t, "at rest", "no finding", N(rest).slice(0, 400), rest.map(f => `${f.rule}: ${f.says}`));
    o.net.way = "dropped"; await press(o, "Disable", "Winter"); await calm(o); const like = await place(p, UNSURE); o.back(); await o.fresh(); await elsewhere(t.w, "Winter", { priority: 2 }); const s = await refused(t, "the line under the row", "Disable", "Winter"), bad = [];
    for (const k of ["colour", "size", "weight", "font"]) if (s.count && s[k] !== like[k]) bad.push(`${k} ${s[k]} instead of ${like[k]} (the line after a lost answer)`); say(t, "the look of the line", N(like).slice(0, 260), N(s).slice(0, 260), bad); await shot(p, "offer-rules-line");
    const known = new Set(rest.map(f => f.says)), more = (await judge(p, { root: "body", content: "[data-frr-row]" })).filter(f => /\bCut|Phone|One place/.test(f.rule) && !known.has(f.says)); say(t, "with the line", "nothing cut", N(more).slice(0, 300), more.map(f => `${f.rule}: ${f.says}`));
  }));
  it(`T342 Design offer-rules planted ${width}`, () => rules("Design offer-rules planted", width, async t => { await t.o.fresh(); await top(t.p); const missed = await plantAll(t.p, width); say(t, "every rule of dyn-t290", "each is seen", missed.length ? N(missed) : "all seen", missed); }));
  it(`T342 Design launch-check ${width}`, () => launch("launch-check", "Design launch-check", width, async t => {
    await warned(t); await pressCheck(t.p); await picture(t.p, "launch-check"); const now = async () => { const v = await read(t.p); return [...rowFaults(v, r => r.text === LANDER), ...twice(await labels(t.p, "body"))]; }, F = await now(); step(t, "the screen", "no finding", F, F.map(f => `${f.rule}: ${f.says}`));
    await plant(t, "launch-check", [["Look", "the warning in green", move(LANDER, { color: "#10b981" })], ["Look", "the words 20 px to the right", move(LANDER, { position: "relative", left: "20px" })], ["Phone and computer", "a row 1500 px wide", move(LANDER, { "min-width": "1500px", display: "block", overflow: "visible" }) + `; for (let e = text(${N(LANDER)}); e && e !== document.documentElement; e = e.parentElement) put(e, { overflow: "visible" })`]], now);
  }));
  it(`T342 Design launch-errors ${width}`, () => launch("launch-errors", "Design launch-errors", width, async t => {
    await errors(t); await picture(t.p, "launch-errors"); const a = answer(t.r), W = [...a.lines.filter(l => l.level === "Warning"), ...a.folds].map(x => x.text), now = async () => { const v = await read(t.p); return [...rowFaults(v, r => W.includes(r.text)), ...refusalFaults(v, width)]; }, F = await now(); step(t, "the screen", "no finding", F, F.map(f => `${f.rule}: ${f.says}`));
    await plant(t, "launch-errors", [["Look", "a fold's words in grey", move(a.folds[0].text, { color: "#999999" })], ["Look", "the refusal in green", move("Not published. Fix the errors below.", { color: "#10b981" })], ["Clear", "the refusal hidden", move("Not published. Fix the errors below.", { visibility: "hidden" })], ["Look", "the refusal 300 px lower", move("Not published. Fix the errors below.", { position: "relative", top: "300px" })].slice(0, width >= 1280 ? 1 : 0)].filter(f => f.length), now);
  }));
});
