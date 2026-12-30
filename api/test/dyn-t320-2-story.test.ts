// T320.2 for Story's ‘Text size’: Large and Extra large are a widget's names and the number has no row of its own, so the pairs' table cannot hold it.
// Every row has its own funnel and is read at 390 and 1280, on every slide, the hidden ones too. All of it: -t "Story size".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { panel, phone, visit } from "./helpers/dyn-t308-page";
import { begin, type Obj } from "./helpers/dyn-t320-picks";
import { both, history, isName, isNumber, js, leaves, N, onCanvas, open, owners, part, pick, picsDir, quiet, read, reset, sizeKeys, row, saveSection, screen, start, sure, turn, type, WIDTHS, type Ed, type Mine, type Pair, type World } from "./helpers/dyn-t320-2-size";
const T = 240_000, PX = 31, LARGE = [28, 48], SLIDES = 3, LOGO = "part-story/style/logo-on-photo-slides";
const story: Pair = { name: "Story size", entry: "part-story", named: ["/text-size"], key: "text.size", exact: "/text-size", names: ["Large", "Extra large", "Extra large"], px: [PX, 37], font: true,
  older: { name: ["props.dyn.story_settings.text_size", ["large", "extra_large", "extra_large"]], number: "props.no_older_number" },
  owner: /^(props\.dyn\.story_settings\.text_size$|look\..*text\.(size|scale))/ };

/* ---------- every slide's text ---------- */
interface Slides { sizes: number[]; hidden: number }
const slides = (one: Mine, inFrame: boolean) => `(()=>{const d=${inFrame ? `document.querySelector("${phone}").contentDocument` : "document"},w=d.defaultView,
  at=[...d.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')],texts=[...new Set(at.flatMap(e=>[...e.querySelectorAll("[data-lg-story-text]")]))];
  return {sizes:texts.flatMap(t=>[...new Set([t,...t.querySelectorAll("*")].filter(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())).map(e=>Math.round(parseFloat(w.getComputedStyle(e).fontSize)*10)/10))]),
    hidden:texts.filter(t=>t.closest("[hidden],[inert],[aria-hidden=true]")||!t.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).length}})()`;
const wrong = (s: Slides, want: number) => s.sizes.length === SLIDES && s.sizes.every(x => Math.abs(x - want) <= 0.5) ? "" : `the slides draw ${N(s.sizes)}, not ${SLIDES} times ${want}`;
const canvasAt = async (p: Ed, one: Mine, width: number) => { await onCanvas(p, one, story, width); await quiet(p); return js<Slides>(p, slides(one, true)); };
const cv = (p: Ed, one: Mine) => both(x => canvasAt(p, one, x));
/** The page is read twice: as it opens, and once the text of the first slide has come in. */
const pageAt = async (w: World, one: Mine, width: number) => { const p = await w.s.open(width, 844); try { await visit(p, one, width); const a = await js<Slides>(p, slides(one, false)); await p.waitForTimeout(1300); return [a, await js<Slides>(p, slides(one, false))]; } finally { await p.context().close(); } };
const pages = (w: World, one: Mine) => Promise.all(WIDTHS.map(x => pageAt(w, one, x)));
const sizes = (s: Slides[]) => s.map((x, i) => `${WIDTHS[i]}: ${x.sizes.join("/")}`).join(", ");

/* ---------- one Story of three slides, with its own funnel ---------- */
async function mine(w: World, change: (x: Obj) => void = () => {}) {
  const one = await screen(w, story, "clean");
  await begin(w, one, x => { const first = x.props.slides[0]; x.props.slides = Array.from({ length: SLIDES }, (_, i) => ({ ...first, ...x.props.slides[i], text: "Slide text " + (i + 1), time: 8 })); delete x.props.text_size_drawn; change(x); });
  return one;
}
const say = (r: { picked: string[]; number: string }) => `${r.picked.join("+") || "no name"}, box ‘${r.number}’`;
const stored = (c: Obj) => (owners(c, story).join(" + ") || "no size") + (c.props.text_size_drawn ? " (marked)" : "");
const others = (c: Obj) => Object.entries(leaves(c)).filter(([k]) => !story.owner.test(k) && k !== "props.text_size_drawn").map(([k, v]) => k + "=" + N(v));
const moved = (a: Obj, b: Obj) => { const x = others(a), y = others(b); return [...x.filter(v => !y.includes(v)).map(v => "gone " + v), ...y.filter(v => !x.includes(v)).map(v => "new " + v)]; };
/** A setting beside the size: ‘Logo on photo slides’, which draws no text. */
async function logo(p: Ed) {
  const did = await js<string>(p, `(()=>{const seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1,r=[...document.querySelectorAll(${N(panel)}+' [data-insp-control="${LOGO}"]')].find(seen),b=r&&[...r.querySelectorAll("button[aria-pressed=false],[role=radio][aria-checked=false]")].find(e=>seen(e)&&/^(Shown|Hidden)$/.test(e.textContent.trim()));if(b){b.click();return b.textContent.trim()}
    const s=r&&[...r.querySelectorAll("select")].find(seen),o=s&&[...s.options].find(o=>!o.selected&&/^(Shown|Hidden)$/.test(o.text.trim()));if(!o)return "";s.value=o.value;s.dispatchEvent(new Event("input",{bubbles:true}));s.dispatchEvent(new Event("change",{bubbles:true}));return o.text.trim()})()`);
  if (!did) throw Error("no ‘Logo on photo slides’ to change"); await quiet(p); return "Logo " + did;
}
const here = (id: string, body: Parameters<typeof row>[1]) => turn(() => row(id, body));

describe("T320.2 Story size, one value", () => {
  let w: World; beforeAll(async () => { w = await start(["part-story"]); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
  for (const [kind, comes] of [["plain", undefined], ["with ‘Text comes in’", "fades_up_after"]] as const) it.concurrent(`Story size rows 1 and 2, ${kind}, at 390 and 1280`, () => here(`Story size 1+2 ${kind}`, async (red, note) => {
    const one = await mine(w, x => { if (comes) x.props.text_comes = comes; }), p = await open(w, one); try {
      const drawn = (when: string, where: string, got: Slides[], want: number[]) => got.forEach((s, i) => { const why = wrong(s, want[i]!); if (why) red(`${when}, ${where} ${WIDTHS[i]}: ${why}`); });
      const shows = async (when: string, name: string | null) => {
        let last = ""; const why = await sure(p, async () => { const r = await read(p, story); last = say(r); return !r.place ? "no box for a number seen" : name ? isName(r, name, PX) : isNumber(r, PX); });
        if (why) red(`${when}, panel: ${why}`); note(`${when}: panel ${last}`); };
      const kept = async (when: string, name: string | null, want: number[]) => {
        await saveSection(p, one); const c = await part(w, one), o = owners(c, story); note(`${when} stored ${stored(c)}`);
        if (o.length > 1 || !name && !(o.length === 1 && o[0]!.endsWith("=" + PX)) || name && (o.some(x => x.endsWith("=" + PX)) || c.props.text_size_drawn)) red(`${when}, stored: ${stored(c)}`);
        if (comes && c.props.text_comes !== comes) red(`${when}, stored: ‘Text comes in’ is ${c.props.text_comes}`);
        await shows(when + ", reloaded", name); const again = await cv(p, one); drawn(when + ", reloaded", "canvas", again, want); note(`canvas ${sizes(again)}`);
        const v = await pages(w, one); v.forEach((two, i) => two.forEach((s, k) => { const why = wrong(s, want[i]!); if (why) red(`${when}, visitor ${WIDTHS[i]}${k ? " a moment later" : ""}: ${why}`); if (!s.hidden) red(`visitor ${WIDTHS[i]}: no hidden slide was read`); })); note(`visitor ${sizes(v.map(x => x[1]!))}`); };
      await pick(p, story, "Extra large"); const big = await cv(p, one); note(`Extra large draws ${sizes(big)}`); if (big.some((s, i) => !wrong(s, LARGE[i]!))) red("Extra large draws like Large");
      await pick(p, story, "Large"); drawn("Large", "canvas", await cv(p, one), LARGE);
      await type(p, story, PX); await shows(`Large, then ${PX}`, null); drawn(`Large, then ${PX}`, "canvas", await cv(p, one), [PX, PX]);
      if (picsDir()) await p.screenshot({ path: `${picsDir()}/story-${comes ? "comes" : "plain"}-typed.png` });
      if (!comes) { // the wrong reading, planted once: the last slide keeps the name's size
        const last = `[...document.querySelector("${phone}").contentDocument.querySelectorAll('[data-question-id="${one.q}"] [data-lg-story-text],[data-lg-dyn-id="${one.q}"] [data-lg-story-text]')].pop()`;
        await js(p, `(()=>{const e=${last};e.t320=e.style.cssText;e.style.setProperty("font-size","28px","important")})()`); const says = wrong(await js<Slides>(p, slides(one, true)), PX); await js(p, `(()=>{const e=${last};e.style.cssText=e.t320})()`);
        if (!says) throw Error("the test missed a planted fault: a hidden slide drawn at 28"); noteBreak("T320.2 Story size", "a hidden slide keeps 28", says); note("planted, noticed: " + says);
      }
      await kept(`Large, then ${PX}`, null, [PX, PX]);
      await pick(p, story, "Large"); await shows(`${PX}, then Large`, "Large"); if (picsDir()) await p.screenshot({ path: `${picsDir()}/story-${comes ? "comes" : "plain"}-large-again.png` }); drawn(`${PX}, then Large`, "canvas", await cv(p, one), LARGE); await kept(`${PX}, then Large`, "Large", LARGE);
    } finally { await p.context().close(); }
  }), T);

  it.concurrent("Story size row 3, Undo, Redo and Reset at 390 and 1280", () => here("Story size 3", async (red, note) => {
    const one = await mine(w), p = await open(w, one); try {
      const now = async () => { const r = await read(p, story); return `${say(r)}, canvas ${sizes(await cv(p, one))}`; }, before = await part(w, one);
      expect(sizeKeys(before, story)).toEqual([]);
      const theme = await read(p, story), visitor = await pages(w, one);
      expect(theme).toMatchObject({ marked: false, number: "", picked: [] });
      const s0 = await now(); await pick(p, story, "Extra large"); const s1 = await now(); await type(p, story, PX); const s2 = await now(); note(`start ${s0}; Extra large ${s1}; ${PX} ${s2}`);
      if (new Set([s0, s1, s2]).size !== 3) red("two of the three steps look the same");
      const walk = async (what: "undo" | "redo", want: string, name: string) => { if (!await history(p, what)) return red(`${what} to ${name}: the button is off`); const s = await now(); if (s !== want) red(`${what} to ${name} shows ${s}, not ${want}`); };
      await walk("undo", s1, "Extra large"); await walk("undo", s0, "the start"); await walk("redo", s1, "Extra large"); await walk("redo", s2, String(PX));
      const did = await logo(p);
      expect(await reset(p, story), "row immediately after Reset").toEqual(theme);
      const end = await now();
      if (end !== s0) red(`Reset leaves ${end}, expected ${s0}`);
      await walk("undo", s2, String(PX));
      await walk("redo", s0, "inherited");
      expect(await read(p, story)).toEqual(theme);
      await saveSection(p, one); const c = await part(w, one), m = moved(before, c); note(`after ${did} and Reset stored ${stored(c)}; ${m.join(", ")}`);
      expect(sizeKeys(c, story)).toEqual([]);
      expect(c.props.text_size_drawn).toBeUndefined();
      expect(await read(p, story)).toEqual(theme);
      expect(await pages(w, one)).toEqual(visitor);
      expect(c.props.logo_photo_slides).toBe(did.slice("Logo ".length).toLowerCase());
      if (!m.some(x => x.includes(" props.logo_photo_slides="))) red(`Reset took ${did} away too`);
      const more = m.filter(x => !/^(gone|new) props\.logo_photo_slides=/.test(x)); if (more.length) red("Reset changed more: " + more.join(", "));
      const after = await now(); if (after !== end) red(`after Save and reload ${after}, before ${end}`);
    } finally { await p.context().close(); }
  }), T);

  it.concurrent("Story size row 4, an older Story with an undrawn 31, at 390 and 1280", () => here("Story size 4", async (red, note) => {
    const one = await mine(w, x => { x.look = { picture: { "text.size": PX } }; }), old = await part(w, one); note(`holds ${stored(old)}`);
    if (N(owners(old, story)) !== N(["look.picture.text.size=" + PX]) || "text_size_drawn" in old.props) throw Error("could not store an older Story: " + stored(old));
    const p = await open(w, one); try {
      const check = async (when: string) => {
        const c = await cv(p, one), v = await pages(w, one); note(`${when}: canvas ${sizes(c)}, visitor ${sizes(v.map(x => x[1]!))}`);
        c.forEach((s, i) => { const why = wrong(s, LARGE[i]!); if (why) red(`${when}, canvas ${WIDTHS[i]}: ${why}`); }); v.forEach((two, i) => two.forEach(s => { const why = wrong(s, LARGE[i]!); if (why) red(`${when}, visitor ${WIDTHS[i]}: ${why}`); }));
        let last = ""; const why = await sure(p, async () => { const r = await read(p, story); last = say(r); return r.place ? isName(r, "Large", PX) : "no box for a number seen"; }); note(`${when}: panel ${last}`);
        if (why) red(`${when}, panel: ${why}; stored ${stored(await part(w, one))}; drawn ${sizes(c)}`); };
      await check("opened"); if (picsDir()) await p.screenshot({ path: `${picsDir()}/story-older.png` });
      const did = await logo(p); await saveSection(p, one); note(`after ${did} stored ${stored(await part(w, one))}`); await check(`after ${did} saved`);
    } finally { await p.context().close(); }
  }), T);
});
