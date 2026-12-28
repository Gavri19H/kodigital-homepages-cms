// T129.2 rows 1 to 5: Add, forms and lists, and the two refusals at their boxes. What the eleven rules measure stands in part 5.
import { describe, expect, it } from "vitest";
import { C, LINES, LONG, NINE, add, clean, controls, hit, inWorld, isOpen, js, message, opened, press, proven, rowsOf, set, store, unfold, until, valueOf, type Obj } from "./helpers/dyn-t129-page";
import type { Page } from "playwright";

const ALL = ["Pine", "Fern", "Moss", "Adler", "Lime", "Loom", "Oak", "Rose", "Post"], CLOSED = `[!T129.box() && "nothing is open"].filter(Boolean)`;
const newPost = async (page: Page, address: string) => { await add(page, "Web address"); await set(page, /^name$/i, "Post"); await set(page, /^address$/i, address); };
const addHeader = async (page: Page, name: string, value: string) => { await unfold(page); await press(page, "+ Add header", {}, "T129.box()").catch(() => hit(page, `T129.pressable(/^\\+? ?(add )?header$/i, T129.box())[0]`, "Add header")); await set(page, /^header name$/i, name); if ((await controls(page)).some(c => /value source|^source$/i.test(c.name))) await set(page, /value source|^source$/i, "Plain value"); await set(page, /^(header )?value$/i, value); };
/** Every form in its first state and unfolded: names of 1 to 3 words, bars and lists where they belong, whole rings. */
const formFaults = (page: Page, where: string) => js<string[]>(page, `(() => { const out = [], root = ${where}; if (!root) return ["nothing is open"]; for (const c of T129.controls(root)) {
  const n = c.name.split(/\\s+/).filter(w => /[\\p{L}\\p{N}]/u.test(w)).length; if (n < 1 || n > 3) out.push("the name of a " + c.kind + " has " + n + " words: " + c.name);
  const fixed = !/offer|event|connection|quote|funnel/i.test(c.name); if (c.kind === "bar" && (c.options.length < 2 || c.options.length > 5)) out.push("a bar of " + c.options.length + ": " + c.name);
  if (c.kind === "bar" && new Set([...c.e.children].filter(T129.seen).map(e => Math.round(e.getBoundingClientRect().top))).size > 1) out.push("a bar in two rows: " + c.name);
  if (c.kind === "list" && fixed && c.options.length >= 2 && c.options.length <= 5) { const k = document.createElement("canvas").getContext("2d"); k.font = "600 10.5px Inter"; const wide = c.options.reduce((s, o) => s + k.measureText(o).width + 18, 6); if (wide <= c.e.getBoundingClientRect().width) out.push("a list of " + c.options.length + " that fits as a bar: " + c.name + " " + c.options.join("/")); }
  if (c.kind === "list" && !c.value) out.push("a list opens blank: " + c.name);
  if (c.kind === "switch") { const r = c.e.getBoundingClientRect(), t = [...root.querySelectorAll("*")].filter(e => T129.seen(e) && T129.own(e) && T129.own(e) === c.name)[0]; if (Math.round(r.width) !== 26 || Math.round(r.height) !== 15) out.push("a switch of " + r.width + " x " + r.height); if (t && t.getBoundingClientRect().right > r.left + 1) out.push("the switch isn't right of its name: " + c.name); }
  } if (document.documentElement.scrollWidth > innerWidth + 1) out.push("the page scrolls sideways"); return [...new Set(out)]; })()`);
/** The ring of a focused control is whole: no parent that clips cuts it. */
const rings = async (page: Page) => { const out: string[] = [], n = await js<number>(page, "T129.controls(T129.box()).length");
  for (let i = 0; i < n; i++) { await page.keyboard.press("Shift"); const bad = await js<string>(page, `(() => { const c = T129.controls(T129.box())[${i}], e = c.kind === "bar" ? c.e.querySelector("button, [role=radio]") : c.e; e.focus(); const s = getComputedStyle(e), g = s.outlineStyle !== "none" ? parseFloat(s.outlineWidth) + Math.max(0, parseFloat(s.outlineOffset) || 0) : Math.max(0, ...(s.boxShadow.match(/0px 0px 0px (\\d+(\\.\\d+)?)px/g) || []).map(x => parseFloat(x.split(" ")[3])));
    const line = s.borderTopColor, r = e.getBoundingClientRect(); e.blur(); const calm = getComputedStyle(e).borderTopColor; if (!g && line === calm) return c.name + " shows no focus"; for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p), b = p.getBoundingClientRect(); if (o.overflowX !== "visible" && (r.left - g < b.left - 0.5 || r.right + g > b.right + 0.5)) return "the ring of " + c.name + " is cut"; } return ""; })()`); if (bad) out.push(bad); }
  return out; };

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it("T129.2 row 1 Add: nine kinds, two tiles across, one hint line at most, no paragraph; Cancel adds nothing", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    const was = w.raw(); await hit(page, "T129.plus()", "+ Connection");
    const read = () => js<string[]>(page, `(() => { const P = T129.picker(); if (!P) return ["the nine kinds don't show"]; const out = [], T = ${JSON.stringify(NINE)}.map(k => T129.pressable(new RegExp("^" + k + "$"), P)[0]); T.forEach((t, i) => { if (!t) out.push(${JSON.stringify(NINE)}[i] + " isn't there in these words"); });
      const L = T.filter(Boolean).map(t => t.getBoundingClientRect()), rows = new Map(); for (const r of L) rows.set(Math.round(r.top), (rows.get(Math.round(r.top)) || 0) + 1); const n = [...rows.values()]; if (n.length !== 5 || n.some(x => x > 2)) out.push("tiles in rows of " + n.join(", "));
      if (Math.max(...L.map(r => r.width)) - Math.min(...L.map(r => r.width)) > 1.5) out.push("tiles of different width"); const W = T129.q("*", P).filter(e => T129.own(e) && !e.closest("button, a, [role=button], [role=menuitem], [role=option]") && T129.own(e).split(" ").length > 3); if (W.length > 1) out.push("more than one hint: " + W.map(T129.own).join(" / ")); return out; })()`);
    await proven("T129.2 row 1 " + width, read, "tiles in one column", () => js(page, `T129.pressable(/^Loops$/, T129.picker())[0].parentElement.style.setProperty("display", "block", "important")`));
    for (const kind of ["Web address", "Pixel"]) { if (!await js<boolean>(page, "!!T129.picker()")) { await page.keyboard.press("Escape"); } await page.reload({ waitUntil: "domcontentloaded" }); await until(page, () => js<boolean>(page, "!!T129.plus()"), Boolean, 9000); await add(page, kind);
      if (kind === "Pixel") { await set(page, /platform/i, "Custom"); for (const re of [/script/i, /pixel id/i, /global/i, /style/i, /init/i, /track/i]) expect((await controls(page)).filter(c => re.test(c.name)).length, `${re}: ${JSON.stringify(await controls(page))}`).toBe(1); }
      await press(page, "Cancel", {}, "T129.box()"); expect(await until(page, () => isOpen(page), x => !x)).toBe(false); }
    expect(w.raw(), "nothing is added").toBe(was); expect(w.writes).toEqual([]);
  }));
  for (const name of ALL) it(`T129.2 row 2 ${name}: approved controls, names of 1 to 3 words, whole rings, closed and unfolded`, { timeout: 60_000 }, () => inWorld(width, { have: ALL }, async (w, page) => {
    await opened(w, name); const first = await formFaults(page, "T129.box()"); await unfold(page);
    await proven(`T129.2 row 2 ${name} ${width}`, async () => [...new Set([...first, ...await formFaults(page, "T129.box()"), ...await rings(page)])], "a switch of 40 px and a name of five words", () => js(page, `T129.box().insertAdjacentHTML("beforeend", "<label><span>Send it only from here</span><input type='checkbox' role='switch' style='appearance:none;width:40px;height:20px'></label>")`));
  }));
  it("T129.2 row 2 a name of 60 letters: … in the closed row and the head, whole in the box and the title", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine", "Fern"], rename: { Pine: LONG } }, async (w, page) => {
    const side = "[document.documentElement.scrollWidth > innerWidth + 1 && 'the page scrolls sideways'].filter(Boolean)";
    const read = async () => { const r = (await rowsOf(page, w.names))[0]!, out = await js<string[]>(page, side); if (!r.times) return ["the row isn't there"]; if (r.dots !== "ellipsis") out.push("the closed row doesn't end in …"); if (width < 800 && !r.cut) out.push("the name isn't cut at 390"); if (r.title !== LONG) out.push("the title reads " + r.title); if (Math.abs(r.high - 29) /* T227.1 one-table */ > 2) out.push(`the row is ${r.high} px high`); if (!/(On|No key)$/.test(r.text)) out.push("the state is gone: " + r.text.slice(-20)); return out; };
    clean("T129.2 row 2 long name", await read()); await opened(w, LONG); expect(await valueOf(page, /^name$/i)).toBe(LONG); expect(await js<string[]>(page, side)).toEqual([]); await press(page, "Cancel", {}, "T129.box()");
    await proven("T129.2 row 2 long name " + width, read, "the name breaks into lines", () => js(page, `T129.named(${JSON.stringify(LONG)}).forEach(e => { e.style.setProperty("white-space", "normal", "important"); e.style.setProperty("word-break", "break-all", "important"); e.style.setProperty("text-overflow", "clip", "important"); })`));
  }));
  it("T129.2 row 3 (10) Address http://: the line at Address, its fold open, nothing over it, nothing stored, all kept", { timeout: 60_000 }, () => inWorld(width, {}, async (w, page) => {
    await newPost(page, "http://post.example/in"); await js(page, `T129.folds(T129.box()).filter(T129.isOpen).forEach(e => e.click())`); await store(page);
    const read = async () => [...await message(page, LINES.https), ...[await js<string>(page, `T129.beside(${JSON.stringify(LINES.https)}, "^address$")`)].filter(Boolean), ...await js<string[]>(page, `T129.over(${JSON.stringify(LINES.https)})`), ...await valueOf(page, /^address$/i) === "http://post.example/in" ? [] : ["what was typed is gone"], ...w.stored().connectors.length ? ["it is stored"] : []];
    await proven("T129.2 row 3 " + width, read, "the line far from its box", () => js(page, `(() => { const e = T129.lines(${JSON.stringify(LINES.https)})[0]; e.style.setProperty("position", "relative", "important"); e.style.setProperty("top", "300px", "important"); })()`));
    await set(page, /^address$/i, "https://post.example/in"); await store(page); await until(page, () => w.stored().connectors.length, n => n === 1); expect(w.stored().connectors[0]).toMatchObject({ name: "Post", web: { method: "POST", url: "https://post.example/in" } }); expect(await js<number>(page, `T129.lines(${JSON.stringify(LINES.https)}).length`), "the line goes").toBe(0);
  }));
  it("T129.2 row 4 (11) Header name with a space: the line at its box; row 5: Good-Name is stored with x", { timeout: 60_000 }, () => inWorld(width, {}, async (w, page) => {
    await newPost(page, "https://post.example/in"); await addHeader(page, "Bad Name", "x"); await js(page, `T129.folds(T129.box()).filter(T129.isOpen).forEach(e => e.click())`); await store(page);
    const read = async () => [...await message(page, LINES.header), ...[await js<string>(page, `T129.beside(${JSON.stringify(LINES.header)}, "^header name$")`)].filter(Boolean), ...await js<string[]>(page, `T129.over(${JSON.stringify(LINES.header)})`), ...w.stored().connectors.length ? ["it is stored"] : []];
    await proven("T129.2 row 4 " + width, read, "the line said twice", () => js(page, `(() => { const e = T129.lines(${JSON.stringify(LINES.header)})[0]; e.after(e.cloneNode(true)); })()`));
    await js(page, `T129.lines(${JSON.stringify(LINES.header)}).slice(1).forEach(e => e.remove())`); await set(page, /^header name$/i, "Good-Name"); await store(page); await until(page, () => w.stored().connectors.length, n => n === 1);
    const headers = () => JSON.stringify((w.stored().connectors as Obj[]).map(c => c.web.headers)); expect(headers()).toBe('[[{"name":"Good-Name","value":"x"}]]');
  }));
});
void [C, CLOSED];
