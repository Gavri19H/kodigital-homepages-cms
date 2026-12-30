// T320.1 After-3, Theme, Reset and Undo.
// Pieces for -t: "T320.1-After-3", "T320.1-4", "T320.1-11", "T320.1-undo", "readings".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { N, world, type Ed, type One, type World } from "./helpers/dyn-t308-page";
import { again, apart, begin, offers, selectRole, delta, drop, has, note, notPicked, byId, colourPlace, exactChoice, onCanvas, onPage, openEditor, pairs, part, places, press, read, resetChoice, row, saved, px, shots, step, turn, twoValues, type Drawn, type Seen, type Obj, type Pair } from "./helpers/dyn-t320-picks";

const OWN = "#C2185B", OTHER = "Error";
const medium = pairs("medium"), theme = pairs("theme");
/** Nothing stored for this setting, nor an exact number that would stand in for it. */
const bare = (c: Pair) => (x: Obj) => { drop(x, c.path); drop(x, c.path + "_px"); for (const k of ["title_appearance", "field_appearance", "input_look"]) if (c.path.includes(k)) drop(x, "props.dyn." + k); if (x.design_overrides) { delete x.design_overrides.border_color; if (/size|height/.test(c.path)) delete x.design_overrides.size; } delete x.look; };
/** What a part must hold before this one setting is seen at all: linked words, a tagged point, pills, a price crossed out. */
const SHOWN: Record<string, (x: Obj) => void> = {
  "part-tick-box/style/linked-words-colour": x => { x.props.yesLabel = "I agree to the Terms"; x.props.dyn.linked_words = { links: [{ words: "Terms", url: "https://one.test/terms" }] }; },
  "part-line-chart/style/point-tag-colour": x => { x.props.line.point_labels = "bubble"; },
  "part-cycle/style/pill-fill": x => { x.props.cycle.words_sit = "pills"; for (const n of x.props.cycle.nodes.slice(1)) n.lit = { never: true }; },
  "part-checkout/style/discount-and-save-colour": x => { x.props.show.summary = true; x.props.show_save_line = true; },
};
const ready = (c: Pair) => (x: Obj) => {
  bare(c)(x);
  if (c.id.endsWith("/icon-colour")) drop(x,"design_overrides.iconColor");
  if (c.path==="props.dyn.steps.colour") {
    for (const k of ["over_picture","scratch","limit","carousel","tabs"]) delete x.props.dyn[k];
    x.props.dyn.steps={};
  }
  if (c.entry==="part-bars-chart") x.props.dyn.chart.bar_colour="position";
  if (c.entry==="part-scratch") Object.assign(x.props.dyn.scratch, { cover: "accent", cover_pattern: "plain" });
  if (c.entry==="part-group") x.props.background="card";
  SHOWN[c.id]?.(x);
};
/** The sample offer has no price below its regular one, so nothing is saved: the plans cost less at first. */
async function lowerPrice(w: World, one: One) {
  const at = "/dyn/l8/offers/" + part(w, one).props.source.offer, got = await w.s.send("GET", at) as Obj, doc = got.offer ?? got;
  const plans = doc.products.filter((x: Obj) => !x.addon);
  const put = await w.s.send("PUT", at, { ...doc, price_lists: [{ key: "sale", name: "Sale", kind: "sale", items: plans.map((x: Obj) => ({ product: x.key, price_cents: 500, provider_ref: "coupon_sale" })) }] });
  note("ROWS.txt", `lowerPrice | regular ${N(plans.map((x: Obj) => x.regular_cents))} | the offer's answer ${N(put).slice(0, 700)}`);
}

/** Canvas and visitor's page side by side: what the start already had apart is told, what a press set apart is red. */
const beside = (at: string, c: Drawn, v: Drawn, start: string, red: Say, log: Say, only = /^(?!wide)/) => { const d = apart(c, v, only); if (d && d !== start) red(at, "canvas and visitor's page differ: " + d); else if (d) log(at, "canvas and visitor's page differ as at the start: " + d); };
type Say = (rule: string, what: string) => void;
/** What the row itself is for, in the unit a person sees: the width of upright bars, the size of a fold-out's title. */
const EXACT: Record<string, [kind: string, sizes: Record<string, string>]> = {
  "part-bars-chart/style/bar-thickness": ["bar", { Thin: "4px", Medium: "8px", Thick: "16px" }],
  "part-foldout/style/title-size": ["title", { Small: "14px", Medium: "16px", Large: "20px" }],
};
function inheritedTable(c: Pair, seen: Seen | null) {
  if (c.id === "part-table/style/text-size") expect(seen).toMatchObject({
    shown: "Medium", inherited: ["Medium"], active: [], picked: "", dot: false, reset: false,
  });
}
// Compare the entire visible row, including grey hints. Read it on the click,
// before any fold, role switch, canvas measurement or reload can repaint it.
async function resetToTheme(p: Ed, one: One, c: Pair, width: number, theme: Seen, drawing: Drawn) {
  expect(theme).toMatchObject({ dot: false, reset: false, hex: "" });
  expect(theme.numbers.filter(Boolean)).toEqual([]);
  const immediate = await resetChoice(p, c);
  inheritedTable(c, immediate);
  expect(immediate?.active, "Reset left an active choice").toEqual([]);
  expect(immediate?.inherited.filter(Boolean).length, "missing inherited indication").toBeGreaterThan(0);
  if (c.id === "part-card/style/border-edge") expect(immediate?.inherited).toContain("All");
  expect(immediate, "on Reset").toEqual(theme);
  expect(await read(p, c), "after Reset settles").toEqual(theme);
  expect(await onCanvas(p, one, width), "inherited canvas").toEqual(drawing);
}

// Keep the adjacent Reset → choice sequence intact. Reset that saved choice
// separately so a later pick cannot conceal a leftover in storage.
async function savedReset(w: World, p: Ed, one: One, c: Pair, width: number, theme: Seen, canvas: Drawn, visitor: Drawn, barePart: Obj) {
  const last = await row(p, one, c);
  await resetToTheme(p, one, c, width, theme, canvas);
  await step(p, "undo");
  expect(await row(p, one, c)).toEqual(last);
  await step(p, "redo");
  expect(await row(p, one, c)).toEqual(theme);
  await saved(p, one);
  await again(p);
  const stored = part(w, one);
  expect(places(stored, c)).toEqual([]);
  expect(delta(barePart, stored)).toEqual({ gone: [], come: [] });
  expect(await row(p, one, c)).toEqual(theme);
  expect(await onCanvas(p, one, width)).toEqual(canvas);
  expect(await onPage(w, one, width)).toEqual(visitor);
}
// Save the target alone first, then compare against it after the entire sequence.
function lastChoice(c: Pair, middle: string): Work {
  return async (w,one,width,p,red,log) => {
    const before=part(w,one), seen=await row(p,one,c), v0=await onPage(w,one,width), c0=await onCanvas(p,one,width);
    inheritedTable(c, seen);
    const other=Object.keys(c.options).filter(n=>n!==c.target && n!==middle).at(-1);
    if (other && !seen.names.includes(other)) throw Error("missing alternative " + other);
    await row(p,one,c);
    await press(p,c,c.target);
    expect((await read(p,c))?.picked).toBe(c.target);
    await saved(p); await again(p);
    const first = part(w, one);
    expect(exactChoice(first, c, c.target)).toBe("");
    expect((await row(p, one, c)).picked).toBe(c.target);
    const firstPage = await onPage(w, one, width), firstCanvas = await onCanvas(p, one, width);
    if (other) {
      await row(p, one, c);
      await press(p, c, middle);
      await press(p, c, other);
      expect((await read(p, c))?.picked).toBe(other);
      await saved(p); await again(p);
      const o=await row(p,one,c), v=await onPage(w,one,width), canvas=await onCanvas(p,one,width);
      expect(o.picked).toBe(other);
      expect(exactChoice(part(w,one),c,other)).toBe("");
      expect(twoValues(part(w,one), c)).toBe("");
      const only=c.entry==="part-foldout"?/^title$/:undefined;
      if (!apart(firstCanvas,canvas,only)||!apart(firstPage,v,only)) red("two choices","unchanged drawing");
      const exact=EXACT[c.id];
      if (exact) for (const d of [canvas,v]) expect(d[exact[0]]).toEqual([exact[1][other]]);
      beside("two choices",canvas,v,apart(firstCanvas,firstPage,only??/^(?!wide)/),red,log,only);
    }
    expect(places(before, c)).toEqual([]);
    await row(p, one, c);
    await resetToTheme(p, one, c, width, seen, c0);
    // The two-option rows have only one storable alternative. Start the
    // two presses from a saved Reset so ignoring the last press is visible.
    if (!other) {
      await saved(p); await again(p);
      expect(places(part(w, one), c)).toEqual([]);
      await row(p, one, c);
      await press(p, c, middle);
    }
    await press(p,c,c.target); await saved(p); await again(p);
    expect((await row(p,one,c)).picked).toBe(c.target);
    const last=part(w,one);
    expect(exactChoice(last,c,c.target)).toBe("");
    expect(delta(first, last), "same stored leaves as the first press").toEqual({ gone: [], come: [] });
    expect(await onCanvas(p, one, width)).toEqual(firstCanvas);
    expect(await onPage(w, one, width)).toEqual(firstPage);
    const diff=delta(before,last);
    expect(diff.gone).toEqual([]);
    expect(diff.come.sort()).toEqual(places(last,c).sort());
    await savedReset(w, p, one, c, width, seen, c0, v0, before);
  };
}
/** The canvas's order summary is a sketch without a saving line, so an own colour is not seen on it: decided, and kept apart in the open row at the end of this file. */
const SKETCH = "part-checkout/style/discount-and-save-colour";
async function pickedTheme(w: World, one: One, c: Pair, width: number, p: Ed, red: Say, log: Say) {
  const s0 = part(w, one), [v0, seen] = await Promise.all([onPage(w, one, width), row(p, one, c)]), c0 = await onCanvas(p, one, width);
  const scratch = c.id === "part-scratch/style/cover-colour";
  expect(notPicked(seen, scratch ? "Accent" : "Theme")).toBe("");
  log("start", `panel ‘${seen.picked}’ ${seen.hex} of ${N(seen.names.slice(0, 3))} | stored ${N(places(s0, c))}`);
  // A pop-up on the page has its close button, which the canvas leaves out: only its colours and words are laid side by side.
  const only = c.entry === "part-exit-offer" ? /^(ink|ground|font)$/ : undefined, other = seen.names.includes(OTHER) ? OTHER : seen.names.find(n => !/^(Theme|#)/.test(n))!;
  await row(p, one, c); await press(p, c, OWN); const c1 = await onCanvas(p, one, width);
  if (has(v0, OWN)) red("start", `the visitor's page draws ${OWN} before it was chosen`);
  if (c.id === SKETCH) log("own colour before Save", `the canvas ${has(c1, OWN) ? "draws" : "does not draw"} ${OWN}: see OPEN-ROW CHECKOUT-SAVE-LINE`); else if (!has(c1, OWN)) red("own colour before Save", `the canvas does not draw ${OWN}: ` + apart(c0, c1));
  await saved(p, one); const [v1] = await Promise.all([onPage(w, one, width), again(p)]), mine = await row(p, one, c), s1 = part(w, one);
  log("own colour", `panel ‘${mine.picked}’ ${mine.hex} | stored ${N(delta(s0, s1).come)}`);
  if (notPicked(mine, OWN)) red("own colour after a reload", notPicked(mine, OWN)); if (!has(v1, OWN)) await shots(w, p, one, width, `${c.entry}-own-${width}`); if (!has(v1, OWN)) red("own colour after a reload", `the visitor's page does not draw ${OWN}`);
  expect(places(s1,c).filter(x=>x.toUpperCase().includes("C2185B"))).toEqual([colourPlace(c, OWN)]);
  if (scratch) {
    await press(p, c, "Accent");
    expect((await read(p, c))?.picked).toBe("Accent");
    await saved(p, one); await again(p);
    expect((await row(p, one, c)).picked).toBe("Accent");
    expect(places(part(w, one), c)).toEqual([c.path + '="accent"']);
    expect(delta(s0, part(w, one))).toEqual({ gone: [], come: [] });
    for (const d of [await onCanvas(p, one, width), await onPage(w, one, width)]) {
      expect(d.accent).toHaveLength(1);
      expect(d.cover).toEqual(d.accent);
    }
    return;
  }
  await press(p, c, "Theme"); const now = (await read(p, c))!, c2 = await onCanvas(p, one, width);
  if (notPicked(now, "Theme")) red("Theme before Save", notPicked(now, "Theme")); if (has(c2, OWN)) red("Theme before Save", `the canvas still draws ${OWN}`);
  await saved(p, one); const after = await row(p, one, c); if (notPicked(after, "Theme")) red("Theme after Save", notPicked(after, "Theme"));
  const [v2] = await Promise.all([onPage(w, one, width), again(p)]), re = await row(p, one, c), s2 = part(w, one), c3 = await onCanvas(p, one, width);
  log("Theme", `panel ‘${re.picked}’ ${re.hex} | stored beyond the start ${N(delta(s0, s2))}`);
  if (notPicked(re, "Theme")) red("Theme after a reload", notPicked(re, "Theme")); if (twoValues(s2, c, [OWN])) red("Theme after a reload", twoValues(s2, c, [OWN]));
  beside("Theme after a reload", c3, v2, apart(c0, v0, only ?? /^(?!wide)/), red, log, only);
  expect(places(s2,c)).toEqual([]);
  for (const [where, d, from, own] of [["canvas", c3, c0, c1], ["visitor's page", v2, v0, v1]] as const) {
    // A set of colours cannot catch two elements swapping ink. Compare each
    // affected property with its own pre-edit value on this same surface.
    own.colours.forEach((v,i)=>{
      if(v.includes("194, 24, 91")) {
        expect(from.colours[i],where).toBeDefined();
        expect(d.colours[i],where+" colour "+i).toBe(from.colours[i]);
      }
    });
    if (has(d,OWN)) red(where,"own colour survived");
    const difference=apart(from,d,/^(ink|ground|edge|count)$/);
    if (difference) red(where,"theme not restored: "+difference);
    if (c.id === "part-ring-loader/style/number-colour") {
      expect(d.labels,where).toHaveLength(1);
      expect(d.count,where).toEqual(d.labels);
    }
  }
  await row(p,one,c); await press(p,c,OWN);
  await resetToTheme(p, one, c, width, seen, c0);
  if (!other) throw Error("missing colour choice"); await press(p, c, other); await saved(p, one); await again(p); const o = await row(p, one, c), s3 = part(w, one);
  const destination = colourPlace(c, OWN).split("=")[0];
  expect(places(s3,c).map(x=>x.split("=")[0])).toEqual([destination]);
  log("Reset, then a choice", `panel ‘${o.picked}’ | stored ${N(delta(s0, s3).come)}`);
  if (notPicked(o, other)) red("Reset, then a choice", notPicked(o, other)); if (twoValues(s3, c, [OWN])) red("Reset, then a choice", twoValues(s3, c, [OWN]));
  await savedReset(w, p, one, c, width, seen, c0, v0, s0);
}

type Work = (w: World, one: One, width: number, p: Ed, red: Say, log: Say) => Promise<void>;
/** "start" changes what is stored before the editor opens. */
type Item = { title: string; entry: string; work: Work; start?: (x: Obj) => void; first?: (w: World, one: One) => Promise<void> };
function table(name: string, width: number, items: Item[]) {
  describe(`${name} ${width}`, () => {
    let w: World;
    const initial = new Map<string,Obj>();
    beforeAll(async () => {
      w=await world([...new Set(items.map(x=>x.entry))]);
      for (const [entry,one] of w.parts) initial.set(entry,part(w,one));
    },90_000);
    afterAll(async () => { await w?.close(); },15_000);
    for (const x of items) it.concurrent(`${x.title} ${width}`, () => turn(`${name} ${width} ${x.entry}`, async () => {
      const t0 = Date.now(), shots: Promise<unknown>[] = []; let p: Ed | undefined;
      const reds: string[] = [], log: Say = (at, what) => note("ROWS.txt", `${x.title} | ${width} | ${Math.round((Date.now() - t0) / 1000)}s | ${at} | ${what}`);
      const red: Say = (at, what) => { reds.push(`${at}: ${what}`); log("RED " + at, what); if (p && process.env.DESIGN_PICS) shots.push(p.screenshot({ path: `${process.env.DESIGN_PICS}/${x.title.replace(/[^\w.-]+/g, "_")}-${width}-red${reds.length}.png` }).catch(() => {})); };
      try { const one = w.parts.get(x.entry); if (!one) throw new Error(w.failed.get(x.entry) ?? "no part"); await begin(w,one,node=>{
          for(const k of Object.keys(node)) delete node[k];
          Object.assign(node,structuredClone(initial.get(x.entry)!));
          delete node.rules;
          x.start?.(node);
        });
        if (/^part-(popup|exit-offer)$/.test(one.entry) && name==="T320.1-4") {
          const quote=new URL(one.edit).searchParams.get("quote_id");
          const url="/dyn/l7/settings?quote="+quote;
          const settings=await w.s.send("GET",url);
          const rules=(settings.rules??settings.settings.rules).map((rule:Obj)=>{if(rule.popup===one.id)delete rule.panel;return rule;});
          await w.s.send("PUT",url,{rules});
        }
        if (x.first) await x.first(w,one);
        p = await openEditor(w.s, one, width); await x.work(w, one, width, p, red, log); }
      catch (e) { red("the test stopped", `${String(e).split("\n")[0]!.slice(0, 200)} ${/picks\.(test\.)?ts:\d+/.exec(String((e as Error).stack))?.[0] ?? ""}`); }
      finally {
        await Promise.all(shots);
        await p?.context().close();
      }
      expect(reds).toEqual([]);
    }), 240_000);
  });
}
// 1-storage already checks both two choices and Reset then choice for these two.
const after = medium.filter(c => c.id !== "part-columns/style/space-between-parts" && c.id !== "part-email/style/box-height");
for (const width of [390, 1280]) {
  table("T320.1-After-3", width, after.map(c => {
    const target = c.target === "Centre" ? "Left" : c.options.Thin ? "Thin" : c.options.Short ? "Short" : "Small";
    return { title: "T320.1-After-3 "+c.id+" CHANGED "+target, entry: c.entry, start: bare(c),
      work: lastChoice({ ...c, target }, c.target) };
  }));
  table("T320.1-4", width, theme.map(c => ({ title: `T320.1-4 ${c.id} ${c.side??""} ${c.kind}`, entry: c.entry, start: ready(c), first: c.entry === "part-checkout" ? lowerPrice : undefined, work: (w, one, at, p, red, log) => pickedTheme(w, one, c, at, p, red, log) })));
}

/* ---------- T320.1-11: the eight findings of review 22 ---------- */
/** One choice pressed, saved and read again; "seen" names what must then be drawn otherwise. */
const oneChoice = (c: Pair, want: string, seen?: RegExp): Work => async (w, one, width, p, red, log) => {
  const was = await row(p, one, c), s0 = part(w, one), v0 = await onPage(w, one, width); await press(p, c, want); await saved(p); const [v1] = await Promise.all([onPage(w, one, width), again(p)]), re = await row(p, one, c), s1 = part(w, one);
  log("after a reload", `from ‘${was.picked}’ to ‘${want}’: panel ‘${re.picked}’ | ${N(delta(s0, s1))} | visitor ${apart(v0, v1)}`);
  if (notPicked(re, want)) red("after a reload", notPicked(re, want)); if (twoValues(s1, c)) red("stored", twoValues(s1, c)); if (seen && was.picked !== want && !apart(v0, v1, seen)) red("drawn", `the visitor's page draws ‘${want}’ like ‘${was.picked}’`); };
const eight: Item[] = [
  { title: "T320.1-11a Card border colour with opacity", entry: "part-card", work: async (w, one, width, p, red, log) => {
    const c = byId("part-card/style/border-colour"), ink = "#1B3A5C80"; await row(p, one, c); await press(p, c, ink);
    const now = (await read(p, c))!, said = await p.locator("[role=alert],.form-error,[data-insp-error]").filter({ visible: true }).allInnerTexts(); log("typed", `${now.picked} ${now.hex} | said ${N(said)}`);
    await saved(p); await again(p); const re = await row(p, one, c), at = places(part(w, one), c), v = await onPage(w, one, width);
    log("after a reload", `panel ‘${re.picked}’ ${re.hex} | stored ${N(at)} | visitor edge ${N(v.edge)}`);
    expect(said.filter(Boolean)).toEqual([]); expect(now.hex.toUpperCase()).toBe(ink);
    if (re.hex.toUpperCase() !== ink) red("after a reload", `the panel shows ‘${re.picked}’ ${re.hex}, typed was ${ink}, and nothing said why; stored ${N(at)}`);
    expect(at).toEqual(['look.info_card.box.border.colour=' + N(ink)]);
    const want="rgba(27, 58, 92, 0.502)";
    for (const d of [v,await onCanvas(p,one,width)]) expect(d.edge).toContain(want); } },
  { title: "T320.1-11b Reset, then an edge", entry: "part-card", start: x => drop(x, "props.dyn.card_detail.edge"), work: async (w, one, width, p, red, log) => {
    const c = byId("part-card/style/border-edge"), before = part(w, one), theme = await row(p, one, c);
    expect(places(before, c)).toEqual([]);
    const canvas = await onCanvas(p, one, width), visitor = await onPage(w, one, width);
    await press(p, c, "Top"); expect((await read(p,c))?.picked).toBe("Top");
    await resetToTheme(p, one, c, width, theme, canvas);
    await press(p, c, "Left"); await saved(p); await again(p); const re = await row(p, one, c), at = places(part(w, one), c); log("after a reload", `panel ‘${re.picked}’ | stored ${N(at)}`);
    if (notPicked(re, "Left")) red("after a reload", notPicked(re, "Left")); if (N(at) !== N([c.path + '="left"'])) red("stored", N(at));
    await savedReset(w, p, one, c, width, theme, canvas, visitor, before); } },
  ...([["T320.1-11c Picture fit", "part-picture", "part-picture/style/fit", "Style", "Fill the box"], ["T320.1-11c Loading steps timeline", "part-loading-steps", "part-loading-steps/animation/speed", "Animation", "Stops and starts like real loading"]] as const).map(([title, entry, id, tab, want]) => ({ title, entry, work: (async (w, one, _width, p, red, log) => {
    const c = byId(id), was = await row(p, one, c, tab), to = was.picked === want ? was.names.find(n => n !== want)! : want, s0 = part(w, one); await press(p, c, to); await saved(p); await again(p);
    const re = await row(p, one, c, tab), d = delta(s0, part(w, one)); log("after a reload", `from ‘${was.picked}’ to ‘${to}’: panel ‘${re.picked}’ | ${N(d)}`);
    if (notPicked(re, to)) red("after a reload", notPicked(re, to)); const more = [...d.gone, ...d.come].filter(l => !l.startsWith(c.path)); if (more.length) red("stored", "another value changed too: " + N(more)); }) as Work })),
  { title: "T320.1-11f Picture Full, then Edge to edge", entry: "part-picture", work: async (w, one, width, p, red, log) => {
    const c = byId("part-picture/style/column-width"), was = await row(p, one, c), s0 = part(w, one); if (!was.names.includes("Edge to edge")) throw new Error("no ‘Edge to edge’ in " + N(was.names));
    await press(p, c, "Inside padding"); await press(p, c, "Edge to edge"); await saved(p); await again(p); const re = await row(p, one, c), d = delta(s0, part(w, one));
    const v = await (w.s as any).open(width, 844); await v.goto(`https://one.test/lg/${one.slug}`); await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await v.waitForTimeout(500);
    const img = v.locator(`[data-question-id="${one.q}"] img,[data-lg-dyn-id="${one.q}"] img`).first(), box = await img.boundingBox();
    // ‘Edge to edge’ is said of the column: the box whose padding the picture cancels, on a desktop not the window.
    // The picture's own box fills the column and has a border of its own (1 px): the picture fills the inside of that box.
    const column = await img.evaluate((e: any) => { const between: string[] = []; let bl = 0, br = 0; for (let a = e.parentElement; a; a = a.parentElement) { const s = (globalThis as any).getComputedStyle(a), r = a.getBoundingClientRect(), L = parseFloat(s.borderLeftWidth), R = parseFloat(s.borderRightWidth); if (s.containerType === "normal" || !s.containerType) { if (a.matches("[data-lg-picture-column]")) { bl += L; br += R; } between.push(`${a.tagName}.${String(a.className).slice(0, 40)}[${[...a.attributes].map((t: any) => t.name).filter((t: string) => /^data-/.test(t)).slice(0, 4)}] x ${r.x} width ${r.width} border ${L}/${R} padding ${s.paddingLeft} margin ${s.marginLeft}`); continue; } const l = parseFloat(s.paddingLeft) + L; return { x: r.x + l + bl, width: r.width - l - parseFloat(s.paddingRight) - R - bl - br, borders: [bl, br], between }; } return null; }) as { x: number; width: number; borders: number[]; between: string[] } | null; await v.context().close(); log("after a reload", `panel ‘${re.picked}’ | ${N(d)} | visitor's picture ${N(box)} in the column ${N(column)}`);
    if (notPicked(re, "Edge to edge")) red("after a reload", notPicked(re, "Edge to edge")); if (!box || (width === 390 ? box.x > 1 || box.width < 388 : !column || Math.abs(box.x - column.x) > 1 || Math.abs(box.width - column.width) > 1)) red("drawn", `the visitor's picture keeps an inset: ${N(box)} in the column ${N(column)}`); if (d.come.length > 1) red("stored", N(d)); } },
  { title: "T320.1-11h Reset follows the field last used", entry: "part-email", start: x => {
    bare(byId("part-email/style/border-colour"))(x);
    bare(byId("part-email/style/label-colour"))(x);
  }, work: async (w, one, width, p, red, log) => {
    const a = byId("part-email/style/border-colour"), b = byId("part-email/style/label-colour");
    const before = part(w, one), visitor = await onPage(w, one, width);
    expect(places(before, b)).toEqual([]);
    await row(p, one, a); await press(p, a, OWN);
    const theme = await row(p, one, b), canvas = await onCanvas(p, one, width);
    expect(notPicked(theme, "Theme")).toBe("");
    await press(p, b, "#0B6E4F");
    const seen = (await read(p, b))!;
    if (!seen.reset) return red("Reset", "no Reset at the row used last");
    await resetToTheme(p, one, b, width, theme, canvas);
    await step(p, "undo");
    expect(await row(p, one, b)).toEqual(seen);
    await step(p, "redo");
    expect(await row(p, one, b)).toEqual(theme);
    await saved(p); await again(p);
    const x = part(w, one), ra = await row(p, one, a), rb = await row(p, one, b);
    log("after a reload", `first ‘${ra.picked}’ ${ra.hex}, last ‘${rb.picked}’ ${rb.hex} | stored ${N(places(x, a))} ${N(places(x, b))}`);
    expect(notPicked(ra, OWN)).toBe("");
    expect(rb).toEqual(theme);
    expect(N(x).toUpperCase()).not.toContain("#0B6E4F");
    expect(places(x, b)).toEqual([]);
    expect(places(x, a)).toEqual([colourPlace(a, OWN)]);
    expect(delta(before, x)).toEqual({ gone: [], come: places(x, a) });
    expect(await onCanvas(p, one, width)).toEqual(canvas);
    const page = await onPage(w, one, width);
    expect(page.ink).toEqual(visitor.ink);
    expect(has(page, "#0B6E4F")).toBe(false);
  } },
  { title: "T320.1-11d Story text size, an own number", entry: "part-story", work: async (w, one, width, p, red, log) => {
    const s0 = part(w, one); await px(p, one, "Text size", "31"); const before = await onCanvas(p, one, width); await saved(p); await again(p); const now = await px(p, one, "Text size"), d = delta(s0, part(w, one)), v = await onPage(w, one, width);
    log("after a reload", `the box shows ‘${now}’ | ${N(d)} | visitor ${N(v.font)}`); if (now !== "31") red("after a reload", `the box shows ‘${now}’, typed was 31`); if (!v.font?.includes("31px")) red("after a reload", "the visitor's page does not draw 31px: " + N(v.font));
    const after = await onCanvas(p, one, width); log("canvas", `before Save ${N(before.font)} | after a reload ${N(after.font)}`);
    if (!before.font?.includes("31px")) red("before Save", "the canvas does not draw 31px: " + N(before.font)); if (!after.font?.includes("31px")) red("after a reload", "the canvas does not draw 31px: " + N(after.font));
    // A Story saved before the number was drawn holds it without the mark: it keeps its drawing.
    await begin(w, one, x => { delete x.props.text_size_drawn; }); const old = part(w, one); await again(p); const oc = await onCanvas(p, one, width), ov = await onPage(w, one, width), want = width === 390 ? "28px" : "48px";
    log("an older Story", `stored ${N(delta(s0, old).come)} | canvas ${N(oc.font)} | visitor ${N(ov.font)}`);
    if (!delta(s0, old).come.some(l => l.endsWith("=31")) || "text_size_drawn" in old.props) red("an older Story", "not stored as an older one: " + N(delta(s0, old).come));
    for (const [where, d] of [["canvas", oc], ["visitor's page", ov]] as const) if (!d.font?.includes(want) || d.font.includes("31px")) red("an older Story", `the ${where} draws ${N(d.font)}, before ${want}`); } },
  ...["part-email", "part-choice"].map((entry): Item => ({
    title: "T320.1-11e None at corners or box colour " + entry, entry,
    work: async (w, one, width, p, red, log) => {
      const all = await offers(p, one);
      log("offers", N(all));
      expect(all.some(x => /corners/i.test(x.label)), "missing corners").toBe(true);
      expect(all.some(x => /background|fill|box colou?r/i.test(x.label)), "missing box colour").toBe(true);
      for (const c of all.filter(x => x.names.includes("None"))) {
        await selectRole(p, one, c.role);
        const start = await row(p, one, c);
        if (start.picked === "None") {
          const other = c.names.find(n => !/^(None|Theme|Not set|Custom|px)/.test(n));
          if (!other) throw Error("no alternative for " + c.label);
          await press(p, c, other);
          await saved(p); await again(p); await selectRole(p, one, c.role);
        }
        const before = await onPage(w, one, width);
        await press(p, c, "None"); await saved(p); await again(p);
        await selectRole(p, one, c.role);
        expect((await row(p, one, c)).picked, c.role + " " + c.label).toBe("None");
        const after = await onPage(w, one, width);
        if (!apart(before, after, /^(corners|ground|edge)$/)) red(c.label, "None left the drawing unchanged");
      }
    }
  })),
  ...["part-card","part-group","part-trust"].map((entry): Item => {
    const c=byId(entry+"/style/background");
    return {title:"T320.1-11e None "+entry,entry,start:x=>{
      bare(c)(x);
      if(entry==="part-trust") { x.type="TextBlock"; x.props={role:"secure_badge",text:"Secure",dyn:{text_look:{background:"soft_box_theme_colour"}}}; }
      else x.props.background="wash";
    },work:async(w,one,width,p,red,log)=>{
      await oneChoice(c,"None",/^(ground|edge)$/)(w,one,width,p,red,log);
      const stored=part(w,one);
      if(entry==="part-group") expect(places(stored,c)).toEqual([]);
      else expect(exactChoice(stored,c,"None")).toBe("");
    }};
  }),
  { title: "T320.1-11g Pop-up width", entry: "part-popup", work: (w, one, width, p, red, log) => oneChoice(byId("part-popup/style/more-placement/width-in-its-row"), "Small", width === 390 ? undefined : /^wide$/)(w, one, width, p, red, log) },
];
/* ---------- Undo, then Redo of a picked choice ---------- */
const undoRedo: Work = async (w, one, width, p, red, log) => {
  const c = medium.find(x => x.entry === one.entry)!; 
  const was = await row(p, one, c), s0 = part(w, one), c0 = await onCanvas(p, one, width), to = was.names.filter(n => n !== was.picked && !/^(px|Custom|Not set|Auto|Theme|Funnel default)/.test(n)).pop()!;
  await row(p, one, c); await press(p, c, to); const c1 = await onCanvas(p, one, width); if (!apart(c0, c1)) red("the press", `the canvas draws ‘${to}’ like ‘${was.picked}’`);
  await step(p, "undo"); const u = await row(p, one, c), cu = await onCanvas(p, one, width); log("Undo", `from ‘${was.picked}’ to ‘${to}’: panel ‘${u.picked}’ | canvas against the start ${apart(c0, cu)}`);
  if (notPicked(u, was.picked)) red("Undo", notPicked(u, was.picked)); if (apart(c0, cu)) red("Undo", "the canvas is not as before: " + apart(c0, cu));
  await step(p, "redo"); const r = await row(p, one, c), cr = await onCanvas(p, one, width); log("Redo", `panel ‘${r.picked}’ | canvas against the press ${apart(c1, cr)}`);
  if (notPicked(r, to)) red("Redo", notPicked(r, to)); if (apart(c1, cr)) red("Redo", "the canvas is not as after the press: " + apart(c1, cr));
  await saved(p); await again(p); const re = await row(p, one, c), d = delta(s0, part(w, one)); log("after a reload", `panel ‘${re.picked}’ | ${N(d)}`);
  if (notPicked(re, to)) red("after a reload", notPicked(re, to)); if (!d.come.length) red("after a reload", "nothing is stored"); if (twoValues(part(w, one), c)) red("after a reload", twoValues(part(w, one), c));
  beside("after a reload", await onCanvas(p, one, width), await onPage(w, one, width), "", red, log);
};
const UNDO = medium.some(x => x.entry === "part-headline") ? "part-headline" : medium[0]!.entry;
for (const width of [390, 1280]) table("T320.1-undo", width, [{ title: `T320.1-undo Undo, then Redo ${UNDO}`, entry: UNDO, start: bare(medium.find(x => x.entry === UNDO)!), work: undoRedo }]);
for (const width of [390, 1280]) table("T320.1-11", width, eight);

/* ---------- the test's own readings, each shown a planted fault ---------- */
describe("readings", () => it("T320.1 readings notice a planted fault, and the script finds every kind", () => {
  expect(medium.length).toBeGreaterThanOrEqual(8); expect(new Set(theme.map(c=>c.id)).size).toBe(96); expect(new Set([...medium, ...theme].map(c => c.entry)).size).toBeGreaterThanOrEqual(8); expect(medium.some(c=>c.entry==="part-table")).toBe(true);
  note("ROWS.txt", "PAIRS " + N([...medium, ...theme].map(c => `${c.id} ${c.target}`)));
  const seen = { active: ["Large"], inherited: [], picked: "Large", names: ["Small", "Medium", "Large"], hex: "", reset: false, label: "", dot: false, numbers: [], hints: [] }, c = { ...medium[0]!, id:"example", path: "props.size", look: ["text.size"] };
  const faults: [string, string, string][] = [
    ["T320.1 line 2", "a choice not picked after the reload", notPicked(seen, "Medium")],
    ["T320.1 line 2", "‘Theme’ named beside an own colour", notPicked({ ...seen, picked: "Theme", hex: OWN }, OWN)],
    ["T320.1 line 2", "an own colour still there after Theme", notPicked({ ...seen, picked: "Theme", hex: OWN }, "Theme")],
    ["T320.1 line 3", "one setting stored in two places", twoValues({ props: { size: "medium" }, look: { base: { "text.size": 24 } } }, c)],
    ["T320.1 line 3", "the earlier colour left in the store", twoValues({ props: { ink: OWN } }, c, [OWN])],
    ["T320.1 line 2", "the visitor's page draws another size", apart({ font: ["24px"] }, { font: ["32px"] })] ];
  for (const [rule, what, says] of faults) { expect(says, "missed: " + what).not.toBe(""); noteBreak(rule, what, says); }
  expect(notPicked({ ...seen, picked: "Medium" }, "Medium")).toBe(""); expect(twoValues({ props: { size: "medium" } }, c)).toBe("");
}));

/* ---------- open: the canvas's order summary has no saving line (with S0) ---------- */
for (const width of [390, 1280]) table("OPEN-ROW", width, theme.filter(c => c.id === SKETCH).map(c => ({ title: "OPEN-ROW CHECKOUT-SAVE-LINE at", entry: c.entry, start: ready(c), first: lowerPrice, work: async (w, one, at, p, red) => {
  await row(p, one, c); await press(p, c, OWN); const before = await onCanvas(p, one, at); if (!has(before, OWN)) red("before Save", `the canvas does not draw ${OWN}`);
  await saved(p, one); await again(p); const after = await onCanvas(p, one, at); if (!has(after, OWN)) red("after a reload", `the canvas does not draw ${OWN}`);
} })));
