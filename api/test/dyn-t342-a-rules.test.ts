// @ts-nocheck -- see helpers/dyn-t342-a.
// T342.1: Offer rules: the line after a refused press fits what was pressed. From the page of the order alone; every case has a world of its own.
// The four facts of stored(): Winter, No renters, the long rule (on, off, gone), the copies of No renters. At first: on on off 0.
import { describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inRow, inWindow, nameBox, reds, said, settle, until } from "./helpers/dyn-t249";
import { answer, question, spots, REFUSED, UNSURE } from "./helpers/dyn-t305";
import { calm, press } from "./helpers/dyn-t324";
import { LINE, LONG, RENTERS, SHORT, broke, deletedElsewhere, elsewhere, goes, place, refused, rules, say, whole } from "./helpers/dyn-t342-a";

vi.setConfig({ testTimeout: 100_000 });
const N = JSON.stringify, WAYS = [["Disable", "Winter", "off on off 0"], ["Enable", LONG, "on on on 0"], ["Delete", RENTERS, "on gone off 0"]];
const word = name => name === LONG ? "the long rule" : name;

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T342.1 line 1 disable ${width}: changed in a second window, Disable here`, () => rules("line 1 disable", width, async t => {
    await t.o.fresh(); await elsewhere(t.w, "Winter", { priority: 2 }); await refused(t, "Disable, changed elsewhere", "Disable", "Winter");
    await refused(t, "Disable once more, no reload", "Disable", "Winter");
  }));
  it(`T342.1 line 1 space ${width}: the same by keyboard`, () => rules("line 1 space", width, async t => {
    await t.o.fresh(); await elsewhere(t.w, "Winter", { priority: 2 }); await refused(t, "Space on Disable", "Disable", "Winter", { press: { by: "Space" } });
  }));
  for (const [what, name] of WAYS.slice(1)) it(`T342.1 line 2 ${what.toLowerCase()} ${width}: changed in a second window`, () => rules("line 2 " + what.toLowerCase(), width, async t => {
    await t.o.fresh(); await elsewhere(t.w, name, { priority: 5 }); await refused(t, `${what}, ${word(name)} changed elsewhere`, what, name);
  }));
  for (const [what, name] of WAYS) it(`T342.1 line 2 deleted ${what.toLowerCase()} ${width}: the second window deleted the rule`, () => rules("line 2 deleted " + what.toLowerCase(), width, async t => {
    await t.o.fresh(); await deletedElsewhere(t.w, name); await refused(t, `${what}, ${word(name)} deleted elsewhere`, what, name);
  }));
  it(`T342.1 line 2 duplicate ${width}: refused as changed (decision 1)`, () => rules("line 2 duplicate", width, async t => {
    await t.o.fresh(); t.o.net.way = "refused"; t.o.net.status = 412; await refused(t, "Duplicate answered 412", "Duplicate", RENTERS); t.o.back();
  }));
  // Each press has a world of its own: the stored press before it can't have changed the next rule. The first press has to be refused, else the case says nothing about the second.
  for (const [what, name, facts] of WAYS) it(`T342.1 line 3 reload ${what.toLowerCase()} ${width}: after the reload the press is stored`, () => rules("line 3 reload " + what.toLowerCase(), width, async t => {
    await t.o.fresh(); await elsewhere(t.w, name, { priority: 6 }); await refused(t, `${what}, ${word(name)} changed elsewhere`, what, name); await t.o.fresh();
    const left = []; for (const l of [SHORT, LINE]) if ((await spots(t.p, l)).length) left.push(`${N(l)} stands there after the reload`); say(t, "reload", "no line", left.join() || "no line", left);
    await goes(t, `${what} after the reload`, what, name, facts);
  }));
  it(`T342.1 line 4 edit ${width}: typed in the window of Edit: the longer line, as today`, () => rules("line 4 edit", width, async t => {
    const { p, w } = t; await t.o.fresh(); await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await until(p, () => nameBox(p).inputValue(), v => v === "Winter", 3000);
    await nameBox(p).fill("Winter leads"); await elsewhere(w, "Winter", { priority: 2 }); const was = whole(w), before = await reds(p); /* the four red 'Delete' of the rows and the window stand there before the press */ await inWindow(p, "Save rule").click(); await calm(t.o); await settle(p);
    const bad = [await said(p, LINE, "window", before, "Winter leads")].filter(Boolean); if ((await spots(p, SHORT)).length) bad.push("the short line stands there too"); if (whole(w) !== was) bad.push("something was stored");
    say(t, "Save rule, changed elsewhere", "the longer line in the window, the name stays, nothing stored", N(await place(p, LINE)).slice(0, 200), bad);
  }));
  it(`T342.1 line 4 delete ${width}: Delete inside the window: the longer line, as today`, () => rules("line 4 delete", width, async t => {
    const { p, w } = t; await t.o.fresh(); await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await until(p, () => nameBox(p).inputValue(), v => v === "Winter", 3000);
    await elsewhere(w, "Winter", { priority: 2 }); const was = whole(w), asked = p.asked.length; await inWindow(p, "Delete").click(); if ((await question(p, "Winter", asked)).how === "page") await answer(p, "yes").click(); await calm(t.o); await settle(p);
    await until(p, async () => (await spots(p, LINE)).length, k => k > 0, 3000); const s = await place(p, LINE), bad = []; if (s.count !== 1 || !s.dialog) bad.push(`the longer line stands ${s.count} times in the window`); if ((await spots(p, SHORT)).length) bad.push("the short line stands there"); if (whole(w) !== was) bad.push("something was stored");
    say(t, "Delete in the window, changed elsewhere", "the longer line in the window, nothing stored", N(s).slice(0, 200), bad);
  }));
  it(`T342.1 leave alone lines ${width}: no answer and refused keep their words and their place`, () => rules("leave alone lines", width, async t => {
    const { p, o, w } = t, places = [];
    for (const [way, line] of [["dropped", UNSURE], ["refused", REFUSED]]) {
      await o.fresh(); o.net.way = way; const was = whole(w); await press(o, "Disable", "Winter"); await calm(o); await until(p, async () => (await spots(p, line)).length, k => k > 0, 3000); const s = await place(p, line), bad = []; o.back(); places.push(s);
      if (s.count !== 1) bad.push(`${N(line)} stands there ${s.count} times`); if (s.under) bad.push(`it stands under ${N(s.under.slice(0, 40))}, today it stands above the list`); for (const l of [SHORT, LINE]) if ((await spots(p, l)).length) bad.push(`${N(l)} stands there`); if (whole(w) !== was) bad.push("something was stored");
      say(t, `Disable, ${way}`, `${N(line)} above the list`, N(s).slice(0, 300), bad);
    }
  }));
});

// One world, the window is made narrower with the line on it; 390 and 1280 with a world of their own: 'line 1 disable'.
describe.skipIf(!hasSqlite)("six widths", () => {
  it("T342.1 line widths: the red line whole, under its own row, not past the edge", () => rules("line widths", 1280, async t => {
    await t.o.fresh(); await elsewhere(t.w, "Winter", { priority: 2 }); await refused(t, "Disable, changed elsewhere", "Disable", "Winter");
    for (const w of [1280, 1024, 900, 768, 641, 390]) { await t.p.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await settle(t.p); await t.p.waitForTimeout(300); const s = await place(t.p, SHORT), bad = [...await broke(t.p, SHORT)];
      if (s.count !== 1) bad.push(`it stands there ${s.count} times`); else { if (!s.under.includes("Winter") || s.gap > 24) bad.push(`it stands under ${N(s.under.slice(0, 40))}, ${s.gap} px`); if (s.left < 0 || s.right > s.wide) bad.push(`it ends at ${s.right} of ${s.wide}`); if (s.scrolls) bad.push("the page scrolls sideways"); } say(t, `${w} px`, "whole, right under Winter", N(s).slice(0, 300), bad); }
  }));
});
