// T127 rows 3 to 6 and the cases 6 and 11: the progress. One Style list, named steps with their screens, Counter + bar with two lists.
import { describe, expect, it } from "vitest";
import { clean, control, enter, go, inWorld, js, openFolds, openStep, press, progressStyle, proven, put, save, scan, stored, tabsOf, openTab, until, visitor, type Control, type World } from "./helpers/dyn-t127-page";

const T = { timeout: 120_000 }, place = "Layout Progress";
const segments = (w: World) => Object.entries(stored(w)).filter(([k]) => /segments/.test(k)).map(([, v]) => JSON.parse(v) as string).map(v => Object.entries(w.ids).find(([, id]) => id === v)?.[0] ?? v);
const switches = async (w: World, name: string) => (await scan(w.page)).filter(c => c.kind === "switch" && c.name === name);
/** The switch of a screen under a step: Start stands first, Finish last, whether one or both are open. */
async function screen(w: World, step: "Start" | "Finish", name: string): Promise<Control> { await openStep(w, step); const all = await switches(w, name); if (!all.length) throw new Error(`${name} doesn't stand under ${step}: ${(await scan(w.page)).map(c => c.name).join(" | ").slice(0, 400)}`); return step === "Start" ? all[0]! : all[all.length - 1]!; }
const again = async (w: World) => { await enter(w); await go(w, place); };
const texts = (w: World) => js<string[]>(w.page, `T125.q("*", T127.root()).filter(e => !e.closest("button, option, select, [data-t125=canvas]")).map(T125.own).filter(Boolean)`);

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`T127.1 row 3 ${width}: one Style list with Off and Named steps, no show switch, one bar for the thickness, one box per colour, switches on the right`, T, () => inWorld(width, {}, async (w, page) => {
    await go(w, place); const read = async () => { const all: Control[] = []; for (const t of [...await tabsOf(page), ""]) { if (t) await openTab(page, t); await openFolds(page); for (const c of await scan(page)) if (!all.some(x => x.sig === c.sig)) all.push(c); } const out: string[] = [], style = all.filter(c => c.opts.some(o => /^Named steps/.test(o)));
      if (style.length !== 1) out.push(`${style.length} lists hold Named steps`); else { if (style[0]!.kind !== "list") out.push("the styles aren't a list but " + style[0]!.kind); if (!/^Off$/.test(style[0]!.opts[0] ?? "")) out.push("first in the list stands " + style[0]!.opts[0]); }
      for (const c of all) if (c.kind === "switch" && /show (the )?progress/i.test(c.name)) out.push("a switch of its own: " + c.name);
      const thick = all.filter(c => /^thick/i.test(c.name) || /Thin,Medium,Thick/.test(c.opts.join())); if (thick.length !== 1 || thick[0]!.kind !== "choice") out.push(`the thickness is ${JSON.stringify(thick.map(c => c.kind + " " + c.name))}`);
      const colours = all.filter(c => c.kind === "colour" || c.kind === "spot").map(c => c.name); if (new Set(colours).size !== colours.length) out.push("a colour has two boxes: " + colours.join(", "));
      return out.concat(await js<string[]>(page, `(() => { const R = T127.root(), s = T125.q("input[type=checkbox], [role=switch]", R), right = Math.max(...s.map(e => T125.box(e).right)); return s.filter(e => right - T125.box(e).right > 2 || T125.box(R).right - T125.box(e).right > 40).map(e => "a switch isn't at the right: " + T127.nameOf(e, R)); })()`)); };
    await proven(`row 3 ${width}`, read, "a switch Show progress bar", () => js(page, `{ const l = document.createElement("label"); l.innerHTML = "<span>Show progress bar</span><input type=checkbox style='appearance:none;width:26px;height:15px'>"; T127.root().append(l); }`));
  }));
  it(`T127.1 row 4 ${width}: the first step holds Welcome on and Details off, whole names, one short hint at most`, T, () => inWorld(width, {}, async (w, page) => {
    await go(w, place); const read = async () => { const out: string[] = []; for (const [n, on] of [["Welcome", 1], ["Details", 0]] as const) { const c = await screen(w, "Start", n); if (c.on !== on) out.push(`${n} is ${c.on ? "on" : "off"}`); }
      const hints = (await texts(w)).filter(t => t.split(" ").length > 3); if (hints.length > 1 || hints.some(h => h.split(" ").length > 12)) out.push("hints: " + hints.join(" | "));
      return out.concat(await js<string[]>(page, `["Welcome", "Details"].flatMap(n => { const e = T125.named(n, T127.root())[0]; if (!e) return [n + " can't be read"]; const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), R = T125.box(T127.root()); return r.left < R.left || r.right > R.right + 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible" ? [n + " is cut"] : []; })`)); };
    await proven(`row 4 ${width}`, read, "two hints", () => js(page, `for (const t of ["Choosing a screen moves it here", "Choosing it again takes it away"]) { const p = document.createElement("p"); p.textContent = t; T127.root().append(p); }`));
  }));
  it(`T127.1 row 5 ${width}: Details stands under one step alone: Start, then Finish`, T, () => inWorld(width, {}, async (w, page) => {
    await go(w, place); const under = async () => { const s = (await screen(w, "Start", "Details")).on; return [s, (await screen(w, "Finish", "Details")).on]; };
    await press(w, await screen(w, "Start", "Details")); await page.waitForTimeout(200); expect(await under(), "Details under Start, under Finish").toEqual([1, 0]); await save(w); expect(segments(w), "stored").toEqual(["Start", "Welcome", "Details", "Finish"]);
    await press(w, await screen(w, "Finish", "Details")); await page.waitForTimeout(200); expect(await under(), "Details under Start, under Finish").toEqual([0, 1]); await save(w); expect(segments(w), "stored").toEqual(["Start", "Welcome", "Finish", "Details"]);
  }));
  it(`T127.1 row 6 ${width}: Counter + bar twice: one picked style, two lists of screens with labels of their own, nothing stored`, T, () => inWorld(width, {}, async (w, page) => {
    const was = stored(w); await go(w, place); await progressStyle(w, /^Counter \+ bar/); await progressStyle(w, /^Counter \+ bar/); const read = async () => { await openFolds(page); const out: string[] = [], picked = (await scan(page)).filter(c => c.opts.some(o => /^Counter \+ bar/.test(o))).map(c => c.opts[c.on]);
      if (picked.length !== 1 || !/^Counter \+ bar/.test(picked[0] ?? "")) out.push("picked: " + picked.join(" and ")); for (const n of ["Welcome", "Details"]) { const k = (await switches(w, n)).length; if (k !== 2) out.push(`${n} stands ${k} times instead of twice`); }
      const h = await heads(w); if (h.length !== 2 || new Set(h).size !== 2 || !h.some(x => /count/i.test(x)) || !h.some(x => /bar/i.test(x))) out.push("over the lists stands: " + h.join(" and ")); return out; };
    await proven(`row 6 ${width}`, read, "the screens a third time", () => js(page, `{ const l = document.createElement("label"); l.innerHTML = "<span>Welcome</span><input type=checkbox style='appearance:none;width:26px;height:15px'>"; T127.root().append(l); }`));
    expect(w.writes, "nothing was sent").toEqual([]); expect(stored(w), "nothing is stored").toEqual(was);
  }));
});
/** The words over each list of screens: the last label before each switch Welcome. */
const heads = (w: World) => js<string[]>(w.page, `(() => { const R = T127.root(), t = T125.q("*", R).filter(e => T125.own(e) && !e.closest("option, select, button:not([aria-expanded])")); return T125.q("input[type=checkbox], [role=switch]", R).filter(e => T127.nameOf(e, R) === "Welcome").map(s => { const b = t.filter(e => (e.compareDocumentPosition(s) & 4) && !["Welcome", "Details"].includes(T125.own(e))); return b.length ? T125.own(b[b.length - 1]) : ""; }); })()`);

describe("1280px, cases", () => {
  const at = 1280;
  it("T127.1 case 6: Counter + bar picked once, with stored steps: the list says so at once, after Save and after a reload; the steps stay", T, () => inWorld(at, {}, async (w, page) => {
    const says = async () => { const c = (await scan(page)).find(c => c.opts.some(o => /^Counter \+ bar/.test(o))); return c ? c.opts[c.on] ?? "" : "no list of styles"; }, steps = segments(w); await go(w, place); expect(await says(), "before").toMatch(/^Named steps/); await progressStyle(w, /^Counter \+ bar/); await page.waitForTimeout(600);
    expect(await says(), "picked").toMatch(/^Counter \+ bar/); await save(w); await page.waitForTimeout(400); expect(await says(), "after Save").toMatch(/^Counter \+ bar/); expect(stored(w)["progress.style"]).toBe('"dyn_counter"'); await again(w); expect(await says(), "after a reload").toMatch(/^Counter \+ bar/); expect(segments(w), "the steps").toEqual(steps);
  }));
  it("T127.1 case 6: Welcome not counted and Details without a bar are two settings; they stay after Save, reload, another style and back", T, () => inWorld(at, {}, async (w, page) => {
    await go(w, place); await progressStyle(w, /^Counter \+ bar/); const state = async () => { await openFolds(page); const h = await heads(w), out: Record<string, number> = {}; for (const n of ["Welcome", "Details"]) (await switches(w, n)).forEach((c, i) => { out[`${n}, ${/count/i.test(h[i] ?? "") ? "count" : /bar/i.test(h[i] ?? "") ? "bar" : i}`] = c.on; }); return out; };
    const was = await state(), h = await heads(w), c = h.findIndex(x => /count/i.test(x)), b = h.findIndex(x => /bar/i.test(x) && !/count/i.test(x)); expect([c >= 0, b >= 0], "lists: " + h.join(" | ")).toEqual([true, true]);
    await press(w, (await switches(w, "Welcome"))[c]!); await press(w, (await switches(w, "Details"))[b]!); const want = { ...was, "Welcome, count": 1 - was["Welcome, count"]!, "Details, bar": 1 - was["Details, bar"]! }; expect(await state()).toEqual(want);
    await save(w); await again(w); expect(await state(), "after a reload").toEqual(want); await progressStyle(w, /^Dots/); await save(w); await progressStyle(w, /^Counter \+ bar/); await save(w); await again(w); expect(await state(), "another style and back").toEqual(want);
  }));
  it("T127.1 case 11: no Add at eight steps, no Remove at one", T, () => inWorld(at, {}, async (w, page) => {
    await go(w, place); const add = async () => { await openFolds(page); return (await scan(page)).filter(c => c.kind === "button" && /^\+? ?Add( a)?( step)?$/i.test(c.name)); }, gone = async () => { await openFolds(page); return (await scan(page)).filter(c => c.kind === "button" && /^remove/i.test(c.name)); };
    for (let i = 0; i < 6; i++) { const a = await add(); expect(a.length, `Add at ${2 + i} steps`).toBe(1); await press(w, a[0]!); await page.waitForTimeout(150); } expect((await add()).map(c => c.name), "Add at eight").toEqual([]);
    for (let i = 0; i < 7; i++) { const r = await gone(); expect(r.length, `Remove at ${8 - i} steps`).toBeGreaterThan(0); await press(w, r[r.length - 1]!); await page.waitForTimeout(150); } expect((await gone()).map(c => c.name), "Remove at one").toEqual([]);
  }));
  it("T127.1 case 11: a step without a name: a red line under its box, outside its label, and it isn't stored", T, () => inWorld(at, {}, async (w, page) => {
    await go(w, place); await openStep(w, "Start"); const box = (await scan(page)).find(c => c.kind === "text" && c.value === "Start")!; expect(box, "the box with Start").toBeDefined(); await put(w, box, ""); await page.waitForTimeout(300); await save(w); await page.waitForTimeout(300);
    const read = () => js<string[]>(page, `(() => { const R = T127.root(), red = T125.q("*", R).filter(e => T125.own(e) && getComputedStyle(e).color === "rgb(192, 57, 43)" && !/^(remove|delete)/i.test(T125.own(e))), i = T125.q("input", R).find(e => !e.value && !e.matches("[type=checkbox], [type=radio]")); if (!i) return ["the empty box is gone"]; if (red.length !== 1) return [red.length + " red lines: " + red.map(T125.own).join(" | ")]; const d = T125.box(red[0]).top - T125.box(i).bottom; return [d >= 0 && d <= 16 ? "" : "the line stands " + Math.round(d) + " px under its box", red[0].closest("label") ? "the line stands inside the label" : "", T125.own(red[0]).split(" ").length > 12 ? "more than twelve words" : ""].filter(Boolean); })()`);
    await proven("case 11 no name", read, "the line a second time", () => js(page, `{ const p = document.createElement("p"); p.textContent = "Name this step."; p.style.color = "#C0392B"; T127.root().append(p); }`)); expect(segments(w), "no step without a name is stored").toEqual(["Start", "Welcome", "Finish", "Details"]);
  }));
  it("T127.1 case 11: Reset takes all named steps away and the bar stays", T, () => inWorld(at, {}, async (w, page) => {
    await go(w, place); await openFolds(page); await press(w, await control(page, /^reset/i, /button/)); await page.waitForTimeout(250); await save(w); expect(segments(w), "no named step is left").toEqual([]); await again(w); expect(await until(page, async () => (await texts(w)).filter(t => /^(Start|Finish)$/.test(t)), t => !t.length)).toEqual([]);
    const v = await visitor(w, 390, "Welcome"); expect(await js<number>(v.page, `T125.q("[role=progressbar], [class*=progress]").length`), "the visitor sees a bar").toBeGreaterThan(0); expect(v.words.filter(x => /^(start|finish)$/i.test(x))).toEqual([]);
  }));
});
