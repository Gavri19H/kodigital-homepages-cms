// T320.1 lines 2 and 3: a picked Medium, Centre or Theme is stored, picked and drawn; after Reset or two choices in turn only the last is stored.
// Pieces for -t: "T320.1-3a 390", "T320.1-3b 390", "T320.1-4", "T320.1-11", "T320.1-undo", "readings".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { N, world, type Ed, type One, type World } from "./helpers/dyn-t308-page";
import { again, apart, begin, delta, drop, has, note, notPicked, offers, onCanvas, onPage, openEditor, pairs, part, places, press, read, row, rows, saved, px, shots, step, turn, twoValues, type Drawn, type Obj, type Pair } from "./helpers/dyn-t320-picks";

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
const ready = (c: Pair) => (x: Obj) => { bare(c)(x); SHOWN[c.id]?.(x); };
/** The sample offer has no price below its regular one, so nothing is saved: the plans cost less at first. */
async function lowerPrice(w: World, one: One) {
  const at = "/dyn/l8/offers/" + part(w, one).props.source.offer, got = await w.s.send("GET", at) as Obj, doc = got.offer ?? got;
  const plans = doc.products.filter((x: Obj) => !x.addon);
  const put = await w.s.send("PUT", at, { ...doc, price_lists: [{ key: "sale", name: "Sale", kind: "sale", items: plans.map((x: Obj) => ({ product: x.key, price_cents: 500, provider_ref: "coupon_sale" })) }] }).catch((e: unknown) => ({ refused: String(e) }));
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
async function pickedMedium(w: World, one: One, c: Pair, width: number, p: Ed, red: Say, log: Say) {
  const exact = EXACT[c.id], only = c.entry === "part-foldout" ? /^title$/ : undefined, differ = (a: Drawn, b: Drawn, k?: RegExp) => apart(a, b, only ?? k);
  const measured = (at: string, name: string, canvas: Drawn, page: Drawn) => { if (!exact) return; const [k, sizes] = exact, want = sizes[name]; log(at, `${name}: ${k} canvas ${N(canvas[k])} visitor ${N(page[k])}`); for (const [where, d] of [["canvas", canvas], ["visitor's page", page]] as const) if (want && N(d[k]) !== N([want])) red(at, `‘${name}’: the ${where} draws ${k} ${N(d[k])}, not ${want}`); };
  const s0 = part(w, one), [v0, seen] = await Promise.all([onPage(w, one, width), row(p, one, c)]), c0 = await onCanvas(p, one, width);
  log("start", `panel ‘${seen.picked}’ of ${N(seen.names)} | stored ${N(places(s0, c))}`);
  const d0 = differ(c0, v0, /^(?!wide)/); if (d0) log("start", "canvas and visitor's page differ: " + d0);
  if (seen.picked !== c.target) log("start", `NOT DRAWN ALREADY: the row names ‘${seen.picked}’`);
  await row(p, one, c); await press(p, c, c.target);
  const now = (await read(p, c))!, c1 = await onCanvas(p, one, width);
  if (notPicked(now, c.target)) red("before Save", notPicked(now, c.target));
  if (seen.picked === c.target && differ(c0, c1)) red("before Save", "the canvas changed though it was drawn already: " + differ(c0, c1));
  const kept = await saved(p), s1 = part(w, one); log("saved", kept ? `stored ${N(delta(s0, s1).come)}` : "Save stays off: a press on what is picked already is no change, nothing is stored");
  if (!kept && seen.picked !== c.target) red("Save", `Save stays off after ‘${seen.picked}’ → ‘${c.target}’`);
  if (kept && !places(s1, c).length) red("after Save", `‘${c.target}’ is not stored; stored now ${N(delta(s0, s1))}`);
  if (twoValues(s1, c)) red("after Save", twoValues(s1, c));
  const after = await row(p, one, c); if (notPicked(after, c.target)) red("after Save", notPicked(after, c.target));
  const [v1] = await Promise.all([kept ? onPage(w, one, width) : v0, again(p)]), re = await row(p, one, c), c2 = await onCanvas(p, one, width);
  if (seen.picked !== c.target) log("after a reload", `‘${c.target}’ against the start: canvas ${differ(c0, c2) || "the same"} | visitor ${differ(v0, v1) || "the same"}`);
  if (notPicked(re, c.target)) red("after a reload", notPicked(re, c.target));
  if (differ(c1, c2)) red("after a reload", "canvas " + differ(c1, c2));
  if (seen.picked === c.target && differ(v0, v1)) red("after a reload", "the visitor's page changed: " + differ(v0, v1));
  measured("after a reload", c.target, c2, v1);
  beside("after a reload", c2, v1, d0, red, log, only);
  // Two in turn, then Reset and another: only the last is stored.
  const other = re.names.filter(n => n !== c.target && !/^(px|Custom|Not set|Auto|Theme|Funnel default)/.test(n)).pop(); if (!other) return red("two in turn", "no second choice in " + N(re.names));
  await row(p, one, c); await press(p, c, other); await press(p, c, c.target); await press(p, c, other); await saved(p);
  const [v2] = await Promise.all([onPage(w, one, width), again(p)]), o = await row(p, one, c), s2 = part(w, one), c3 = await onCanvas(p, one, width);
  if (differ(c3, v2)) await shots(w, p, one, width, `${c.entry}-${c.kind}-${width}-${other}`.replace(/ /g, "_")); await row(p, one, c);
  log("two in turn", `${other}: panel ‘${o.picked}’ | stored ${N(places(s2, c))} | canvas ${differ(c2, c3)} | visitor ${differ(v1, v2)}`);
  if (notPicked(o, other)) red("two in turn", notPicked(o, other)); if (twoValues(s2, c)) red("two in turn", twoValues(s2, c));
  if (!differ(c2, c3)) red("two in turn", `the canvas draws ‘${other}’ like ‘${c.target}’`); if (!differ(v1, v2)) red("two in turn", `the visitor's page draws ‘${other}’ like ‘${c.target}’`);
  measured("two in turn", other, c3, v2);
  beside("two in turn", c3, v2, d0, red, log, only);
  if (o.reset) { await press(p, c, "Reset"); const none = (await read(p, c))!; log("Reset", `the row then names ‘${none.picked}’`); } else log("Reset", "no Reset at this row");
  await press(p, c, c.target); await saved(p); await again(p);
  const last = await row(p, one, c), s3 = part(w, one);
  if (notPicked(last, c.target)) red("Reset, then a choice", notPicked(last, c.target));
  const diff = kept ? delta(s1, s3) : { gone: delta(s0, s3).gone, come: delta(s0, s3).come.filter(l => !places(s3, c).includes(l)) }; if (diff.gone.length || diff.come.length) red("Reset, then a choice", `stored otherwise than after the first press: ${N(diff)}`);
}
/** The canvas's order summary is a sketch without a saving line, so an own colour is not seen on it: decided, and kept apart in the open row at the end of this file. */
const SKETCH = "part-checkout/style/discount-and-save-colour";
async function pickedTheme(w: World, one: One, c: Pair, width: number, p: Ed, red: Say, log: Say) {
  const s0 = part(w, one), [v0, seen] = await Promise.all([onPage(w, one, width), row(p, one, c)]), c0 = await onCanvas(p, one, width);
  log("start", `panel ‘${seen.picked}’ ${seen.hex} of ${N(seen.names.slice(0, 3))} | stored ${N(places(s0, c))}`);
  // A pop-up on the page has its close button, which the canvas leaves out: only its colours and words are laid side by side.
  const only = c.entry === "part-exit-offer" ? /^(ink|ground|font)$/ : undefined, other = seen.names.includes(OTHER) ? OTHER : seen.names.find(n => !/^(Theme|#)/.test(n))!;
  await row(p, one, c); await press(p, c, OWN); const c1 = await onCanvas(p, one, width);
  if (has(v0, OWN)) red("start", `the visitor's page draws ${OWN} before it was chosen`);
  if (c.id === SKETCH) log("own colour before Save", `the canvas ${has(c1, OWN) ? "draws" : "does not draw"} ${OWN}: see OPEN-ROW CHECKOUT-SAVE-LINE`); else if (!has(c1, OWN)) red("own colour before Save", `the canvas does not draw ${OWN}: ` + apart(c0, c1));
  await saved(p, one); const [v1] = await Promise.all([onPage(w, one, width), again(p)]), mine = await row(p, one, c), s1 = part(w, one);
  log("own colour", `panel ‘${mine.picked}’ ${mine.hex} | stored ${N(delta(s0, s1).come)}`);
  if (notPicked(mine, OWN)) red("own colour after a reload", notPicked(mine, OWN)); if (!has(v1, OWN)) await shots(w, p, one, width, `${c.entry}-own-${width}`); if (!has(v1, OWN)) red("own colour after a reload", `the visitor's page does not draw ${OWN}`);
  await press(p, c, "Theme"); const now = (await read(p, c))!, c2 = await onCanvas(p, one, width);
  if (notPicked(now, "Theme")) red("Theme before Save", notPicked(now, "Theme")); if (has(c2, OWN)) red("Theme before Save", `the canvas still draws ${OWN}`);
  await saved(p, one); const after = await row(p, one, c); if (notPicked(after, "Theme")) red("Theme after Save", notPicked(after, "Theme"));
  const [v2] = await Promise.all([onPage(w, one, width), again(p)]), re = await row(p, one, c), s2 = part(w, one), c3 = await onCanvas(p, one, width);
  log("Theme", `panel ‘${re.picked}’ ${re.hex} | stored beyond the start ${N(delta(s0, s2))}`);
  if (notPicked(re, "Theme")) red("Theme after a reload", notPicked(re, "Theme")); if (twoValues(s2, c, [OWN])) red("Theme after a reload", twoValues(s2, c, [OWN]));
  beside("Theme after a reload", c3, v2, apart(c0, v0, only ?? /^(?!wide)/), red, log, only);
  for (const [where, d, from] of [["canvas", c3, c0], ["visitor's page", v2, v0]] as const) if (has(d, OWN)) red("Theme after a reload", `the ${where} still draws ${OWN}`); else if (apart(from, d, /^(ink|ground|edge)$/)) log("Theme", `the ${where} against the start: ${apart(from, d, /^(ink|ground|edge)$/)}`);
  await press(p, c, OWN); const way = (await read(p, c))!.reset; if (way) await press(p, c, "Reset"); else log("Reset", "no Reset at this row: an own colour, then another choice");
  await press(p, c, other); await saved(p, one); await again(p); const o = await row(p, one, c), s3 = part(w, one);
  log("Reset, then a choice", `panel ‘${o.picked}’ | stored ${N(delta(s0, s3).come)}`);
  if (notPicked(o, other)) red("Reset, then a choice", notPicked(o, other)); if (twoValues(s3, c, [OWN])) red("Reset, then a choice", twoValues(s3, c, [OWN]));
}

type Work = (w: World, one: One, width: number, p: Ed, red: Say, log: Say) => Promise<void>;
/** "start" changes what is stored before the editor opens. */
type Item = { title: string; entry: string; work: Work; start?: (x: Obj) => void; first?: (w: World, one: One) => Promise<void> };
function table(name: string, width: number, items: Item[]) {
  describe(`${name} ${width}`, () => {
    let w: World; beforeAll(async () => { w = await world([...new Set(items.map(x => x.entry))]); for (const x of items) if (x.start && w.parts.get(x.entry)) await begin(w, w.parts.get(x.entry)!, x.start); for (const x of items) if (x.first && w.parts.get(x.entry)) await x.first(w, w.parts.get(x.entry)!); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
    for (const x of items) it.concurrent(`${x.title} ${width}`, () => turn(`${name} ${width} ${x.entry}`, async () => {
      const t0 = Date.now(), shots: Promise<unknown>[] = []; let p: Ed | undefined;
      const reds: string[] = [], log: Say = (at, what) => note("ROWS.txt", `${x.title} | ${width} | ${Math.round((Date.now() - t0) / 1000)}s | ${at} | ${what}`);
      const red: Say = (at, what) => { reds.push(`${at}: ${what}`); log("RED " + at, what); if (p && process.env.DESIGN_PICS) shots.push(p.screenshot({ path: `${process.env.DESIGN_PICS}/${x.title.replace(/[^\w.-]+/g, "_")}-${width}-red${reds.length}.png` }).catch(() => {})); };
      try { const one = w.parts.get(x.entry); if (!one) throw new Error(w.failed.get(x.entry) ?? "no part"); p = await openEditor(w.s, one, width); await x.work(w, one, width, p, red, log); }
      catch (e) { red("the test stopped", `${String(e).split("\n")[0]!.slice(0, 200)} ${/picks\.(test\.)?ts:\d+/.exec(String((e as Error).stack))?.[0] ?? ""}`); }
      finally {
        await Promise.all(shots);
        await p?.context().close();
      }
      expect(reds).toEqual([]);
    }), 240_000);
  });
}
for (const width of [390, 1280]) {
  for (const [half, some] of [["a", medium.filter((_, i) => i % 2 === 0)], ["b", medium.filter((_, i) => i % 2 === 1)]] as const) table("T320.1-3" + half, width, some.map(c => ({ title: `T320.1-3 ${c.entry} ${c.kind} ${c.target}`, entry: c.entry, start: bare(c), work: (w, one, at, p, red, log) => pickedMedium(w, one, c, at, p, red, log) })));
  table("T320.1-4", width, theme.map(c => ({ title: `T320.1-4 ${c.entry} ${c.id.split("/").pop()} ${c.kind}`, entry: c.entry, start: ready(c), first: c.entry === "part-checkout" ? lowerPrice : undefined, work: (w, one, at, p, red, log) => pickedTheme(w, one, c, at, p, red, log) })));
}

/* ---------- T320.1-11: the eight findings of review 22 ---------- */
const byId = (id: string): Pair => { const r = rows.find(x => x.control === id)!; return { id, entry: r.entry, kind: id.split("/").pop()!, target: "", path: r.binding.path, look: r.look, preset: r.look_kind === "preset", options: {} }; };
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
    if (!said.length && re.hex.toUpperCase() !== ink) red("after a reload", `the panel shows ‘${re.picked}’ ${re.hex}, typed was ${ink}, and nothing said why; stored ${N(at)}`);
    if (!said.length && !/27, 58, 92, 0\.5/.test(N(v))) red("after a reload", `the visitor's page does not draw the colour half through: ${N(v.edge)}`); } },
  { title: "T320.1-11b Reset, then an edge", entry: "part-card", start: x => drop(x, "props.dyn.card_detail.edge"), work: async (w, one, _width, p, red, log) => {
    const c = byId("part-card/style/border-edge"); 
    await row(p, one, c); await press(p, c, "Top"); if ((await read(p, c))!.reset) await press(p, c, "Reset"); else { log("Reset", "no Reset at this row: ‘All’ pressed instead"); await press(p, c, "All"); }
    await press(p, c, "Left"); await saved(p); await again(p); const re = await row(p, one, c), at = places(part(w, one), c); log("after a reload", `panel ‘${re.picked}’ | stored ${N(at)}`);
    if (notPicked(re, "Left")) red("after a reload", notPicked(re, "Left")); if (N(at) !== N([c.path + '="left"'])) red("stored", N(at)); } },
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
  { title: "T320.1-11h Reset follows the field last used", entry: "part-email", start: x => bare(byId("part-email/style/border-colour"))(x), work: async (w, one, _width, p, red, log) => {
    const a = byId("part-email/style/border-colour"), b = byId("part-email/style/label-colour"); 
    await row(p, one, a); await press(p, a, OWN); await row(p, one, b); await press(p, b, "#0B6E4F"); const seen = (await read(p, b))!; if (!seen.reset) return red("Reset", "no Reset at the row used last");
    await press(p, b, "Reset"); await saved(p); await again(p); const x = part(w, one), ra = await row(p, one, a), rb = await row(p, one, b); log("after a reload", `first ‘${ra.picked}’ ${ra.hex}, last ‘${rb.picked}’ ${rb.hex} | stored ${N(places(x, a))} ${N(places(x, b))}`);
    if (notPicked(ra, OWN)) red("after a reload", "the first field: " + notPicked(ra, OWN)); if (rb.hex || N(x).toUpperCase().includes("#0B6E4F")) red("after a reload", "Reset left the last field's colour"); } },
  { title: "T320.1-11d Story text size, an own number", entry: "part-story", work: async (w, one, width, p, red, log) => {
    const all = (await offers(p, one)).filter(x => /text size/i.test(x.label)); log("offers", N(all)); if (!all.some(x => x.names.includes("Medium"))) log("NOT HERE", "no ‘Medium’ at Story's ‘Text size’");
    const s0 = part(w, one); await px(p, one, "Text size", "31"); const before = await onCanvas(p, one, width); await saved(p); await again(p); const now = await px(p, one, "Text size"), d = delta(s0, part(w, one)), v = await onPage(w, one, width);
    log("after a reload", `the box shows ‘${now}’ | ${N(d)} | visitor ${N(v.font)}`); if (now !== "31") red("after a reload", `the box shows ‘${now}’, typed was 31`); if (!v.font?.includes("31px")) red("after a reload", "the visitor's page does not draw 31px: " + N(v.font));
    const after = await onCanvas(p, one, width); log("canvas", `before Save ${N(before.font)} | after a reload ${N(after.font)}`);
    if (!before.font?.includes("31px")) red("before Save", "the canvas does not draw 31px: " + N(before.font)); if (!after.font?.includes("31px")) red("after a reload", "the canvas does not draw 31px: " + N(after.font));
    // A Story saved before the number was drawn holds it without the mark: it keeps its drawing.
    await begin(w, one, x => { delete x.props.text_size_drawn; }); const old = part(w, one); await again(p); const oc = await onCanvas(p, one, width), ov = await onPage(w, one, width), want = width === 390 ? "28px" : "48px";
    log("an older Story", `stored ${N(delta(s0, old).come)} | canvas ${N(oc.font)} | visitor ${N(ov.font)}`);
    if (!delta(s0, old).come.some(l => l.endsWith("=31")) || "text_size_drawn" in old.props) red("an older Story", "not stored as an older one: " + N(delta(s0, old).come));
    for (const [where, d] of [["canvas", oc], ["visitor's page", ov]] as const) if (!d.font?.includes(want) || d.font.includes("31px")) red("an older Story", `the ${where} draws ${N(d.font)}, before ${want}`); } },
  ...["part-card", "part-email", "part-choice"].map((entry): Item => ({ title: `T320.1-11e None at corners or box colour ${entry}`, entry, work: async (w, one, width, p, red, log) => {
    const all = (await offers(p, one)).filter(x => /^\W*(All corners|Round corners|Corners|Background|Box fill|Box colou?r)/.test(x.label)); log("offers", N(all).slice(0, 900));
    if (!all.length) red("offers", "no such setting seen"); const none = all.filter(x => x.names.includes("None")); if (!none.length) return log("NOT HERE", "no ‘None’ at corners or box colour");
    if (entry !== "part-card") return red("offers", "‘None’ is here and not pressed: " + N(none)); await oneChoice(byId("part-card/style/background"), "None", /^(ground|edge)$/)(w, one, width, p, red, log); } })),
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
  expect(medium.length).toBeGreaterThanOrEqual(8); expect(theme.length).toBeGreaterThanOrEqual(8); expect(new Set([...medium, ...theme].map(c => c.entry)).size).toBeGreaterThanOrEqual(8); expect(medium.length + theme.length).toBeLessThanOrEqual(24);
  note("ROWS.txt", "PAIRS " + N([...medium, ...theme].map(c => `${c.id} ${c.target}`)));
  const seen = { picked: "Large", names: ["Small", "Medium", "Large"], hex: "", reset: false, label: "" }, c = { ...medium[0]!, path: "props.size", look: ["text.size"] };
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
