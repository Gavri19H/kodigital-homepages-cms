// T327 design of the funnel's Settings, at rest and with the sentence standing. The marks, pictures and planted breaks are T229's.
import { describe, it } from "vitest";
import { withEvidence } from "./helpers/dyn-t228";
import type { Page } from "playwright";
import { breakIt, judge, noteBreak } from "./helpers/cms-design";
import { design } from "./helpers/dyn-t229-design";
import { LINE, PANEL, SAVE, TRIAL, book, lineIn, look, open, press, put, row, win } from "./helpers/dyn-t327-settings";

// An imported helper writes the word "undefined" there when no folder is given: then pictures would land in api/undefined.
if (process.env.D2_PICS) process.env.DESIGN_PICS = process.env.D2_PICS;
else if (process.env.DESIGN_PICS === "undefined") delete process.env.DESIGN_PICS;
// What the start version 44786ac7a already has at rest: printed as OLD, never a red row. Taken from its printed lines alone ("the design rules at rest" 390 and 1280: saw nothing).
const OLD: string[] = [];
const NOT_HERE = ["Side panel: the tabs Content, Style, Animation belong to a part of a section, this panel has none", "Canvas: no phone stands on this screen",
  "Clear: a person's judgement, the reviewer's", "Layout: no list and no phone on this screen, only the top bar is checked"];

/** Layout, what of it this screen has: Back, name, state, Preview, Publish and Save in one row above the five tabs. */
const topBar = (page: Page) => page.evaluate(`(() => { const box = e => e.getBoundingClientRect(), seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1 && box(e).height > 1;
  const said = e => ((e.getAttribute("aria-label") || "") + " " + (e.innerText || e.value || "")).replace(/\\s+/g, " ").trim(), all = [...document.querySelectorAll("body *")].filter(seen);
  const tab = all.find(e => e.matches("button, a, [role=tab]") && said(e) === "Screens"); if (!tab) return ["Layout: no tab Screens"];
  const top = all.filter(e => box(e).bottom <= box(tab).top + 2), press = top.filter(e => e.matches("button, a, summary")), out = [], mids = [];
  const want = { Back: press.find(e => /back|funnels|quotes|‹/i.test(said(e))), name: top.find(e => !e.children.length && said(e) === "Cover") || top.find(e => e.matches("input, h1, [contenteditable]") && said(e).includes("Cover")), state: top.find(e => !e.children.length && /^(Draft|Active|Live|On|Off|Blocked)$/i.test(said(e))),
    Preview: press.find(e => /preview|▶/i.test(said(e))), Publish: press.find(e => /publish/i.test(said(e))), Save: press.find(e => /(^| )save$/i.test(said(e))) };
  for (const [n, e] of Object.entries(want)) if (!e) out.push("Layout: no " + n + " in the top bar"); else mids.push((box(e).top + box(e).bottom) / 2);
  if (mids.length && Math.max(...mids) - Math.min(...mids) > 8) out.push("Layout: the top bar isn't one row"); return out; })()`) as Promise<string[]>;
const hideSave = (page: Page, on: boolean) => page.evaluate(`for (const e of document.querySelectorAll("button, a")) if (/^save$/i.test(e.textContent.trim()) && !e.closest(${JSON.stringify(PANEL)})) { ${on ? `e.style.setProperty("transition", "none", "important"); e.style.setProperty("display", "none", "important")` : `e.style.removeProperty("display"); e.style.removeProperty("transition")`}; }`);

/** Layout and Minimal with their planted breaks. Minimal: the folds as they stand after opening, closed, and all of the panel inside the window. */
async function two(page: Page, width: number, at: string): Promise<string[]> {
  const out = await topBar(page);
  await hideSave(page, true); const red = (await topBar(page)).find(x => !out.includes(x)); await hideSave(page, false);
  if (red) noteBreak("Layout", `${at}: Save hidden in the top bar`, red); else out.push("blind for Layout: Save hidden in the top bar");
  const folds = (open: boolean) => page.evaluate(`for (const d of document.querySelectorAll(${JSON.stringify(PANEL + " [data-fs-fold]")})) d.open = ${open}`);
  await folds(false);
  const region = { root: PANEL, content: "[data-t229-content]", fits: true };
  for (const f of await judge(page, region)) if (f.rule === "Minimal") out.push(`Minimal: ${f.says}`);
  const tall = `{ const d = document.createElement("div"); d.id = "t327-tall"; d.style.cssText = "width:20px!important;height:2000px!important;flex:none!important"; d.textContent = "x"; document.querySelector(${JSON.stringify(PANEL)}).append(d); }`;
  if (!await breakIt(page, region, "Minimal", `${at}: a block 2,000 px high`, tall, `document.getElementById("t327-tall")?.remove()`)) out.push("blind for Minimal: a block 2,000 px high");
  await folds(true);
  return out;
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  for (const state of ["at rest", "with the sentence"] as const) it(`Design screens-settings ${state} ${width}`, TRIAL, async () => {
    const st = await open(width), b = book("Design screens-settings", width);
    try {
      const w = await win(st), { page } = w;
      await withEvidence(page, "design-settings", async () => {
        if (state === "with the sentence") {
          await st.s.send("PUT", `/variants/${st.version}`, { lander_headline: "There" });
          await put(page, row("Headline"), "Here"); await press(w);
          b.say("the sentence stands", await lineIn(page), LINE, (await look(page)) || "no line");
          // One place: once, in the panel, beside its Save, whole and not cut off.
          const at = await page.evaluate(`(() => { const all = [...document.querySelectorAll("body *")].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.includes(${JSON.stringify(LINE)})));
            const e = all[0], r = e && e.getBoundingClientRect(), s = document.querySelector(${JSON.stringify(SAVE)}).getBoundingClientRect();
            return { times: all.length, inside: !!e && !!e.closest(${JSON.stringify(PANEL)}), cut: !!e && (e.scrollWidth > e.clientWidth + 1 || r.left < 0 || r.right > innerWidth), away: e ? Math.round(Math.max(0, r.top - s.bottom, s.top - r.bottom)) : -1 }; })()`) as Record<string, any>;
          b.say("once, in the panel, by its Save, not cut", at.times === 1 && at.inside && !at.cut && at.away >= 0 && at.away <= 40, "1, inside, whole, within 40", at);
        }
        const wrong = await design(page, `screens-settings${state === "at rest" ? "" : "-line"}`, width, { root: PANEL, tabs: true, fits: false, names: ["East"] });
        wrong.push(...await two(page, width, `screens-settings ${state} ${width}`));
        const fresh = wrong.filter(x => !OLD.includes(x));
        b.say(`the design rules ${state}`, !fresh.length, "nothing new", fresh.length ? fresh.join(" ; ") : "nothing new");
        for (const line of wrong) process.stdout.write(`T327 | Design screens-settings | ${OLD.includes(line) ? "OLD" : "NEW"} ${line.slice(0, 300)} ${width}\n`);
        if (state === "at rest") for (const why of NOT_HERE) b.notHere(why);
      });
      b.end();
    } finally { await st.close(); }
  });
});
