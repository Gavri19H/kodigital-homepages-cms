// T262, the design of the list after a new rule's lost Save and of the window after a refused one, at 390 and 1280. From the page of the order
// alone. A rule judges what T262 changed; an old, booked fault is printed as "OLD ..." and turns nothing red. Line and window rules: T257's design half.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { AUCTION, LINE, LONG, check, inWindow, lineCount, look, mark, nameBox, notWhole, picture, planted, reds, row, settle, short, until, withEvidence, world, type Page } from "./helpers/dyn-t249";
import { LINES, addCondition, listFaults, newButton, newRule, note, rest, tell, view } from "./helpers/dyn-t257";
import { RED, asked, cancel, kept, listIsStore, lostSave, open, stored, windowGone, type Open } from "./helpers/dyn-t262";
import { late, net, press } from "./helpers/dyn-t274";

const N = JSON.stringify;
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number]; type Findings = [Rule, string][]; type Break = [Rule, string, string];
const TITLE = "[data-t257-title]";
const boxes = (p: Page, css: string) => p.evaluate(`[...document.querySelectorAll(${N(css)})].filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })`) as Promise<{ left: number; right: number; top: number; bottom: number }[]>;

async function lineFindings(p: Page, width: number, before: string[]): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const add = newButton(p), n = await add.count(); say("Controls", n === 1 && await add.first().isEnabled(), `+ New rule stands there ${n} times or can't be pressed`);
  const at = p.locator(LINES), v = await view(p, before);
  if (await at.count() !== 1) return [...out, ...RULES.map((r): [Rule, string] => [r, `not one red line to judge: ${N(v.outside)}`])];
  const text = (await at.innerText()).replace(/\s+/g, " ").trim(), o = await look(p, text, true), [r] = await boxes(p, LINES), rows = await boxes(p, "[data-frr-row]"), lines = await lineCount(at);
  say("Layout", o.top.join() === ["Back", AUCTION, "Save"].join(), `on top stand only: ${o.top.join(", ") || "none"}`);
  say("Layout", r && r.bottom <= Math.min(...rows.map(x => x.top)) + 1, `the line doesn't stand above the list: ${N(r)}`);
  say("One place", v.outside.length === 1, `red lines outside the window: ${N(v.outside)}`);
  const autumn = await row(p, "Autumn").count(); say("One place", autumn === 1, `Autumn stands in the list ${autumn} times`);
  say("Minimal", r && r.bottom - r.top <= lines * 22 + 20, `the line of ${lines} rows takes ${r && r.bottom - r.top} px of height`);
  say("Words", text === RED, `the line says: ${text}`); // today's words stay (S0:OFFER-RULES-REFUSALS)
  const inLine = await at.locator("button, a, input, select, textarea").count(); say("Controls", !inLine, `${inLine} controls inside the line`);
  say("Look", o.colour === "#c0392b" && Math.abs(o.size - 11.5) <= 0.1 && o.weight === "600" && /^["']?Inter\b/.test(o.font), `the line is ${o.colour} ${o.size}px/${o.weight} ${o.font.slice(0, 30)}, not #c0392b Inter 11.5px/600`);
  say("Look", !o.grounds.length, `the line has a ground: ${o.grounds.join(", ")}`);
  const hidden = await notWhole(at); say("Clear", !hidden, `the line isn't whole in sight: ${hidden}`);
  say("Phone and computer", lines <= (width === 390 ? 2 : 1), `the line takes ${lines} rows at ${width}: ${text}`);
  say("Phone and computer", r && r.left >= -0.5 && r.right <= width + 0.5, `the line goes from ${r?.left} to ${r?.right} in a window of ${width}`);
  return out;
}
async function windowFindings(p: Page, width: number): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const v = await view(p); if (!v.open) return RULES.map(r => [r, "no window is open after the refused Delete"]);
  const at = p.locator(LINES); if (await at.count() !== 1) return RULES.map(r => [r, `LINE isn't there to judge, red in the window: ${N(v.inside.filter(x => x.red).map(x => x.text))}`]);
  const show = (css: string) => p.locator(css).first().evaluate((e: any) => e.scrollIntoView({ block: "nearest" }));
  const lines = await lineCount(at), [r] = await boxes(p, LINES); // before anything is scrolled: scrolling to LINE would bring it back from beside the window
  const o = await look(p, LINE, true), [t] = await boxes(p, TITLE), [n] = await boxes(p, "#lg-frr-name"), b = o.buttons;
  say("Layout", t && n && b.length && t.bottom <= n.top + 2 && n.bottom <= Math.min(...b.map(x => x.top)) && o.under, `title, name, buttons and LINE don't stand one under the other: ${N({ t, n, b, gap: o.gap })}`);
  const values = await p.locator("#lg-frr-modal input:visible").evaluateAll((l: any[]) => l.map(e => e.value)), same = values.filter(x => x === "Winter two").length;
  say("One place", v.name === "Winter two" && same === 1, `Winter two stands in ${same} boxes, the name box holds "${v.name}"`); say("One place", o.count <= 1, `LINE stands there ${o.count} times`);
  const under = v.inside.filter(x => x.under && x.text !== o.text).map(x => x.text); say("Minimal", !under.length, `beside LINE stands under the buttons ${N(under)}`);
  say("Minimal", o.gap >= 3 && o.gap <= 16, `${o.gap} px between the buttons and LINE, not 3 to 16`);
  say("Words", o.text === LINE, `the line says: ${o.text}`); say("Words", /^edit rule$/i.test(v.title), `the title says "${v.title}", not Edit rule`);
  say("Controls", b.map(x => x.name).sort().join() === "Cancel,Delete,Save rule" && !o.controls.length, `Save rule, Cancel, Delete once each and nothing beside them: ${N([b.map(x => x.name), o.controls])}`);
  say("Look", o.colour === "#c0392b" && Math.abs(o.size - 11.5) <= 0.1 && o.weight === "600" && /^["']?Inter\b/.test(o.font), `LINE is ${o.colour} ${o.size}px/${o.weight} ${o.font.slice(0, 30)}, not #c0392b Inter 11.5px/600`);
  say("Look", !o.grounds.length, `LINE has a ground: ${o.grounds.join(", ")}`);
  for (const [what, css] of [["the title", TITLE], ["the name box", "#lg-frr-name"], ["LINE", LINES]] as const) { await show(css); const cut = await notWhole(p.locator(css)); say("Clear", !cut, `${what} isn't whole in sight: ${cut}`); }
  const mid = b.map(x => (x.top + x.bottom) / 2);
  say("Phone and computer", b.length === 3 && Math.max(...mid) - Math.min(...mid) <= 2 && b.every(x => x.left >= -0.5 && x.right <= width + 0.5), `Save rule, Cancel, Delete don't stand in one row inside ${width}: ${N(b)}`);
  say("Phone and computer", lines <= (width === 390 ? 2 : 1) && r && r.left >= -0.5 && r.right <= width + 0.5, `LINE takes ${lines} rows, from ${r?.left} to ${r?.right} in a window of ${width}`);
  for (const name of ["Save rule", "Cancel", "Delete"]) { const one = inWindow(p, name); if (await one.count() !== 1) continue; await one.evaluate((e: any) => e.scrollIntoView({ block: "nearest" })); const cut = await notWhole(one); say("Phone and computer", !cut, `${name} isn't whole in sight: ${cut}`); }
  return out;
}
const T = `document.querySelector("${TITLE}")`;
const WINDOW_BREAKS: Break[] = [
  ["Layout", "the title 700 px lower", `style(${T}, "position: relative; top: 700px")`],
  ["One place", "a second box with Winter two", `add(button("Cancel").parentElement.parentElement, '<input value="Winter two">')`],
  ["One place", "LINE twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + "</p>")`],
  ["Minimal", "words under the buttons", `const r = button("Cancel").getBoundingClientRect(); add(win, '<p style="position:fixed;z-index:2147483647;margin:0;left:20px;top:' + (r.bottom + 6) + 'px">Winter was not saved</p>')`],
  ["Minimal", "LINE 30 px lower", `style(line, "position: relative; top: 30px")`],
  ["Words", "another sentence for LINE", `words(line, "Something went wrong here")`],
  ["Words", "a sentence as title", `words(${T}, "Change this rule of the funnel here")`],
  ["Controls", "a file box beside the buttons", `add(button("Cancel").parentElement, '<input type="file">')`],
  ["Look", "LINE in pink", `style(line, "color: #ff69b4")`], ["Look", "LINE in 17 px", `style(line, "font-size: 17px")`], ["Look", "a ground", `style(line, "background-color: #fde8e8")`],
  ["Clear", "LINE covered", `const r = line.getBoundingClientRect(), c = add(line.parentElement, '<div></div>'); style(c, "position: fixed; z-index: 2147483647; background: #ffffff; left: 0; width: 100vw; height: 900px; top: 0px")`],
  ["Clear", "the name box covered", `const n = document.querySelector("#lg-frr-name"), c = add(n.parentElement, '<div></div>'), r = n.getBoundingClientRect(); style(c, "position: absolute; z-index: 2147483647; background: #ffffff; width: " + r.width + "px; height: " + (r.height + 4) + "px; left: 0px; top: 0px"); const s = c.getBoundingClientRect(); style(c, "left: " + (r.left - s.left) + "px; top: " + (r.top - s.top - 2) + "px")`],
  ["Phone and computer", "LINE past the window", `style(line, "position: relative; left: 1200px")`],
  ["Phone and computer", "Delete in a second row", `style(button("Delete"), "position: relative; top: 40px")`],
];

/** A rule's name in its row, its look, its controls and the row's height: the new row is judged by the row that was there before. */
const nameIn = (p: Page, name: string) => row(p, name).first().getByText(name, { exact: true }).first();
interface Cell { colour: string; size: string; weight: string; font: string; lines: number; cut: string; left: number; right: number; height: number; controls: string }
/** Something in the middle of the window's height, the table and the page all the way left. */
async function toMiddle(p: Page, at: ReturnType<typeof nameIn>) {
  await at.evaluate((e: any) => { e.scrollIntoView({ block: "center" }); for (let x = e; x; x = x.parentElement) x.scrollLeft = 0; }); await settle(p);
}
async function cell(p: Page, name: string): Promise<Cell> {
  const at = nameIn(p, name); await toMiddle(p, at);
  const c = await at.evaluate((e: any, name: string) => {
    const s = (globalThis as any).getComputedStyle(e), r = e.getBoundingClientRect(), line = e.closest("[data-frr-row]");
    const controls = [...line.querySelectorAll("button, a, input, select, textarea")].filter((x: any) => x.checkVisibility())
      .map((x: any) => (/^(BUTTON|A)$/.test(x.tagName) ? x.innerText.trim() : x.tagName.toLowerCase() + ":" + x.type).replace(name, "<name>").replace(/^(Enable|Disable)$/, "Enable or Disable"));
    return { colour: s.color, size: s.fontSize, weight: s.fontWeight, font: s.fontFamily, left: Math.round(r.left), right: Math.round(r.right), height: Math.round(line.getBoundingClientRect().height), controls: controls.join(", ") } as any;
  }, name);
  return { ...c, lines: await lineCount(at), cut: await notWhole(at) };
}
interface Base { winter: Cell; tallest: number; red: string[] }
/** The list after a new rule's lost Save: Autumn's row, as the others are, and no red words but `allowed`. */
async function listFindings(p: Page, width: number, base: Base, allowed: string[]): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  await p.evaluate("window.scrollTo(0, 0)"); await settle(p); const o = await look(p, "Autumn", true), was = base.winter;
  say("Layout", o.top.join() === ["Back", AUCTION, "Save"].join(), `on top stand only: ${o.top.join(", ") || "none"}`);
  if (!await row(p, "Autumn").count()) return [...out, ["Clear", "Autumn doesn't stand in the list"]];
  const twice = await listFaults(p, { Autumn: 1 }, "in the list"); say("One place", !twice.length, twice.join("; "));
  const came = o.red.filter(x => !base.red.includes(x) && !allowed.includes(x)); say("Words", !came.length, `red words came in: ${N(came)}`);
  const c = await cell(p, "Autumn");
  say("Minimal", c.height <= base.tallest + 24, `Autumn's row is ${c.height} px high, the tallest other one ${base.tallest}`);
  say("Controls", c.controls === was.controls, `in Autumn's row stand: ${c.controls}; in Winter's: ${was.controls}`);
  for (const k of ["colour", "size", "weight", "font"] as const) say("Look", c[k] === was[k], `Autumn's name has the ${k} ${c[k]}, Winter's ${was[k]}`);
  say("Clear", !c.cut || was.cut, `Autumn isn't whole in sight: ${c.cut}`);
  say("Phone and computer", c.left >= -0.5 && c.right <= width + 0.5, `Autumn goes from ${c.left} to ${c.right} in a window of ${width}`);
  say("Phone and computer", c.lines <= Math.max(1, was.lines), `Autumn takes ${c.lines} lines, Winter ${was.lines}`);
  return out;
}
const A = `const a = document.querySelector("[data-t262d-autumn]"), r = a.closest("[data-frr-row]");`;
const LIST_BREAKS: Break[] = [
  ["Layout", "Back hidden", `for (const e of document.querySelectorAll("a, button")) if (/^(\\W*Back\\b|‹ ?Auctions$)/.test(e.innerText.trim())) style(e, "display: none")`],
  ["One place", "Autumn twice", `${A} const e = add(r.parentElement, "<p></p>"), two = r.cloneNode(true); for (const x of two.querySelectorAll("[data-t262d-autumn]")) x.removeAttribute("data-t262d-autumn"); e.replaceWith(two); back.push(() => two.remove())`],
  ["Minimal", "900 px under Autumn", `${A} style(a, "display: block; padding-bottom: 900px")`],
  ["Words", "LINE above the list", `${A} add(r.parentElement, ${N(`<p style="color:#c0392b">${LINE}</p>`)})`],
  ["Controls", "a file box", `${A} add(a.parentElement, '<input type="file">')`],
  ["Look", "Autumn in pink", `${A} style(a, "color: #ff69b4")`],
  ["Look", "Autumn in 17 px", `${A} style(a, "font-size: 17px")`],
  ["Clear", "Autumn covered", `${A} const c = add(document.body, "<div></div>"); style(c, "position: fixed; z-index: 2147483647; background: #ffffff; left: 0; top: 0; width: 100vw; height: 100vh")`],
  ["Phone and computer", "Autumn past the window", `${A} style(a, "position: relative; left: 1200px")`],
];

/** What the page says and how big it stands there: after an undo it must read as before. */
const reads = async (p: Page) => N([await p.evaluate(`[...document.querySelectorAll("[data-frr-row], #lg-frr-modal")].filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return [e.innerText, [...e.querySelectorAll("input, select, textarea")].map(x => x.value), Math.round(r.height), Math.round(r.width)]; })`), await look(p, LINE)]);
async function judged(p: Page, width: number, screen: string, find: () => Promise<Findings>, breaks: Break[]) {
  const found = await find(); tell(`T262 | design ${screen} | ${width} | ${found.length ? "WRONG: " + found.map(f => f.join(": ")).join(" || ") : "ok"}`);
  const missed: string[] = [];
  for (const [rule, what, code] of breaks) {
    await find(); const was = await reads(p); let says = "", threw = "";
    await planted(p, code, async () => { try { says = (await find()).filter(f => f[0] === rule && !found.some(x => x[1] === f[1])).map(f => f[1]).join("; "); } catch (e) { threw = String(e).slice(0, 200); } return ""; });
    await find(); const now = await reads(p); check(now === was, `the page reads as before after: ${what}`, [was, now]);
    if (says) note(rule, `${screen} ${width}: ${what}`, says); else missed.push(`${rule}: ${what}${threw && ", threw " + threw}`);
  }
  tell(`T262 | plants ${screen} | ${width} | ${breaks.length} planted, not seen: ${missed.join(" || ") || "none"}`);
  expect({ found, missed }, `${screen} at ${width}`).toEqual({ found: [], missed: [] });
}

/** Booked faults from before: printed with their measure, never red. */
async function olds(p: Page, width: number, inside: boolean) {
  const seen = await p.evaluate(`((width, inside) => {
    const out = [], say = (rule, what, saw) => out.push([rule, what, saw]), root = inside ? document.querySelector("#lg-frr-modal") : document.body, all = [...root.querySelectorAll("*")].filter(e => e.checkVisibility()), cs = getComputedStyle;
    const own = e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()), text = e => (e.innerText || "").replace(/\\s+/g, " ").trim(), LAY = "S0:OFFER-RULES-LAYOUT, ", OLD = "S0:EDITORS-OLD-LOOK, ";
    const caps = all.filter(e => own(e) && cs(e).textTransform === "uppercase"); if (caps.length) say("Look", OLD + "words in capitals", caps.length + ", first " + text(caps[0]).slice(0, 40));
    for (const e of all.filter(e => own(e) && text(e).length > 40 && text(e) === text(e).toUpperCase()).slice(0, 3)) say("Words", LAY + "a long line in capitals", text(e).length + " letters: " + text(e).slice(0, 60));
    for (const e of all.filter(e => own(e) && /priority \\(1 = highest\\)/i.test(text(e))).slice(-1)) say("Words", LAY + "the head of Priority", text(e).slice(0, 40));
    const boxes = all.filter(e => /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.tagName)), sizes = {}; for (const e of boxes) { const k = e.tagName.toLowerCase() + " " + cs(e).fontSize; sizes[k] = (sizes[k] || 0) + 1; }
    say("Look", OLD + "sizes of boxes and buttons", JSON.stringify(sizes)); if (inside) say("Minimal", LAY + "rows open in the window", boxes.filter(e => e.tagName !== "BUTTON").length + " boxes, " + boxes.filter(e => e.tagName === "BUTTON").length + " buttons");
    for (const e of all.filter(e => own(e) && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(cs(e).overflowX)).slice(0, 4)) say("Clear", OLD + "words cut", text(e).slice(0, 50) + ": " + e.scrollWidth + " in " + e.clientWidth + " px");
    if (!inside) for (const r of [...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility())) {
      const leaf = [...r.querySelectorAll("*")].find(e => own(e) && !e.closest("button") && text(e).length > 3), g = document.createRange(); if (leaf) { g.selectNodeContents(leaf); const n = new Set([...g.getClientRects()].map(q => Math.round(q.top))).size; if (n > 1) say("Phone and computer", LAY + "a name broken", text(leaf).slice(0, 30) + ": " + n + " lines"); }
      const b = [...r.querySelectorAll("button, a")].find(b => /^\\s*Duplicate\\s*$/.test(b.innerText)); if (!b) continue; let e = r, edge = width; while ((e = e.parentElement)) if (/auto|scroll|hidden/.test(cs(e).overflowX)) edge = Math.min(edge, e.getBoundingClientRect().right);
      const q = b.getBoundingClientRect(); if (q.right > edge + 1) say("Phone and computer", LAY + "Duplicate cut", "ends at " + Math.round(q.right) + ", the table's sight at " + Math.round(edge)); }
    return out; })(${width}, ${inside})`) as [string, string, string][];
  for (const [rule, what, saw] of seen) tell(`OLD ${rule} | ${inside ? "window" : "list"} ${width}: ${what} | ${saw}`);
}
/** Something stands wholly in the browser's window just now. */
const inSight = async (p: Page, at: ReturnType<typeof nameIn>) => { const b = await at.boundingBox(), v = p.viewportSize()!; return !!b && b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= v.width + 0.5 && b.y + b.height <= v.height + 0.5; };

/** (f) and, with the third rule, (g): a new rule whose Save is stored and whose answer is cut off, before or after Cancel. */
async function list(o: Open, width: number, screen: string, full: boolean) {
  const { p, h, w } = o, outside = (await view(p)).outside.map(x => x.text), red = await reds(p), winter = await cell(p, "Winter"), others: number[] = [];
  for (const n of full ? ["Winter", "No renters", LONG] : ["Winter", "No renters"]) others.push((await row(p, n).first().boundingBox())!.height);
  const base: Base = { winter, tallest: Math.round(Math.max(...others)), red };
  if (full) { const n = await net(o); await press(o, n, "Autumn", "well"); check(await windowGone(p), "set-up: Autumn's window is closed", stored(w)); await rest(h); await late(o, n, "Spring", "none"); } // T274: the red line comes from a Save that was never stored
  else { await newRule(p); await nameBox(p).fill("Autumn"); await lostSave(o, false); await cancel(o); await rest(h); }
  check(kept(w).filter(r => r.rule_name === "Autumn").length === 1, "set-up: Autumn is stored once", stored(w));
  await until(p, () => row(p, "Autumn").count(), Boolean, 4000); await p.mouse.move(1, 1);
  const there = await row(p, "Autumn").count() > 0, wrong: string[] = await listIsStore(p, w); if (there) await toMiddle(p, nameIn(p, "Autumn"));
  if (full) {
    const v = await view(p, outside, true), line = p.locator(LINES).first(); let both = false; if (N(v.outside.map(x => x.text)) !== N([RED])) wrong.push(`above the list stands ${N(v.outside)}, not "${RED}"`);
    if (await line.count()) {
      await toMiddle(p, line); both = there && await inSight(p, nameIn(p, "Autumn"));
      for (let i = 0; i < 12 && there && !both; i++) { await p.mouse.move(width / 2, 300); await p.mouse.wheel(0, 40); await settle(p); if (!await inSight(p, line)) { await toMiddle(p, line); break; } both = await inSight(p, nameIn(p, "Autumn")); }
      await p.mouse.move(1, 1); await settle(p);
    }
    await picture(p, screen); if (there && !both) { await toMiddle(p, nameIn(p, "Autumn")); await picture(p, `${screen}-autumn`); }
    if (await line.count()) await toMiddle(p, line); wrong.push(...(await lineFindings(p, width, outside)).map(f => f.join(": ")));
    tell(`T262 | ${screen} | ${width} | Autumn and the red line in one picture: ${both}`);
  } else { await picture(p, screen); if (there && !await inSight(p, nameIn(p, "Autumn"))) wrong.push("the picture doesn't show Autumn"); const now = (await view(p, outside)).outside; if (now.length) wrong.push(`above the list stands ${N(now)}`); }
  await olds(p, width, false); tell(`T262 | ${screen} | ${width} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"} | order: ${o.log()} | requests: ${asked(h)} | stored: ${stored(w)}`);
  if (there) await nameIn(p, "Autumn").evaluate((e: any) => e.setAttribute("data-t262d-autumn", ""));
  expect(wrong, `${screen} at ${width}: the list and its line`).toEqual([]);
  await judged(p, width, screen, () => listFindings(p, width, base, full ? [RED] : []), full ? [] : LIST_BREAKS);
}
/** (e): Winter two stored without an answer, Priority 5 from the set-up, then Delete. */
async function edit(o: Open, width: number, screen: string, full: boolean) {
  const { p, h, w } = o; await h.edit("Winter"); await nameBox(p).fill("Winter two"); if (full) await addCondition(p);
  await lostSave(o, false); await w.there({ priority: 5 }); check(short(w.one(w.winter)) === "Winter two, eligibility, 5, active", "set-up: Priority 5 is stored", stored(w));
  await inWindow(p, "Delete").click();
  // T305.2 asks in the page before sending DELETE.
  await p.getByRole("dialog", { name: /^Delete / }).getByRole("button", { name: "Delete", exact: true }).click();
  await until(p, () => mark(p, LINE), Boolean, 4000); await rest(h); await p.mouse.move(1, 1); await mark(p, LINE); await settle(p);
  const line = p.locator(LINES), itself = await line.count() ? await notWhole(line) : "not there";
  if (itself && await line.count()) { await line.evaluate((e: any) => e.scrollIntoView({ block: "nearest" })); await settle(p); } await picture(p, screen);
  tell(`T262 | ${screen} | ${width} | LINE without scrolling: ${itself || "whole in sight"} | the name in the same picture: ${await inSight(p, nameBox(p))} | order: ${o.log()} | requests: ${asked(h)} | stored: ${stored(w)}`); await olds(p, width, true);
  await judged(p, width, screen, () => windowFindings(p, width), full ? [] : WINDOW_BREAKS);
}
/** The page as it opens and the window untouched: pictures and the old faults only. */
async function opening(o: Open, width: number) {
  const { p, h } = o; await settle(p); await picture(p, "opening"); await olds(p, width, false);
  await h.edit("Winter"); await settle(p); await picture(p, "edit-untouched"); await olds(p, width, true);
  const save = inWindow(p, "Save rule"); await nameBox(p).focus(); for (let i = 0; i < 80 && !await save.evaluate((e: any) => e === e.ownerDocument.activeElement); i++) await p.keyboard.press("Tab");
  const ring = await save.evaluate((e: any) => { const s = (globalThis as any).getComputedStyle(e); return `reached by keyboard: ${e === e.ownerDocument.activeElement}, ground ${s.backgroundColor}, outline ${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}, offset ${s.outlineOffset}, shadow ${s.boxShadow}`; });
  tell(`OLD Look | window ${width}: S0:NAVY-RING-ON-NAVY, the ring on Save rule | ${ring}`);
}
const SCREENS = ["offer-rules", "offer-rule-edit", "fullest-list", "fullest-window", "opening"] as const;
async function visit(screen: typeof SCREENS[number], width: number) {
  const full = screen.startsWith("fullest"), w = await world({ full });
  try {
    const o = await open(w, width);
    await withEvidence(o.p, "design-" + screen, () => screen === "opening" ? opening(o, width) : screen === "offer-rules" || screen === "fullest-list" ? list(o, width, screen, full) : edit(o, width, screen, full));
  } finally { await w.close(); }
}

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`T262 the design at ${width}px`, () => {
  for (const screen of SCREENS) it(`T262 design ${screen} ${width}`, () => visit(screen, width), 115_000);
});
