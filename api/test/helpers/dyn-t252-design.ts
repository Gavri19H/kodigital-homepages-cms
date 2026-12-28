import type { Page } from "playwright";
import { expect } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding } from "./cms-design";
import { UNSURE, see } from "./dyn-t234-rig";
import { FE, LIB, ONE, PC, type Break } from "./dyn-t246-eyes";
import { lineCount, notWhole, settle, toTop, withoutMessages } from "./dyn-t252-pieces";

const N = JSON.stringify;
const run = <T>(p: Page, code: string) => p.evaluate<T>(`(() => { ${LIB}\n${code} })()`);
const width = (p: Page) => p.viewportSize()!.width;
const region = { root: "[data-t252-west]", content: 'a[href^="https://"], [data-t234d-own]', fits: true };
const faults: Break[] = [
  [FE, "hide Logic", 'put(five().tabs[2], {display:"none"})'],
  [ONE, "a second Address box for West", 'twin(T.field("West","Address"))'],
  ["Look", "pink Save, 17px", 'put(T.button("West","Save"), {color:"#ff00aa","font-size":"17px"})'],
  ["Minimal", "hide Analytics ID", 'put(T.field("West","Analytics ID"), {display:"none"})'],
];
const onFaults: Break[] = [[PC, "move Deactivate to a second row", 'by(T.button("West","Deactivate"), 0, 40)']];
const offFaults: Break[] = [
  ["Minimal", "Deactivate beside Save, West is Off", 'add(make("button","","Deactivate"), T.button("West","Save").parentElement)'],
  [PC, "move Save past the window", 'by(T.button("West","Save"), innerWidth, 0)'],
];
function verdict(rule: string, screen: string, p: Page, found: Finding[]) {
  const bad = found.filter(f => f.rule === rule).map(f => f.says);
  expect.soft(bad, `Design ${rule} ${screen} ${width(p)} — saw ${N(bad)}`).toEqual([]);
}
async function measure(p: Page, both: boolean, off: string[]): Promise<Finding[]> {
  const found = await run<Finding[]>(p, `
    marks({});
    const west = unit("West");
    west.setAttribute("data-t252-west","");
    const out = check({ strip:true, open:"West", width:innerWidth, off:${N(off)} });
    if (${both}) out.push(...check({open:"East", width:innerWidth, off:${N(off)}}));
    for (const tab of strip()?.tabs || []) {
      const style = ["fontSize","fontWeight","paddingTop","paddingRight","paddingBottom","paddingLeft"].map(k => css(tab,k));
      if (style.join() !== "11px,600,3px,8px,3px,8px") out.push({rule:"Look", says:flat(tab)+" tab font, weight and padding "+style.join()});
    }
    if (document.documentElement.scrollWidth > innerWidth+1) out.push({rule:"Phone and computer", says:"page width "+document.documentElement.scrollWidth+" at "+innerWidth});
    const bindings = new Map();
    for (const e of west.querySelectorAll("input,textarea,select,[role=switch]")) {
      if (!seen(e) && !(e === T.toggle("West") && e.closest("label") && seen(e.closest("label")))) continue;
      const k = e.getAttributeNames().filter(n => n.startsWith("data-site-")).sort().join() || e.name || e.id || e.getAttribute("aria-label") || e.outerHTML;
      if (bindings.has(k)) out.push({rule:"One place", says:"West has two controls for "+k});
      bindings.set(k,e);
    }
    return out;`);
  found.push(...await judge(p, region), ...twice(await labels(p, region.root)));
  return found;
}

// The only changed screen is Sites. The two messages have separate places,
// so measure them with the page intact, then leave them out for gaps and fit.
// off: the sites surely stored Off, they have no Deactivate.
export async function design(p: Page, screen: string, off: string[], both = false) {
  await toTop(p.locator('[data-panel="activation"]:visible'));
  await run(p, "return calm()");
  if (!both) await picture(p, screen);
  await withoutMessages(p, async () => {
    const clean = await measure(p, both, off);
    const rules = new Set([FE, ONE, "Words", "Controls", "Look", "Minimal", PC, ...clean.map(f => f.rule)]);
    for (const rule of rules) verdict(rule, screen, p, clean);
    for (const [rule, fault, put] of [...faults, ...(off.includes("West") ? offFaults : onFaults)]) {
      await run(p, put);
      await settle(p);
      try {
        const bad = (await measure(p, both, off)).find(f => f.rule === rule && !clean.some(c => c.rule === rule && c.says === f.says));
        expect.soft(bad, `Design ${rule} ${screen} ${width(p)} missed ${fault}`).toBeDefined();
        if (bad) noteBreak(rule, `${screen} ${width(p)} ${fault}`, rule + " — " + bad.says);
      } finally { await run(p, "return undo()"); await settle(p); }
    }
    for (const [rule, fault, html] of [
      ["Words", "paragraph", "<p>This long paragraph tells the reader how to use this setting and what happens when it changes.</p>"],
      ["Controls", "slider", "<input type=range>"],
    ] as const) {
      const put = `document.querySelector("[data-t252-west]").insertAdjacentHTML("beforeend",${N(html)})`;
      const undo = 'document.querySelector("[data-t252-west]").lastElementChild.remove()';
      const red = await breakIt(p, region, rule, `${screen} ${width(p)} ${fault}`, put, undo);
      expect.soft(red, `Design ${rule} ${screen} ${width(p)} missed ${fault}`).toBe(true);
    }
  });
}

async function readLines(p: Page, full: boolean): Promise<Finding[]> {
  await toTop(p.locator('[data-panel="activation"]:visible'));
  const out = await run<Finding[]>(p, `
    const all = refusal("", ${N(UNSURE)}), west = unit("West"), tabs = five();
    const out = [], pc = says => out.push({rule:"Phone and computer", says});
    for (const key of ${N(full ? ["top", "row"] : ["top"])}) {
      const es = all.filter(e => key === "row" ? west?.contains(e) : !west?.contains(e));
      if(es.length !== 1) { pc("UNSURE at "+key+" appears "+es.length+" times"); continue; }
      const e=es[0], b=textBox(e), c=getComputedStyle(e);
      T.mark(e, key);
      // The top line spans the white bar. A white surface there paints no highlight.
      const bg=hex(c.backgroundColor);
      if(hex(c.color)!=="#c0392b" || c.fontSize!=="11.5px" || c.fontWeight!=="600" || bg && !(key==="top" && bg==="#ffffff"))
        out.push({rule:"Look",says:key+" UNSURE "+[c.color,c.fontSize,c.fontWeight,c.backgroundColor].join()});
      if(key==="top") {
        if(!tabs || b.bottom > at(tabs.box).top + 1) pc("UNSURE ends at "+b.bottom+"; tabs start at "+tabs?.box.getBoundingClientRect().top);
      } else {
        const a=at(T.button("West","Save")), d=at(T.button("West","Deactivate"));
        if(over(b,a) || over(b,d) || !sameLine(a,b) && b.top<Math.max(a.bottom,d.bottom)-1) pc("West UNSURE outside beside/below: "+JSON.stringify({b,a,d}));
        for(const x of ["East","West"]) if(over(b,box(T.head(x)))) pc("UNSURE covers "+x);
      }
    }
    return out;`);
  for (const key of full ? ["top", "row"] : ["top"]) {
    const item = p.locator(`[data-t234-${key}]:visible`);
    if (await item.count() !== 1) continue;
    if (key === "row") {
      await see(p, 'T234.button("West","Save").scrollIntoView({block:"center"})');
      await settle(p);
      for (const name of ["Save", "Deactivate"]) {
        await see(p, `T234.mark(T234.button("West",${N(name)}),"action")`);
        const cut = await notWhole(p.locator("[data-t234-action]"));
        if (cut) out.push({ rule: PC, says: "West " + name + " " + cut });
      }
    }
    const lines = await lineCount(item), problem = await notWhole(item);
    if (lines > (key === "top" || width(p) === 1280 ? 1 : 2) || problem) out.push({ rule: PC, says: `${key} UNSURE: ${lines} lines ${problem}` });
  }
  return out;
}
export async function messages(p: Page, screen: string) {
  const full = screen === "launch-site-fullest";
  await toTop(p.locator('[data-panel="activation"]:visible'));
  if (full) {
    // Scroll just far enough for West, leaving the top line in the picture at 390.
    await see(p, 'T234.button("West","Save").scrollIntoView({block:"center"})');
    await settle(p);
    await run(p, `
      const top = refusal("",${N(UNSURE)}).find(e => !unit("West").contains(e));
      if (top) for (const parent of upTo(top)) {
        if (parent.scrollTop > 0 && at(top).top < 0) parent.scrollTop += Math.floor(at(top).top - 1);
      }`);
    await settle(p);
  }
  await picture(p, screen);
  const clean = await readLines(p, full);
  for (const rule of [PC, "Look"]) verdict(rule, screen, p, clean);
  for (const key of full ? ["top","row"] : ["top"]) {
    const e = `document.querySelector("[data-t234-${key}]")`;
    if (!await p.locator(`[data-t234-${key}]:visible`).count()) continue;
    for (const [rule, fault, put] of [[PC, "push off screen", `by(${e},innerWidth,0)`], ["Look", "pink", `put(${e},{color:"#ff00aa"})`]] as const) {
      await run(p, put);
      await settle(p);
      try {
        const red = (await readLines(p, full)).find(f => f.rule === rule && !clean.some(c => c.says === f.says));
        expect.soft(red, `Design ${rule} ${screen} ${width(p)} missed ${key} ${fault}`).toBeDefined();
        if (red) noteBreak(rule, `${screen} ${width(p)} ${key} UNSURE ${fault}`, rule + " — " + red.says);
      } finally { await run(p, "return undo()"); await settle(p); }
    }
  }
}
