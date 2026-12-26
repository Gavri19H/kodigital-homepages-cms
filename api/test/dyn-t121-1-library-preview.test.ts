// T121.1: the section library and the live preview in Look, Themes, at 390 and 1280. Each right row is broken once from outside; the same reading must go red.
import { afterEach, describe, expect, it } from "vitest";
import { NAMES, VISITOR, startWorld, type World } from "./helpers/dyn-t121-world";
import { EYES, broken, colour, drawn, filter, find, j, js, openThemes, quiet, section, setFilter, shot, shows, until, type Drawing, type Filter } from "./helpers/dyn-t121-themes";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 240_000 };
type Box = { left: number; right: number; top: number; bottom: number } | null;
const FIVE = Object.values(NAMES);
const listed = async (page: Page) => (await js<{ name: string }[]>(page, "T121.sections()")).map(s => s.name).sort();

async function laid(page: Page): Promise<string[]> {
  const [lib, frame, col] = await Promise.all(["lib", "frame", "col"].map(k => js<Box>(page, `T121.box("${k}")`))), out: string[] = [];
  if (!lib || !frame || !col) return [`not all three there: library ${!!lib}, preview ${!!frame}, settings ${!!col}`];
  const wide = page.viewportSize()!.width > 800, say = `library ${j(lib)}, preview ${j(frame)}, settings ${j(col)}`;
  if (wide ? !(lib.right <= frame.left + 1 && frame.right <= col.left + 1) : !(lib.bottom <= frame.top + 1 && frame.bottom <= col.top + 1)) out.push(`not ${wide ? "side by side" : "one under the other"} as list, phone, settings: ${say}`);
  if (wide && !(lib.top < 400 && frame.top < 500 && col.top < 400)) out.push("not beside one another: " + say);
  return out;
}
async function shortRows(page: Page): Promise<string[]> {
  const S = await js<{ name: string; high: number }[]>(page, "T121.sections()"), out: string[] = [];
  if (S.length !== 5) out.push(`${S.length} of the five sections in the list: ${j(S)}`); for (const s of S) if (s.high > 40) out.push(`${s.name} is ${s.high} px high, no short row`);
  return out;
}
/** The canvas beside the visitor's page: the same words, letters, colours and places, both 390 wide. */
function alike(d: Drawing | null, v: Drawing): string[] {
  if (!d) return ["the preview is empty"]; const out: string[] = [];
  if (Math.abs(d.wide - 390) > 2) out.push(`the preview draws ${d.wide} px wide instead of 390`);
  const more = d.words.filter(x => !v.words.includes(x)); if (more.length) out.push("words the visitor doesn't see: " + j(more));
  for (const k of ["head", "go"] as const) { const a = d[k], b = v[k]; if (!a || !b) { out.push(`${k}: preview ${j(a)}, visitor ${j(b)}`); continue; }
    for (const x of Object.keys(b)) if (typeof b[x] === "number" ? Math.abs(Number(a[x]) - Number(b[x])) > (x === "high" ? 3 : 10) : a[x] !== b[x]) out.push(`${k} ${x}: preview ${a[x]}, visitor ${b[x]}`); }
  return out;
}
const loose = (f: Filter | null, kind: string, all: string[]): string[] => {
  if (!f) return [`no filter ${kind}`]; const out: string[] = [], o = [...f.options].sort();
  if (o.join() !== [...all].sort().join()) out.push(`${kind} offers ${j(f.options)} instead of ${j(all)} (each filter by itself)`);
  if (f.kind !== "list") out.push(`${kind} is a bar: the person's own entries are always a list`);
  if (f.kind === "bar") { if (f.options.length > 5) out.push(`${kind}: ${f.options.length} choices in a bar instead of a list`); if (f.rows !== 1) out.push(`${kind}: the bar takes ${f.rows} rows`); if (f.round || f.gaps.some(g => Math.abs(g) > 1.5)) out.push(`${kind}: loose pills, gaps ${j(f.gaps)}`); if (f.cut.length) out.push(`${kind}: cut off ${j(f.cut)}`); }
  return out;
};
/** One selected row and one preview, both of this section. */
async function chosen(page: Page, name: string): Promise<string[]> {
  const S = (await js<{ name: string; picked: boolean }[]>(page, "T121.sections()")).filter(s => s.picked).map(s => s.name), d = await shows(page), n = await js<number>(page, "T121.q('iframe').filter(e => !e.closest('dialog, [role=dialog]')).length"), out: string[] = [];
  if (S.join() !== name) out.push(`selected: ${j(S)} instead of ${name} alone`); if (n !== 1) out.push(`${n} previews`);
  if (!d.includes(name) || FIVE.some(x => x !== name && d.includes(x))) out.push(`the preview shows ${j(d)} instead of ${name}`); return out;
}
const put = (page: Page, from: string, to: string) => js(page, `(() => { const D = T121.q("iframe")[0].contentDocument; for (const e of D.querySelectorAll("body *")) if (T121.own(e) === ${j(from)}) e.textContent = ${j(to)}; })()`);

describe.each([1280, 390])("T121.1 at %i", width => {
  it(`T121.1 row 1 ${width} list, phone and settings; Home Start as the visitor sees it`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await shot(page, "t121-1-row1");
    const visit = await w.kit.open(390, 844); await visit.goto(VISITOR + "/lg", { waitUntil: "domcontentloaded" }); await visit.waitForTimeout(1500);
    const v = await visit.evaluate(EYES + "; T121.visitor()") as Drawing, d = await until(page, () => drawn(page), x => !!x?.words.includes(NAMES.start), 5000);
    expect(v.words, "the visitor's page shows Home Start").toContain(NAMES.start);
    const read = async () => [...await laid(page), ...await shortRows(page)]; expect.soft(await read()).toEqual([]); expect(alike(d, v)).toEqual([]);
    await broken(`T121.1 row 1 ${width}`, "a part's name written into the preview", () => js(page, `(() => { const D = T121.q("iframe")[0].contentDocument, s = D.createElement("span"); s.textContent = "Question headline"; D.body.append(s); })()`), async () => alike(await drawn(page), v));
    await broken(`T121.1 row 1 ${width}`, "the settings moved over the phone", () => js(page, `(() => { const c = T121.at("col"), f = T121.at("frame").getBoundingClientRect(), r = c.getBoundingClientRect(); c.style.transform = "translate(" + (f.left - r.left) + "px," + (f.top - r.top) + "px)"; })()`), () => laid(page));
  });

  it(`T121.1 row 2 ${width} activity and vertical: a joined bar or a list each, no loose pills`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w);
    const read = async () => [...loose(await filter(page, "activit"), "activity", ["All activities", "Insurance", "leadgen"]), ...loose(await filter(page, "vertical"), "vertical", ["All verticals", "Home", "Car", "Business Loans"])];
    expect(await read()).toEqual([]);
    await broken(`T121.1 row 2 ${width}`, "one choice of the vertical filter put into the activity filter", () => js(page, `(() => { T121.filter("activit"); const p = document.querySelector("[data-t121-press]"), g = p.matches("select") ? p : p.parentElement, c = g.lastElementChild.cloneNode(true); c.textContent = "Car"; g.append(c); })()`), read);
  });

  it(`T121.1 row 3 ${width} filters and search narrow the list and send nothing`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); const sent = w.all.length;
    await setFilter(page, "activit", "Insurance"); const one = await listed(page);
    expect.soft(one, "with Insurance alone").toEqual([NAMES.start, NAMES.details, NAMES.birch, NAMES.car].sort());
    await setFilter(page, "vertical", "Home"); await find(page, " DETAILS "); const read = async () => { const L = await listed(page), want = [NAMES.details, NAMES.birch].sort(); return L.join() === want.join() ? [] : [`the list shows ${j(L)} instead of ${j(want)}`]; };
    await shot(page, "t121-1-row3"); expect(await read()).toEqual([]); await page.waitForTimeout(800); expect(w.all.slice(sent), "nothing sent").toEqual([]);
    await broken(`T121.1 row 3 ${width}`, "a hidden row shown again", () => js(page, `(() => { const r = T121.rowOf(${j(NAMES.birch)}), c = r.cloneNode(true); for (const e of [c, ...c.querySelectorAll("*")]) if (T121.own(e) === ${j(NAMES.birch)}) e.textContent = ${j(NAMES.loan)}; r.parentElement.append(c); })()`), read);
  });

  it(`T121.1 row 4 ${width} Home Details picked twice: one row, one preview, nothing stored`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); const before = w.sectionsRow() + w.raw(w.a);
    await section(page, NAMES.details); await until(page, () => shows(page), d => d.includes(NAMES.details), 8000); await section(page, NAMES.details); await quiet(w); await until(page, () => shows(page), d => d.includes(NAMES.details), 5000);
    await shot(page, "t121-1-row4"); expect(await chosen(page, NAMES.details)).toEqual([]); expect(w.writes.map(x => x.method + " " + x.path), "nothing stored").toEqual([]); expect(w.sectionsRow() + w.raw(w.a)).toBe(before);
    await broken(`T121.1 row 4 ${width}`, "a second row looks selected", () => js(page, `T121.rowOf(${j(NAMES.car)}).setAttribute("aria-pressed", "true")`), () => chosen(page, NAMES.details));
  });

  it(`T121.1 row 5 ${width} a late preview of Home Details doesn't replace Birch Details`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); const id = String(w.sections.details!.public_id);
    w.hold.preview = (_p, body) => body.includes(id) && !body.includes(String(w.sections.birch!.public_id)) && !w.held.length;
    await section(page, NAMES.details); expect(await until(page, async () => w.held.length, n => n > 0, 10_000), "a fresh preview of Home Details is asked for").toBe(1);
    await section(page, NAMES.birch); const drew = await until(page, () => shows(page), d => d.includes(NAMES.birch), 15_000); expect(drew, "Birch Details drawn while the first is held").toContain(NAMES.birch);
    w.held[0]!.go(); await page.waitForTimeout(1500); await quiet(w); const read = async () => { const d = await shows(page); return d.includes(NAMES.birch) && !d.includes(NAMES.details) ? [] : [`the preview shows ${j(d)} after the late answer`]; };
    expect(await read()).toEqual([]);
    await broken(`T121.1 row 5 ${width}`, "the late drawing put into the preview", () => put(page, NAMES.birch, NAMES.details), read);
  });

  it(`T121.1 row 6 ${width} the last group of the settings beside a preview that is still seen`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await colour(page, "Accent");
    const open = await js<boolean>(page, `(() => { const F = T121.folds(), k = F.at(-1)?.key; if (!k || F.at(-1).open) return false; const h = document.querySelector('[data-t121-head="' + k + '"]'); return T121.press(h); })()`);
    if (open) await page.locator("[data-t121-press]").click(); // the last group, opened when it folds
    else await js(page, `T121.press(T121.q("button, a, select, input", T121.at("col")).at(-1))`); await page.waitForTimeout(400);
    await js(page, `(() => { const c = T121.at("col"), L = T121.q("button, a, select, input", c), e = L[L.length - 1]; e.scrollIntoView({ block: "end" }); for (let p = c; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) p.scrollTop = p.scrollHeight; e.scrollIntoView({ block: "nearest" }); })()`); await page.waitForTimeout(400); await shot(page, "t121-1-row6");
    const read = async () => { const p = await js<{ high: number }>(page, "T121.phone()"), covered = await js<string[]>(page, `(() => { const c = T121.at("col"), h = document.querySelector("[data-t121-press]"), L = [h, ...T121.q("button, a, select, input", h.hasAttribute("data-t121-head") ? T121.root(h.getAttribute("data-t121-head")) : h)]; return L.filter(e => !T121.free(e)).map(e => T121.text(e) || e.tagName); })()`), out: string[] = [];
      if (p.high < 100) out.push(`only ${Math.round(p.high)} px of the preview are still in sight`); if (covered.length) out.push(`covered or out of sight in the last group: ${j(covered)}`); return out; };
    expect(await read()).toEqual([]);
    await broken(`T121.1 row 6 ${width}`, "the preview scrolled away", () => js(page, `T121.q("iframe")[0].style.visibility = "hidden"`), read);
  });
});

