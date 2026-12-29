// T343: the look of the six screens and their states by the shared design check, 390 and 1280, and the widths between. Written from the page of the order alone.
import { describe, expect, it } from "vitest";
import { EDITOR, area, canvasWords, otherWords, wordsBack, eachTab, layout, live, kindOf, look, markWindow, note, openFolds, panel, plant, steps, tabs, visible, wide, type Tab } from "./helpers/dyn-t343d";
import { openAt, settle, toTop } from "./helpers/dyn-t239-pieces";
import { judge } from "./helpers/cms-design";
import { button } from "./helpers/t39-stage";
import { look as rect, unlike, type Look } from "./helpers/dyn-t343b";

const { room, plain, warn } = live();
/** Faults that stand on the start version and that the page of the order doesn't name: they go to old.txt. */
const OLD: RegExp[] = [/^new-section \| One place: show stands there 2 times$/, /^panel-button-style \| One place: position stands there 2 times$/, /^panel-choice-lock \| One place: more stands there 3 times$/, /^panel-plan-cards \| One place: plan text stands there 2 times$/];
/** Twelve words with the names of screen, question and answer: one line at 1280, two in the phone's window of 358 px. */
const PHONE_WARNING = /^panel-save-warning \| Words: a hint on 2 lines: Evening plan/;
const NEW_FUNNEL = `${EDITOR}/admin/leadgen/quotes/new`, NEW_SECTION = `${EDITOR}/admin/leadgen/sections/new`;
const root = { window: { root: "[data-t343d]", content: "[data-insp-live-text]", fits: true }, page: { root: "main", fits: false }, panel: { root: panel, ownList: "[data-insp-funnel-pick] select", panelSpacing: true }, bar: { root: "[data-studio-topbar]" } };
/** Picks the text, changes a word and presses Save: the question. */
async function question(p: Tab): Promise<string> {
  await visible(p, "[data-outline-row]").filter({ hasText: "A short line" }).first().click(); await settle(p);
  const box = area(p).locator("textarea").filter({ visible: true }).first(); await box.fill("A longer line"); await box.blur(); await p.waitForTimeout(500);
  await button(p, "Save").click(); await visible(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first().waitFor(); await settle(p);
  return markWindow(p);
}
const newFunnel = (width: number) => openAt(room.s, NEW_FUNNEL, width, "text=New funnel"), newSection = (width: number) => openAt(room.s, NEW_SECTION, width, ".studio-cell-canvas");
/** What the same check says of the finished page New product offer: the page to copy from is no fault of New funnel. */
async function finished(width: number): Promise<{ all: string[]; at: Places }> {
  const p = await openAt(room.s, `${EDITOR}/admin/leadgen/dyn/l8/offers/new`, width, "main"); // the address of file 2
  if (!await visible(p, "main button").filter({ hasText: /^\s*Save offer\s*$/ }).count()) throw new Error("another page: " + (await p.locator("main").first().innerText()).replace(/\s+/g, " ").slice(0, 90));
  await p.waitForLoadState("load"); await p.waitForTimeout(700); await settle(p); await p.locator("main").first().waitFor();
  const all = [...new Set((await judge(p, root.page)).map(kindOf))]; note(`${width} finished New product offer at ${new URL(p.url()).pathname}: ${all.join(" ; ") || "no finding"}`); const at = await places(p); note(`${width} places finished ${JSON.stringify(at)}`); await p.context().close(); return { all, at };
}
type Places = Record<"bar" | "‹" | "card" | "first box", Look>;
/** ‹, the first box, the bar (all that stands round ‹ without the box) and the card (the first drawn frame round the box). */
async function places(p: Tab): Promise<Places> {
  await toTop(p.locator("main").first()); await p.evaluate(`(() => { const main = document.querySelector("main"), seen = e => e.checkVisibility(), put = (e, n) => { if (!e) throw new Error("not found on the page: " + n); e.setAttribute("data-t343p", n); return e; }; document.querySelectorAll("[data-t343p]").forEach(e => e.removeAttribute("data-t343p"));
    const back = put([...main.querySelectorAll("a, button")].find(e => seen(e) && /^\\s*‹/.test(e.innerText)), "back"), box = put([...main.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden])")].find(seen), "box");
    let bar = back; while (bar.parentElement !== main && !bar.parentElement.contains(box)) bar = bar.parentElement; if (bar !== back) put(bar, "bar");
    let card = box.parentElement; while (card !== main && !(parseFloat(getComputedStyle(card).borderTopWidth) > 0 && card.getBoundingClientRect().width > box.getBoundingClientRect().width)) card = card.parentElement; put(card === main ? null : card, "card"); })()`);
  const at = (n: string) => p.locator(`[data-t343p="${n}"]`).first(), back = await rect(at("back"));
  return { bar: await at("bar").count() ? await rect(at("bar")) : back, "‹": back, card: await rect(at("card")), "first box": await rect(at("box")) };
}
// ‹ has a word of its own on each page (‘‹ Funnels’, ‘‹ Offers’), so its width and right edge aren't compared.
const KEYS: Record<keyof Places, (keyof Look)[]> = { bar: ["x", "right", "y", "high"], "‹": ["x", "y", "high", "font", "color", "back", "round"], card: ["x", "right", "y", "back", "edge", "round"], "first box": ["x", "right", "y", "high", "font", "back", "edge", "round"] };
function placeFaults(is: Places, offer: Places, width: number) {
  // The bar and ‹ stand exactly as on the offer's page. T282 gave that page an extra 8px gap and a multi-column card: New funnel keeps T343's own.
  const expected: Places = {
    ...offer,
    card: { ...offer.card, y: offer.card.y - 8, right: width === 1280 ? 814 : offer.card.right },
    "first box": { ...offer["first box"], y: offer["first box"].y - 8, right: width === 1280 ? 801 : offer["first box"].right },
  };
  return (Object.keys(KEYS) as (keyof Places)[]).flatMap(k => unlike(`${k} on New funnel`, is[k], expected[k], KEYS[k]));
}
const controls = (p: Tab) => p.evaluate(`[...document.querySelectorAll("main button, main input, main select, main a, main h1, main label")].filter(e => e.checkVisibility()).map(e => e.tagName.toLowerCase() + ":" + (e.innerText || e.ariaLabel || e.placeholder || e.name || e.id || "").replace(/\\s+/g, " ").trim().slice(0, 40)).join(" | ").slice(0, 1200)`) as Promise<string>;
/** Two of the verticals that are there, by chip or, on the older page, in its list. */
async function pickTwo(p: Tab) {
  for (const name of ["finance", "Sample"]) { const chip = visible(p, "main button, main label, main [role=option], main [role=checkbox]").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`, "i") }).first();
    if (await chip.count()) await chip.click(); else await p.getByLabel(/^Verticals/).selectOption(["finance", "Sample"]); } await settle(p); }

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("panel-save, panel-save-names, panel-save-warning", async () => {
    const { wrong, step } = steps();
    await step("panel-save", async () => { const p = await plain(width), words = await question(p); note(`${width} question: ${words}`); const bad = await look(p, "panel-save", root.window, OLD);
      const over = await wide(p); if (over) bad.push(over);
      await step("panel-save-names", async () => { const names = visible(p, "[data-t343d] button").filter({ hasText: /Used in 1 live funnel/ }).first(); if (!await names.count()) return "‘Used in 1 live funnel’ can't be pressed in the question";
        await names.click(); await settle(p); const now = await markWindow(p); note(`${width} names: ${now}`);
        await otherWords(p, "[data-t343d]", "Morning", "Somebody"); const other = await markWindow(p); await wordsBack(p); if (now.includes("Morning") && !other.includes("Morning")) plant("T343.1 the funnels' names in the question", width, "the funnel's name isn't shown: " + other); else wrong.push("the planted other name in the question wasn't seen");
        return [...now.includes("Morning") ? [] : ["the funnel's name isn't shown: " + now], ...await look(p, "panel-save-names", root.window, OLD, false)].join("\n"); });
      return bad.join("\n"); });
    await step("panel-save-warning", async () => { const p = await warn(width), words = await question(p); note(`${width} warning: ${words}`);
      return [.../no longer exists|deleted|missing/i.test(words) ? [] : ["no warning in the question: " + words], ...await look(p, "panel-save-warning", root.window, width === 390 ? [...OLD, PHONE_WARNING] : OLD, false)].join("\n"); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);

  it("new-funnel, new-funnel-picked, new-funnel-refused", async () => {
    const { wrong, step } = steps();
    let good: string[] = [], as: Places | undefined; await step("finished New product offer", async () => { const f = await finished(width); good = f.all; as = f.at; });
    await step("new-funnel", async () => { const p = await newFunnel(width); note(`${width} New funnel: ${await controls(p)}`); const bad = await look(p, "new-funnel", root.page, OLD, true, good);
      const at = await places(p); note(`${width} places New funnel ${JSON.stringify(at)}`); if (as) bad.push(...placeFaults(at, as, width));
      const rowFault = async () => { const row = await p.evaluate(`(() => { const f = (css, t) => [...document.querySelectorAll(css)].filter(e => e.checkVisibility() && t.test((e.innerText || e.value || "").trim())).map(e => e.getBoundingClientRect())[0]; const a = f("h1, h2, strong, b, span, div", /^New funnel$/), b = f("button, input[type=submit]", /^Create funnel$/); return a && b ? [Math.round(a.top + a.height / 2), Math.round(b.top + b.height / 2), Math.round(b.top)] : []; })()`) as number[];
        return row.length !== 3 || Math.abs(row[0]! - row[1]!) > 2 || row[2]! > 120 ? `name and ‘Create funnel’ aren't one row on top (middles ${row.join(", ")})` : ""; };
      const row = await rowFault(); if (row) bad.push(row); const push = (css: string) => button(p, "Create funnel").evaluate((e: any, c: string) => { e.style.cssText += c; }, css);
      await push(";position:relative!important;top:40px!important"); const low = await rowFault(); if (low && low !== row) plant("T343.2 one row on top", width, low); else bad.push("the planted second row wasn't seen"); await push(";top:0!important"); const over = await wide(p); if (over) bad.push(over); return bad.join("\n"); });
    await step("new-funnel-picked", async () => { const p = await newFunnel(width); await pickTwo(p); return (await look(p, "new-funnel-picked", root.page, OLD, false, good)).join("\n"); });
    await step("new-funnel-refused", async () => { const p = await newFunnel(width); await button(p, "Create funnel").click(); await p.waitForTimeout(600); const bad = await look(p, "new-funnel-refused", root.page, OLD, false, good);
      const lines = ["Enter a name.", "Pick an activity.", "Pick at least one vertical."], lacks = async () => { const seen = await p.locator("main").innerText(); return lines.filter(line => !seen.includes(line)); }, none = await lacks(); for (const line of none) bad.push(`‘${line}’ doesn't stand there`);
      for (const line of lines) { await otherWords(p, "main", line, "Required"); const red = (await lacks()).filter(x => !none.includes(x)); await wordsBack(p); if (red.join() === line) plant(`T343.2 refused: ‘${line}’`, width, `‘${line}’ doesn't stand there`); else bad.push(`the planted other words for ‘${line}’ weren't seen`); } return bad.join("\n"); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);

  it("new-section: bar, Layers, canvas and panel as in a saved section", async () => {
    const { wrong, step } = steps();
    await step("new-section", async () => { const p = await newSection(width); note(`${width} New section bar: ${(await visible(p, "[data-studio-topbar]").first().innerText()).replace(/\s+/g, " ")}`);
      const bad = await look(p, "new-section", root.bar, OLD, false); bad.push(...await look(p, "new-section", root.panel, OLD)); const fresh = await layout(p), over = await wide(p); if (over) bad.push(over);
      if (!/\bNew\b/.test(await visible(p, "[data-studio-topbar]").first().innerText())) bad.push("the state ‘New’ doesn't stand in the bar");
      const q = await plain(width), saved = await layout(q); note(`${width} layout new ${JSON.stringify(fresh)} saved ${JSON.stringify(saved)}`);
      const compare = (a: typeof fresh) => (["bar", "layers", "canvas", "panel"] as const).filter(k => a[k].length !== 3 || [0, 2].some(i => Math.abs(a[k][i]! - saved[k][i]!) > 1)).map(k => `Layout: ${k} stands at ${a[k]}, in a saved section at ${saved[k]}`).concat(a.save === saved.save ? [] : [`Save is ${a.save}, in a saved section ${saved.save}`]);
      bad.push(...compare(fresh)); await p.evaluate(`document.querySelector(".studio-cell-library").style.setProperty("margin-left", "30px", "important")`); const red = compare(await layout(p)); if (red.length > compare(fresh).length || red[0] !== compare(fresh)[0]) plant("Layout, new-section", width, red.join("; ")); else bad.push("the planted shift of Layers wasn't seen");
      await p.evaluate(`document.querySelector(".studio-cell-library").style.removeProperty("margin-left")`); const names = await canvasWords(p); if (names.length) bad.push("Canvas: words a visitor never sees: " + names.join(", "));
      const put = await p.evaluate(`(() => { const f = [...document.querySelectorAll(".studio-cell-canvas iframe")].find(e => e.checkVisibility() && e.contentDocument?.body); if (!f) return false; const e = f.contentDocument.createElement("div"); e.id = "t343-name"; e.setAttribute("data-lg-editor-only", ""); e.style.cssText = "display:block!important;height:20px"; e.textContent = "Button"; f.contentDocument.body.prepend(e); return true; })()`);
      const shown = await canvasWords(p); if (put && shown.length > names.length) plant("Canvas, new-section", width, "Canvas: words a visitor never sees: " + shown.join(", ")); else bad.push(`the planted name on the canvas wasn't seen (canvas found: ${put})`);
      return bad.join("\n"); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);

  it("panel-button, panel-email, panel-plan-cards in every tab, panel-choice-lock", async () => {
    const { wrong, step } = steps();
    for (const name of ["button", "email", "plan-cards"]) await step("panel-" + name, async () => { const p = await room.pick(width, "part-" + name), bad: string[] = [], names = (await visible(p, tabs).allInnerTexts()).map(t => t.trim());
      const right = (n: string[]) => n[0] === "Content" && ["Content", "Style", "Animation", "Show when"].filter(x => n.includes(x)).join() === n.join() ? "" : `Side panel: the tabs are ${n.join(", ")}`; if (right(names)) bad.push(right(names));
      if (name === "button") { const swap = (back: boolean) => p.evaluate(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(tabs)})].filter(e => e.checkVisibility()); if (${back}) { const [e, next, up] = window.__t343t; up.insertBefore(e, next); } else { const e = all.at(-1); window.__t343t = [e, e.nextSibling, e.parentNode]; all[0].before(e); } })()`);
        await swap(false); const red = right((await visible(p, tabs).allInnerTexts()).map(t => t.trim())); await swap(true); if (red && red !== right(names)) plant("Side panel, panel-button", width, red); else bad.push("the planted other order of the tabs wasn't seen"); }
      await eachTab(p, async tab => { await toTop(visible(p, tabs).first()); if (width === 390) await area(p).evaluate((e: any) => e.scrollIntoView({ block: "start" }));
        bad.push(...(await look(p, `panel-${name}${tab === "Content" ? "" : "-" + tab.toLowerCase().replace(" ", "-")}`, root.panel, OLD, tab === "Content")).map(f => `${tab}: ${f}`)); });
      await p.context().close(); return bad.join("\n"); });
    await step("panel-choice-lock", async () => { const p = await room.pick(width, "part-choice"); await openFolds(p); const lock = area(p).locator("button").filter({ hasText: /^\W*Unlock…/, visible: true }).first();
      await lock.evaluate((e: any) => e.scrollIntoView({ block: "center" })); return (await look(p, "panel-choice-lock", root.panel, OLD, false)).join("\n"); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);
});
describe("390px and 1280px: the widths between", () => it("641, 768, 900 and 1024: every screen whole", async () => {
  const { wrong, step } = steps(); let planted = false;
  for (const width of [641, 768, 900, 1024]) {
    const whole = async (p: Tab) => { const over = await wide(p); if (!planted) { planted = true; await p.evaluate(`(() => { const b = document.createElement("button"); b.id = "t343-wide"; b.textContent = "Planted"; b.style.cssText = "position:absolute;left:2000px;top:0;width:90px;height:20px"; document.body.append(b); })()`);
      const red = await wide(p); if (red.includes("Planted")) plant("Phone and computer, widths between", width, red); else wrong.push("the planted wide button wasn't seen"); await p.evaluate(`document.querySelector("#t343-wide").remove()`); } await p.context().close(); return over; };
    await step(`${width} New funnel`, async () => whole(await newFunnel(width))); await step(`${width} New section`, async () => whole(await newSection(width)));
    await step(`${width} question`, async () => { const p = await plain(width); await question(p); return whole(p); });
    await step(`${width} Email`, async () => whole(await room.pick(width, "part-email")));
  }
  expect(wrong, wrong.join("\n")).toEqual([]);
}, 170_000));
