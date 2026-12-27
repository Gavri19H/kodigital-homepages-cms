// T262, the design of what this batch changed: the red line above the list with the new rule in it (offer-rules), and LINE under the window's three
// buttons (offer-rule-edit). T257's design half, its window half turned to LINE. What was wrong before is printed as OLD and turns nothing red.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { AUCTION, LINE, LONG, check, inWindow, lineCount, look, mark, nameBox, notWhole, picture, planted, row, settle, until, withEvidence, world, type Page } from "./helpers/dyn-t249";
import { LINES, addCondition, newButton, newRule, note, rest, tell, view } from "./helpers/dyn-t257";
import { RED, asked, lostSave, open } from "./helpers/dyn-t262";

const N = JSON.stringify;
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number]; type Screen = "offer-rules" | "offer-rule-edit"; type Findings = [Rule, string][];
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
const LINE_BREAKS: [Rule, string, string][] = [
  ["Layout", "Back hidden", `for (const e of document.querySelectorAll("a, button")) if (/^(\\W*Back\\b|‹ ?Auctions$)/.test(e.innerText.trim())) style(e, "display: none")`],
  ["Layout", "the line under the first row", `const r = [...document.querySelectorAll("[data-frr-row]")].find(e => e.checkVisibility()); style(line, "position: relative; top: " + (r.getBoundingClientRect().bottom - line.getBoundingClientRect().top + 10) + "px")`],
  ["One place", "the line twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + " </p>")`],
  ["One place", "Autumn gone from the list", `const r = [...document.querySelectorAll("[data-frr-row]")].find(r => /\\bAutumn\\b/.test(r.innerText)); if (r) style(r, "display: none")`],
  ["Minimal", "the line 300 px high", `style(line, "min-height: 300px; display: block")`],
  ["Words", "another sentence", `words(line, "Something went wrong here")`],
  ["Controls", "+ New rule hidden", `for (const e of document.querySelectorAll("a, button")) if (/^\\+\\s*New rule$/i.test(e.innerText.trim())) style(e, "display: none")`],
  ["Look", "the line in pink", `style(line, "color: #ff69b4")`], ["Look", "the line in 17 px", `style(line, "font-size: 17px")`], ["Look", "a ground", `style(line, "background-color: #fde8e8")`],
  ["Clear", "the line covered", `const r = line.getBoundingClientRect(); add(document.body, '<div style="position:fixed;z-index:2147483647;background:#fff;left:0;width:100vw;height:' + (r.height + 20) + 'px;top:' + (r.top - 10) + 'px"></div>')`],
  ["Phone and computer", "the line past the window", `style(line, "position: relative; left: 1200px")`],
];

async function windowFindings(p: Page, width: number): Promise<Findings> {
  const out: Findings = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const v = await view(p); if (!v.open) return RULES.map(r => [r, "no window is open after the refused Delete"]);
  const at = p.locator(LINES); if (await at.count() !== 1) return RULES.map(r => [r, `LINE isn't there to judge, red in the window: ${N(v.inside.filter(x => x.red).map(x => x.text))}`]);
  const show = (css: string) => p.locator(css).first().evaluate((e: any) => e.scrollIntoView({ block: "nearest" }));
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
  const mid = b.map(x => (x.top + x.bottom) / 2), lines = await lineCount(at), [r] = await boxes(p, LINES);
  say("Phone and computer", b.length === 3 && Math.max(...mid) - Math.min(...mid) <= 2 && b.every(x => x.left >= -0.5 && x.right <= width + 0.5), `Save rule, Cancel, Delete don't stand in one row inside ${width}: ${N(b)}`);
  say("Phone and computer", lines <= (width === 390 ? 2 : 1) && r && r.left >= -0.5 && r.right <= width + 0.5, `LINE takes ${lines} rows, from ${r?.left} to ${r?.right} in a window of ${width}`);
  for (const name of ["Save rule", "Cancel", "Delete"]) { const one = inWindow(p, name); if (await one.count() !== 1) continue; await one.evaluate((e: any) => e.scrollIntoView({ block: "nearest" })); const cut = await notWhole(one); say("Phone and computer", !cut, `${name} isn't whole in sight: ${cut}`); }
  return out;
}
const T = `document.querySelector("${TITLE}")`;
const WINDOW_BREAKS: [Rule, string, string][] = [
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

/** What was wrong before this batch and is booked: printed, never red. */
async function old(p: Page, screen: Screen, width: number) {
  const got = await p.evaluate(`(() => { const win = ${screen === "offer-rules"} ? document : document.querySelector("#lg-frr-modal"), seen = e => e.checkVisibility(), out = [], cs = getComputedStyle;
    const rows = [...document.querySelectorAll("[data-frr-row]")].filter(seen);
    if (win === document) { const cut = rows.flatMap(r => [...r.querySelectorAll("button, a")]).filter(b => seen(b) && b.getBoundingClientRect().right > innerWidth); if (cut.length) out.push("Phone and computer | S0:OFFER-RULES-LAYOUT, buttons of the rows past the window: " + [...new Set(cut.map(b => b.innerText.trim()))].join(", ") + " | to " + Math.round(Math.max(...cut.map(b => b.getBoundingClientRect().right))) + " px");
      const long = rows.flatMap(r => [...r.querySelectorAll("*")]).find(e => !e.children.length && e.innerText.trim() === ${N(LONG)}); if (long) { const g = document.createRange(); g.selectNodeContents(long); const n = new Set([...g.getClientRects()].map(q => Math.round(q.top))).size; if (n > 2) out.push("Layout | S0:OFFER-RULES-LAYOUT, the long name | " + n + " lines"); } }
    const small = [...win.querySelectorAll("input, select, button")].filter(e => seen(e) && parseFloat(cs(e).fontSize) >= 13 && parseFloat(cs(e).fontSize) < 14); if (small.length) out.push("Look | S0:EDITORS-OLD-LOOK, boxes and buttons in 13 px | " + small.length);
    const caps = [...win.querySelectorAll("*")].filter(e => seen(e) && !e.children.length && e.innerText.trim() && cs(e).textTransform === "uppercase"); if (caps.length) out.push("Look | S0:EDITORS-OLD-LOOK, words in capitals | " + caps.length + ", first " + caps[0].innerText.trim().slice(0, 40));
    return out; })()`) as string[];
  for (const one of got) tell(`OLD ${one} | ${screen} ${width}`);
}

/** offer-rules: (g) with the third rule; offer-rule-edit: (e) with one condition added. Every picture before the first planted fault. */
async function visit(screen: Screen, width: number): Promise<{ found: Findings; missed: Findings }> {
  const w = await world({ full: true });
  try {
    const o = await open(w, width), { h, p } = o, missed: Findings = []; let found: Findings = [];
    await withEvidence(p, "design-" + screen, async () => {
      const before = (await view(p)).outside.map(x => x.text); let read = () => windowFindings(p, width), breaks = WINDOW_BREAKS;
      const middle = async (at: string) => { await p.locator(at).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })); await settle(p); };
      if (screen === "offer-rules") {
        await newRule(p); await nameBox(p).fill("Autumn"); await lostSave(o, true); await rest(h); await until(p, () => row(p, "Autumn").count(), Boolean, 3000);
        await view(p, before, true); read = () => lineFindings(p, width, before); breaks = LINE_BREAKS;
        if (await p.locator(LINES).count()) await middle(LINES); await picture(p, "fullest-list");
        if (await row(p, "Autumn").count()) await row(p, "Autumn").first().evaluate((e: any) => e.scrollIntoView({ block: "center" })); await settle(p); await picture(p, screen);
        await p.evaluate("scrollTo(0, 0)"); if (await p.locator(LINES).count()) await middle(LINES);
      } else {
        await h.edit("Winter"); await addCondition(p); await nameBox(p).fill("Winter two"); await lostSave(o, false); await w.there({ priority: 5 });
        await inWindow(p, "Delete").click(); await until(p, () => mark(p, LINE), Boolean, 4000); await rest(h); await mark(p, LINE);
        await p.locator("#lg-frr-name").evaluate((e: any) => e.scrollIntoView({ block: "center" })); await settle(p); await picture(p, screen);
        await inWindow(p, "Save rule").scrollIntoViewIfNeeded(); if (await p.locator(LINES).count()) await p.locator(LINES).evaluate((e: any) => e.scrollIntoView({ block: "end" })); await settle(p); await picture(p, "fullest-window");
      }
      await old(p, screen, width); found = await read(); const first = N(found);
      if (await p.locator(LINES).count() === 1) { for (const [rule, what, code] of breaks) {
        let says: string[] = []; await planted(p, code, async () => { says = (await read()).filter(f => f[0] === rule && !found.some(x => x[1] === f[1])).map(f => f[1]); return ""; });
        if (says.length) note(rule, `${screen} ${width}: ${what}`, says.join("; ")); else missed.push([rule, `a planted fault passes: ${what}`]);
      } const end = N(await read()); check(end === first, "the page reads as before after the planted faults", [first, end]); }
      tell(`T262 | design ${screen} | ${width} | ${found.length ? "WRONG: " + found.map(f => f.join(": ")).join(" || ") : "ok"}${missed.length ? " | " + N(missed) : ""} | order: ${o.log()} | requests: ${asked(h)}`);
    });
    return { found, missed };
  } finally { await w.close(); }
}
/** One visit serves the eight rules of a screen; picked alone with -t, a rule makes the visit itself. */
const visits = new Map<string, ReturnType<typeof visit>>();
function visited(screen: Screen, width: number) { const key = screen + width; if (!visits.has(key)) visits.set(key, visit(screen, width)); return visits.get(key)!; }

for (const width of [1280, 390]) describe.skipIf(!hasSqlite)(`T262 design, ${width}px`, () => {
  for (const screen of ["offer-rules", "offer-rule-edit"] as const) for (const rule of RULES)
    it(`Design ${rule} ${screen} ${width}`, async () => { const { found, missed } = await visited(screen, width), of = (l: Findings) => l.filter(f => f[0] === rule).map(f => f[1]);
      expect([...of(found), ...of(missed)], `${rule} on ${screen} at ${width}`).toEqual([]); }, 115_000);
});
