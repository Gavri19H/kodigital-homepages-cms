// T320.1 lines 2 and 3: a picked Medium, Centre or Theme is stored, picked and drawn; after Reset or two choices in turn only the last is stored.
// Pieces for -t: "T320.1-3 390", "T320.1-3 1280", "T320.1-4", "T320.1-11", "readings".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { N, world, type Ed, type One, type World } from "./helpers/dyn-t308-page";
import { again, apart, begin, delta, drop, has, note, notPicked, onCanvas, onPage, openEditor, pairs, part, places, press, read, row, rows, saved, twoValues, type Obj, type Pair } from "./helpers/dyn-t320-picks";

const OWN = "#C2185B", OTHER = "Error";
const medium = pairs("medium"), theme = pairs("theme");
/** Nothing stored for this setting, nor an exact number that would stand in for it. */
const bare = (c: Pair) => (x: Obj) => { drop(x, c.path); drop(x, c.path + "_px"); for (const k of ["title_appearance", "field_appearance", "input_look"]) if (c.path.includes(k)) drop(x, "props.dyn." + k); if (x.design_overrides) { delete x.design_overrides.border_color; if (/size|height/.test(c.path)) delete x.design_overrides.size; } delete x.look; };

type Say = (rule: string, what: string) => void;
async function pickedMedium(w: World, one: One, c: Pair, width: number, p: Ed, red: Say, log: Say) {
  await begin(w, one, bare(c)); await p.goto(one.edit); await again(p);
  const seen = await row(p, one, c), s0 = part(w, one), c0 = await onCanvas(p, one, width), v0 = await onPage(w, one, width);
  log("start", `panel ‘${seen.picked}’ of ${N(seen.names)} | stored ${N(places(s0, c))}`);
  if (seen.picked !== c.target) log("start", `NOT DRAWN ALREADY: the row names ‘${seen.picked}’`);
  await row(p, one, c); await press(p, c, c.target);
  const now = (await read(p, c))!, c1 = await onCanvas(p, one, width);
  if (notPicked(now, c.target)) red("before Save", notPicked(now, c.target));
  if (seen.picked === c.target && apart(c0, c1)) red("before Save", "the canvas changed though it was drawn already: " + apart(c0, c1));
  await saved(p); const s1 = part(w, one); log("saved", `stored ${N(delta(s0, s1).come)}`);
  if (!places(s1, c).length) red("after Save", `‘${c.target}’ is not stored; stored now ${N(delta(s0, s1))}`);
  if (twoValues(s1, c)) red("after Save", twoValues(s1, c));
  const after = await row(p, one, c); if (notPicked(after, c.target)) red("after Save", notPicked(after, c.target));
  await again(p); const re = await row(p, one, c), c2 = await onCanvas(p, one, width), v1 = await onPage(w, one, width);
  if (notPicked(re, c.target)) red("after a reload", notPicked(re, c.target));
  if (apart(c1, c2)) red("after a reload", "canvas " + apart(c1, c2));
  if (seen.picked === c.target && apart(v0, v1)) red("after a reload", "the visitor's page changed: " + apart(v0, v1));
  // Two in turn, then Reset and another: only the last is stored.
  const other = re.names.filter(n => n !== c.target && !/^(Custom|Not set|Auto|Theme|Funnel default)/.test(n)).pop(); if (!other) return red("two in turn", "no second choice in " + N(re.names));
  await row(p, one, c); await press(p, c, other); await press(p, c, c.target); await press(p, c, other); await saved(p); await again(p);
  const o = await row(p, one, c), s2 = part(w, one), c3 = await onCanvas(p, one, width), v2 = await onPage(w, one, width);
  log("two in turn", `${other}: panel ‘${o.picked}’ | stored ${N(places(s2, c))} | canvas ${apart(c2, c3)} | visitor ${apart(v1, v2)}`);
  if (notPicked(o, other)) red("two in turn", notPicked(o, other)); if (twoValues(s2, c)) red("two in turn", twoValues(s2, c));
  if (!apart(c2, c3)) red("two in turn", `the canvas draws ‘${other}’ like ‘${c.target}’`); if (!apart(v1, v2)) red("two in turn", `the visitor's page draws ‘${other}’ like ‘${c.target}’`);
  if (o.reset) { await press(p, c, "Reset"); const none = (await read(p, c))!; log("Reset", `the row then names ‘${none.picked}’`); } else log("Reset", "no Reset at this row");
  await press(p, c, c.target); await saved(p); await again(p);
  const last = await row(p, one, c), s3 = part(w, one);
  if (notPicked(last, c.target)) red("Reset, then a choice", notPicked(last, c.target));
  const diff = delta(s1, s3); if (diff.gone.length || diff.come.length) red("Reset, then a choice", `stored otherwise than after the first press: ${N(diff)}`);
}
async function pickedTheme(w: World, one: One, c: Pair, width: number, p: Ed, red: Say, log: Say) {
  await begin(w, one, bare(c)); await p.goto(one.edit); await again(p);
  const seen = await row(p, one, c), s0 = part(w, one), c0 = await onCanvas(p, one, width), v0 = await onPage(w, one, width);
  log("start", `panel ‘${seen.picked}’ ${seen.hex} of ${N(seen.names.slice(0, 3))} | stored ${N(places(s0, c))}`);
  await row(p, one, c); await press(p, c, OWN); const c1 = await onCanvas(p, one, width);
  if (!has(c1, OWN)) red("own colour before Save", `the canvas does not draw ${OWN}: ` + apart(c0, c1));
  await saved(p); await again(p);
  const mine = await row(p, one, c), s1 = part(w, one), v1 = await onPage(w, one, width);
  log("own colour", `panel ‘${mine.picked}’ ${mine.hex} | stored ${N(delta(s0, s1).come)}`);
  if (notPicked(mine, OWN)) red("own colour after a reload", notPicked(mine, OWN)); if (!has(v1, OWN)) red("own colour after a reload", `the visitor's page does not draw ${OWN}`);
  await press(p, c, "Theme"); const now = (await read(p, c))!, c2 = await onCanvas(p, one, width);
  if (notPicked(now, "Theme")) red("Theme before Save", notPicked(now, "Theme")); if (has(c2, OWN)) red("Theme before Save", `the canvas still draws ${OWN}`);
  await saved(p); const after = await row(p, one, c); if (notPicked(after, "Theme")) red("Theme after Save", notPicked(after, "Theme"));
  await again(p); const re = await row(p, one, c), s2 = part(w, one), c3 = await onCanvas(p, one, width), v2 = await onPage(w, one, width);
  log("Theme", `panel ‘${re.picked}’ ${re.hex} | stored beyond the start ${N(delta(s0, s2))}`);
  if (notPicked(re, "Theme")) red("Theme after a reload", notPicked(re, "Theme")); if (twoValues(s2, c, [OWN])) red("Theme after a reload", twoValues(s2, c, [OWN]));
  for (const [where, d, from] of [["canvas", c3, c0], ["visitor's page", v2, v0]] as const) if (has(d, OWN)) red("Theme after a reload", `the ${where} still draws ${OWN}`); else if (apart(from, d, /^(ink|ground|edge)$/)) log("Theme", `the ${where} against the start: ${apart(from, d, /^(ink|ground|edge)$/)}`);
  await press(p, c, OWN); const way = (await read(p, c))!.reset; if (way) await press(p, c, "Reset"); else log("Reset", "no Reset at this row: an own colour, then another choice");
  await press(p, c, OTHER); await saved(p); await again(p); const o = await row(p, one, c), s3 = part(w, one);
  log("Reset, then a choice", `panel ‘${o.picked}’ | stored ${N(delta(s0, s3).come)}`);
  if (notPicked(o, OTHER)) red("Reset, then a choice", notPicked(o, OTHER)); if (twoValues(s3, c, [OWN])) red("Reset, then a choice", twoValues(s3, c, [OWN]));
}

type Work = (w: World, one: One, width: number, p: Ed, red: Say, log: Say) => Promise<void>;
function table(name: string, width: number, items: { title: string; entry: string; work: Work }[]) {
  describe(`${name} ${width}`, () => {
    let w: World; beforeAll(async () => { w = await world([...new Set(items.map(x => x.entry))]); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
    for (const x of items) it.concurrent(`${x.title} ${width}`, async () => {
      const reds: string[] = [], log: Say = (at, what) => note("ROWS.txt", `${x.title} | ${width} | ${at} | ${what}`), red: Say = (at, what) => { reds.push(`${at}: ${what}`); log("RED " + at, what); };
      let p: Ed | undefined;
      try { const one = w.parts.get(x.entry); if (!one) throw new Error(w.failed.get(x.entry) ?? "no part"); p = await openEditor(w.s, one, width); await x.work(w, one, width, p, red, log); }
      catch (e) { red("the test stopped", String(e).split("\n")[0]!.slice(0, 300)); }
      finally {
        if (p && process.env.DESIGN_PICS) await p.screenshot({ path: `${process.env.DESIGN_PICS}/${x.title.replace(/[^\w.-]+/g, "_")}-${width}.png` }).catch(() => {});
        await p?.context().close();
      }
      expect(reds).toEqual([]);
    }, 120_000);
  });
}
for (const width of [390, 1280]) {
  table("T320.1-3", width, medium.map(c => ({ title: `T320.1-3 ${c.entry} ${c.kind} ${c.target}`, entry: c.entry, work: (w, one, at, p, red, log) => pickedMedium(w, one, c, at, p, red, log) })));
  table("T320.1-4", width, theme.map(c => ({ title: `T320.1-4 ${c.entry} ${c.id.split("/").pop()} ${c.kind}`, entry: c.entry, work: (w, one, at, p, red, log) => pickedTheme(w, one, c, at, p, red, log) })));
}

/* ---------- T320.1-11: the eight findings of review 22 ---------- */
const byId = (id: string): Pair => { const r = rows.find(x => x.control === id)!; return { id, entry: r.entry, kind: id.split("/").pop()!, target: "", path: r.binding.path, look: r.look, preset: r.look_kind === "preset", options: {} }; };
const eight: { title: string; entry: string; work: Work }[] = [
  { title: "T320.1-11a Card border colour with opacity", entry: "part-card", work: async (w, one, width, p, red, log) => {
    const c = byId("part-card/style/border-colour"), ink = "#1B3A5C80"; await row(p, one, c); await press(p, c, ink);
    const now = (await read(p, c))!, said = await p.locator("[role=alert],.form-error,[data-insp-error]").filter({ visible: true }).allInnerTexts(); log("typed", `${now.picked} ${now.hex} | said ${N(said)}`);
    await saved(p); await again(p); const re = await row(p, one, c), at = places(part(w, one), c), v = await onPage(w, one, width);
    log("after a reload", `panel ‘${re.picked}’ ${re.hex} | stored ${N(at)} | visitor edge ${N(v.edge)}`);
    if (!said.length && re.hex.toUpperCase() !== ink) red("after a reload", `the panel shows ‘${re.picked}’ ${re.hex}, typed was ${ink}, and nothing said why; stored ${N(at)}`);
    if (!said.length && !/27, 58, 92, 0\.5/.test(N(v))) red("after a reload", `the visitor's page does not draw the colour half through: ${N(v.edge)}`); } },
  { title: "T320.1-11b Reset, then an edge", entry: "part-card", work: async (w, one, _width, p, red, log) => {
    const c = byId("part-card/style/border-edge"); await begin(w, one, x => drop(x, c.path)); await p.goto(one.edit); await again(p);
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
    const box = await v.locator(`[data-question-id="${one.q}"] img,[data-lg-dyn-id="${one.q}"] img`).first().boundingBox(); await v.context().close(); log("after a reload", `panel ‘${re.picked}’ | ${N(d)} | visitor's picture ${N(box)}`);
    if (notPicked(re, "Edge to edge")) red("after a reload", notPicked(re, "Edge to edge")); if (!box || box.x > 1 || (width === 390 && box.width < 388)) red("drawn", `the visitor's picture keeps an inset: ${N(box)}`); if (d.come.length > 1) red("stored", N(d)); } },
  { title: "T320.1-11h Reset follows the field last used", entry: "part-email", work: async (w, one, _width, p, red, log) => {
    const a = byId("part-email/style/border-colour"), b = byId("part-email/style/label-colour"); await begin(w, one, x => { bare(a)(x); }); await p.goto(one.edit); await again(p);
    await row(p, one, a); await press(p, a, OWN); await row(p, one, b); await press(p, b, "#0B6E4F"); const seen = (await read(p, b))!; if (!seen.reset) return red("Reset", "no Reset at the row used last");
    await press(p, b, "Reset"); await saved(p); await again(p); const x = part(w, one), ra = await row(p, one, a), rb = await row(p, one, b); log("after a reload", `first ‘${ra.picked}’ ${ra.hex}, last ‘${rb.picked}’ ${rb.hex} | stored ${N(places(x, a))} ${N(places(x, b))}`);
    if (notPicked(ra, OWN)) red("after a reload", "the first field: " + notPicked(ra, OWN)); if (rb.hex || N(x).toUpperCase().includes("#0B6E4F")) red("after a reload", "Reset left the last field's colour"); } },
];
for (const width of [390, 1280]) table("T320.1-11", width, eight);

/* ---------- the test's own readings, each shown a planted fault ---------- */
describe("readings", () => it("T320.1 readings notice a planted fault, and the script finds every kind", () => {
  expect(medium.length).toBeGreaterThanOrEqual(8); expect(theme.length).toBeGreaterThanOrEqual(8); expect(new Set([...medium, ...theme].map(c => c.entry)).size).toBeGreaterThanOrEqual(8); expect(medium.length + theme.length).toBeLessThanOrEqual(24);
  note("ROWS.txt", "PAIRS " + N([...medium, ...theme].map(c => `${c.id} ${c.target}`)));
  const seen = { picked: "Large", names: ["Small", "Medium", "Large"], hex: "", reset: false, label: "" }, c = { ...medium[0]!, path: "props.size", look: ["text.size"] };
  const faults: [string, string, string][] = [
    ["T320.1 line 2", "a choice not picked after the reload", notPicked(seen, "Medium")],
    ["T320.1 line 2", "an own colour still there after Theme", notPicked({ ...seen, picked: "Theme", hex: OWN }, "Theme")],
    ["T320.1 line 3", "one setting stored in two places", twoValues({ props: { size: "medium" }, look: { base: { "text.size": 24 } } }, c)],
    ["T320.1 line 3", "the earlier colour left in the store", twoValues({ props: { ink: OWN } }, c, [OWN])],
    ["T320.1 line 2", "the visitor's page draws another size", apart({ font: ["24px"] }, { font: ["32px"] })] ];
  for (const [rule, what, says] of faults) { expect(says, "missed: " + what).not.toBe(""); noteBreak(rule, what, says); }
  expect(notPicked({ ...seen, picked: "Medium" }, "Medium")).toBe(""); expect(twoValues({ props: { size: "medium" } }, c)).toBe("");
}));
