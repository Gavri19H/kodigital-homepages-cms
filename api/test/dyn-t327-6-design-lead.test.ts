// T327, the design of a lead offer's What it sends: at rest and with 'Changed in another window…' standing; each rule is broken once per width.
import type { Page } from "playwright";
import { afterEach, describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { drawn, heard, inWorld, look, PRESS } from "./helpers/dyn-t253";
import { T, trial, WIDTHS } from "./helpers/dyn-t327-offers";

process.env.DESIGN_PICS ??= process.env.D2_PICS;
const ROOT = "[data-builder]", REGION = { root: ROOT, tables: true, panelSpacing: true, fits: true };
/** Not known to the shared judge: Save in the head, in sight; both buttons there; no wide page. */
const own = (p: Page) => p.evaluate(`(() => { const out = [], seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, save = [...document.querySelectorAll("[data-insp-host-save]")].find(seen);
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (scrollY === 0 && save.getBoundingClientRect().top > innerHeight) out.push({ rule: "Clear", says: "Save must be searched" });
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push({ rule: "Phone and computer", says: "the page scrolls sideways" });
  return out; })()`) as Promise<Finding[]>;
const read = async (p: Page) => [...await own(p), ...twice(await labels(p, ROOT)), ...await judge(p, REGION)];
const add = (html: string) => `document.querySelector("${ROOT}").insertAdjacentHTML("beforeend", ${JSON.stringify(`<div id="t327plant">${html}</div>`)})`;
const SAVE = `document.querySelectorAll("[data-insp-host-save]")`;
const PLANT: [string, string][] = [
  ["Layout", `${SAVE}.forEach(e => { e.style.display = "none"; })`],
  ["Minimal", add('<div style="height:1800px">.</div>')],
  ["One place", add("<label>Planted twice</label><label>Planted twice</label>")],
  ["Words", add("<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>")],
  ["Controls", add('<input type="file">')],
  ["Look", `${SAVE}.forEach(e => { e.style.background = "#ff69b4"; e.style.fontSize = "17px"; })`],
  ["Clear", `scrollTo(0, 0); ${SAVE}.forEach(e => { e.style.position = "relative"; e.style.top = "3000px"; })`],
  ["Phone and computer", add('<div style="width:2000px">wide</div>')],
];
const UNDO = `document.getElementById("t327plant")?.remove(); ${SAVE}.forEach(e => e.removeAttribute("style"))`;

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it(`Design lead-offer-sends ${width}`, () => trial("Design lead-offer-sends", width, b => inWorld(width, async (_w, h) => {
    const found = await read(h.p); b.that("at rest: the rules", "nothing", found, !found.length);
    await picture(h.p, "lead-offer-sends");
  })), T);
  it(`Design lead-offer-sends-changed ${width}`, () => trial("Design lead-offer-sends-changed", width, b => inWorld(width, async (w, h) => {
    await h.type("Here"); await w.there(); const before = (await look(h.p)).said, old = await read(h.p); await h.press(PRESS.b);
    const l = await look(h.p), words = [...heard(l, "b", before), ...await drawn(h.p, l, "b", width)]; b.that("the sentence", "once, red, at its button", words, !words.length);
    await picture(h.p, "lead-offer-sends-changed");
    const found = (await read(h.p)).filter(f => !old.some(o => o.rule === f.rule && o.says === f.says)); b.that("the sentence brings no new fault", "nothing", found, !found.length);
  })), T);
  it(`Design lead-offer-sends-planted ${width}`, () => trial("Design lead-offer-sends-planted", width, b => inWorld(width, async (_w, h) => {
    for (const [rule, put] of PLANT) {
      const old = (await read(h.p)).map(f => f.says); await h.p.evaluate(put); const red = (await read(h.p)).find(f => f.rule === rule && !old.includes(f.says)); await h.p.evaluate(UNDO);
      if (red) noteBreak(rule, `lead-offer-sends ${width}`, red.says); b.that(`planted against '${rule}'`, "heard", red?.says ?? "not heard", !!red);
    }
  })), T);
});
