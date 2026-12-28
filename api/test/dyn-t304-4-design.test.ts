// T304: what stays as it was, the design of the six rows, and the planted faults.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { faults, judged, plant, rings, sizeIsTrue, standHere } from "./helpers/dyn-t304-design";
import { dot } from "./helpers/dyn-t304-pieces";
import { canvas, drawn, inWorld, js, KINDS, one, openText, pick, place, reload, row, save, says, SIX, SLOW, stored, text, type, wait, WIDTHS, WORDS, type Given, type Kind, type World } from "./helpers/dyn-t304-rows";
import type { Page } from "./helpers/t39-stage";

const ALL: Given = { old: { size_px: 37, weight: "bold", font: "system_sans", line_height_pct: 150 }, look: { "text.weight": 300, "text.weight@desktop": 900, "text.size@desktop": 41, "text.font@desktop": "Roboto", "size.max_width": 260 }, size: { width: "m", height: "small" } };
const SET: Given = { old: { size: "large", weight: "bold", font: "system_sans" }, look: { "text.size": 20, "text.weight": 300, "text.line_height": "1.8x" }, size: { width: "m" } };
const LIKE = { Role: "The same text with nothing set", Small: "The same text stored as small", Medium: "The same text stored as medium", Large: "The same text stored as large" };
const NEIGHBOURS = Object.entries(LIKE).map(([word, words]) => text("p_" + word.toLowerCase(), words, word === "Role" ? {} : { old: { size: word.toLowerCase() } }));
const OTHERS = ["Row width", "Element width", "Element height"];
const show = (p: Page) => js(p, `(() => { T304.named("Size")[0].scrollIntoView({ block: "start" }); if (innerWidth < 900) scrollBy(0, -110); else T304.side().scrollTop = 0; })()`);
async function openAll(p: Page) { for (let i = 0; i < 12; i++) { const id = await js<string>(p, `(e => e ? T304.tag(e) : "")(T304.heads().find(e => !(e.getAttribute("aria-expanded") === "true" || e.closest("details")?.open) && !e.matches("[aria-haspopup]")))`); if (!id) return; await p.locator(`[data-t304-at="${id}"]`).click(); await p.waitForTimeout(120); } }
/** Every setting of the open tab with its choices, as a person reads them. */
async function readAll(p: Page) { const names = await js<string[]>(p, `[...new Set(T304.names().map(T304.own))]`), out: Record<string, string> = {}; for (const n of names) { const r = await row(p, n); out[n] = `${says(r)} | ${r.choices.join(" / ")}`; } return out; }
async function drag(w: World, dx: number, dy: number) { const p = w.page; await row(p, "Size");
  const at = await wait(() => js<{ x: number; y: number } | null>(p, "T304.handle()"), Boolean); if (!at) throw new Error("the picked text has no edge to drag");
  await p.mouse.move(at.x, at.y); await p.waitForTimeout(200); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(at.x + dx * i / 6, at.y + dy * i / 6); await p.mouse.up(); await p.waitForTimeout(500); }

for (const width of WIDTHS) {
  it(`T304 leave alone at ${width}: a text nobody changed is stored byte for byte as before, looking asks for no Save`, SLOW, () => inWorld(width, ALL, [text("p_other", "Another text")], async (w, p) => {
    const before = JSON.stringify(w.part()); expect((await drawn(p)).size, "the older px size is drawn").toBe(37);
    await openAll(p); for (const name of SIX) { await place(p, name, "computer"); await place(p, name, "phone"); } await canvas(p, "Desktop"); const desk = await wait(() => drawn(p), d => d.size === 41); expect([desk.size, desk.weight], "the computer's own").toEqual([41, 900]); await canvas(p, "Phone"); expect((await wait(() => drawn(p), d => d.size === 37)).weight, "the phone's own").toBe(300);
    for (const tab of ["Content", "Animation", "Show when", "Style"]) await openText(w, "p_text", tab); await openText(w, "p_other"); await openText(w);
    expect(await dot(p, false)).toBe(""); expect(w.wire.asked).toEqual([]); await p.locator("#lg-section-name").fill("Lake"); expect(await save(w)).toBe(200); expect(JSON.stringify(w.part())).toBe(before);
  }));
  it(`T304 at ${width}: an older px size stands in the box, the computer's values stand beside the phone's`, SLOW, () => inWorld(width, ALL, [], async (w, p) => {
    const saw: unknown[] = []; for (const name of ["Size", "Weight", "Font", "Maximum width"]) { const a = await row(p, name); await place(p, name, "computer"); const b = await row(p, name); await place(p, name, "phone"); saw.push([name, one(a), says(a), one(b), says(b)]); }
    expect(saw.slice(0, 3)).toEqual([["Size", "", "px 37", "", "px 41"], ["Weight", "", "Light", "", "Black"], ["Font", "", "System sans", "", "Roboto"]]); expect((saw[3] as string[]).slice(0, 4)).toEqual(["Maximum width", "", "px 260", ""]);
    await place(p, "Size", "computer"); await pick(p, "Size", "px"); await type(p, "Size", "44"); expect(await save(w)).toBe(200); expect(stored(w.part(), "Size")).toEqual({ old: 37, look: null, computer: 44 });
  }));
  it(`T304 at ${width}: all four kinds have one control in each of the six rows`, SLOW, () => { const kinds = Object.keys(KINDS) as Kind[]; return inWorld(width, SET, kinds.map(kind => text("p_" + kind.toLowerCase(), `A ${kind} for this page`, { kind })), async (w, p) => {
    const saw: string[] = []; for (const kind of kinds) { await openText(w, "p_" + kind.toLowerCase()); for (const name of SIX) { const no = one(await row(p, name)); if (no) saw.push(`${kind}, ${name}: ${no}`); }
      await pick(p, "Weight", "Black"); expect((await wait(() => drawn(p, `A ${kind} for this page`), d => d.weight === 900)).weight, kind).toBe(900); }
    expect(saw).toEqual([]); }); });
  it(`T304 leave alone at ${width}: the rows beside them, the Button and another element read as before`, SLOW, () => inWorld(width, {}, [], async (w, p) => {
    await openAll(p); const all = await readAll(p); process.stdout.write(`T304 READS | ${width} | text | ${JSON.stringify(all)}\n`); for (const name of SIX) delete all[name]; for (const name of OTHERS) expect(BEFORE[name], name + " was read on the version before").toBeTruthy(); expect(all).toEqual(BEFORE);
    await openText(w, "p_go"); await openAll(p); const button = await readAll(p); process.stdout.write(`T304 READS | ${width} | button | ${JSON.stringify(button)}\n`); expect(button).toEqual(BUTTON);
  }));
  it(`T304 leave alone at ${width}: dragging the edge of a text still sets its size`, SLOW, () => inWorld(width, {}, [], async (w, p) => {
    const tall = (await drawn(p)).height; await drag(w, 0, 60); expect(await dot(p, true)).toBe(""); expect(await save(w)).toBe(200); process.stdout.write(`T304 DRAGGED | ${width} | ${JSON.stringify(w.part())}\n`);
    expect(stored(w.part(), "Minimum height").old).not.toBeNull(); expect((await drawn(p)).height).toBeGreaterThan(tall + 20);
  }));
  it(`T304 at ${width}: a dragged size shows as its number`, SLOW, () => inWorld(width, {}, [], async (w, p) => {
    await drag(w, 0, 60); await openText(w); const h = await row(p, "Minimum height"), d = await drawn(p); expect(one(h)).toBe(""); expect(h.picked).toBe("px"); expect(Math.abs(Number(h.box) - d.height), `the box says ${h.box}, drawn ${d.height}`).toBeLessThanOrEqual(1.5);
    expect(await save(w)).toBe(200); await reload(w); expect(says(await row(p, "Minimum height"))).toBe(says(h));
  }));
  it(`T304 design at ${width}: the six rows, nothing set and set, refused, for the computer`, SLOW, () => inWorld(width, {}, [text("p_set", "This text has values of its own", SET)], async (w, p) => {
    const saw: string[] = []; saw.push(...await faults(p), ...await judged(p, "nothing set")); await show(p); await picture(p, "panel-text"); const named: string[] = []; for (const name of SIX) { const r = await row(p, name); named.push(...r.spoken.filter(s => !s.includes(name)).map(s => `${name} is read aloud as ‘${s}’`)); if (new Set(r.spoken).size !== r.spoken.length) named.push(`${name}: one name twice aloud: ${r.spoken.join(", ")}`); }
    expect(await rings(p), "rows reached by Tab").toEqual([...SIX]);
    await openText(w, "p_set"); saw.push(...await faults(p), ...await judged(p, "set")); await show(p); await picture(p, "panel-text-set");
    for (const name of SIX) await place(p, name, "computer"); saw.push(...await faults(p)); await show(p); await picture(p, "states/state-computer"); for (const name of SIX) await place(p, name, "phone");
    await pick(p, "Size", "px"); await type(p, "Size", "5"); await p.locator("#lg-section-save").click(); await p.waitForTimeout(1200); const r = await row(p, "Size"); await show(p); await picture(p, "states/state-refused"); if (!r.refused) saw.push("no red words under ‘Size’ after 5 px"); saw.push(...await faults(p, ["Size"]), ...(await judged(p, "refused")).filter(s => s.startsWith("Size")));
    expect([...new Set(saw), ...named]).toEqual([]);
  }));
}
it("T304 planted at 1280 and 390: every rule's fault is seen by the row's own reader", SLOW, async () => {
  const el = (id: string) => `document.querySelector('[data-t304-at="${id}"]')`, saw: string[] = [], out = (s: string) => { if (s) saw.push(s); }, off = `document.querySelectorAll("[data-t304-plant]").forEach(e => e.remove())`;
  const put = (e: string, css: string) => `(e => { e.dataset.t304Old = e.getAttribute("style") ?? ""; e.style.cssText += ${JSON.stringify(css)}; })(${e})`, back = (e: string) => `(e => { e.dataset.t304Old ? e.setAttribute("style", e.dataset.t304Old) : e.removeAttribute("style"); delete e.dataset.t304Old; })(${e})`;
  const segment = async (p: Page, word: string) => el(await js<string>(p, `T304.segmentOf("Size", ${JSON.stringify(word)})`));
  await inWorld(1280, {}, NEIGHBOURS, async (w, p) => {
    const all = () => faults(p); await pick(p, "Size", "Small"); const bar = el((await row(p, "Size")).all.find(c => c.kind === "bar")!.id), medium = await segment(p, "Medium"), NAVY = "color:rgb(255,255,255)!important;background:rgb(27,58,92)!important;", PALE = "color:rgb(107,116,134)!important;background:rgb(255,255,255)!important;";
    out(await plant(p, "One place", "a second control in the row Size", all, `(e => { const c = e.cloneNode(true); c.setAttribute("data-t304-plant", ""); c.removeAttribute("id"); for (const x of [c, ...c.querySelectorAll("*")]) x.removeAttribute("data-t304-at"); e.after(c); })(${bar})`, off));
    out(await plant(p, "Controls", "two choices marked in the bar Size", all, put(medium, NAVY), back(medium)));
    out(await plant(p, "Minimal", "the box in sight while a word is picked", all, `(e => { const c = document.createElement("input"); c.type = "number"; c.value = "20"; c.style.cssText = "display:block;width:55px;height:22px"; c.setAttribute("data-t304-plant", ""); e.after(c); })(${bar})`, off));
    out(await plant(p, "Layout", "the row Weight 40 px off", all, `T304.mark("Weight"); ${put(`document.querySelector('[data-t304-row="Weight"]')`, "position:relative;left:40px;")}`, back(`document.querySelector('[data-t304-row="Weight"]')`)));
    out(await plant(p, "Look", "13 px words in the bar Size", all, put(medium, "font-size:13px!important;"), back(medium)));
    out(await plant(p, "Words", "a name of five words", all, `(e => { e.setAttribute("data-t304-name", ""); const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()); n.data = n.data.replace("Size", "Size of all the letters"); })(T304.named("Size")[0])`, `(e => { const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()); n.data = n.data.replace("Size of all the letters", "Size"); e.removeAttribute("data-t304-name"); })(document.querySelector("[data-t304-name]"))`));
    await js(p, "T304.leaf(" + JSON.stringify(WORDS) + ")[0].setAttribute('data-t304-drawn', '')"); const letters = `T304.leaf(${JSON.stringify(WORDS)})[0]`;
    out(await plant(p, "Canvas", "the drawn text doesn't follow ‘Small’", () => sizeIsTrue(p, "Canvas", LIKE), put(letters, "font-size:33px!important;"), back(letters)));
    await pick(p, "Size", "px"); await type(p, "Size", "20"); const m2 = await segment(p, "Medium"), px = await segment(p, "px"), box = el((await row(p, "Size")).all.find(c => c.kind === "box")!.id);
    out(await plant(p, "Clear", "the control says Medium while 20 px is drawn", () => sizeIsTrue(p, "Clear", LIKE), `${put(m2, NAVY)}; ${put(px, PALE)}; ${put(box, "display:none!important;")}`, `${back(m2)}; ${back(px)}; ${back(box)}`));
    await js(p, `window.__row = (T304.mark("Weight"), document.querySelector('[data-t304-row="Weight"]').cloneNode(true)); window.__row.setAttribute("data-t304-plant", "")`);
    for (const tab of ["Animation", "Show when", "Content"]) { await openText(w, "p_text", tab); const here = await standHere(p, tab); if (here.length) saw.push(...here); }
    out(await plant(p, "Side panel", "the row Weight stands in the tab Content", () => standHere(p, "Content"), `(T304.names()[0].parentElement).before(window.__row)`, off));
  });
  await inWorld(390, {}, [], async (_w, p) => { await row(p, "Size"); const medium = await segment(p, "Medium"); out(await plant(p, "Phone and computer", "the word ‘Medium’ is cut", () => faults(p), put(medium, "max-width:24px!important;min-width:0!important;padding:0!important;overflow:hidden!important;white-space:nowrap!important;"), back(medium))); });
  expect(saw).toEqual([]);
});
/** Read on the version before this batch. */
const BEFORE: Record<string, string> = {"Different here": " | ", "Alignment": "Inherit | Left / Centre / Right / Justify / Inherit", "Text colour": " | ", "Row width": "Auto | Auto / Small / Medium / Large / Full", "Letter case": "Not set | Not set / None / Upper / Lower / Title", "Italic": "Not set | Not set / Yes / No", "Text decoration": "Not set | Not set / None / Underline / Strike", "Text smoothing": "Not set | Not set / Auto / Thin", "Balance lines": "Not set | Not set / Yes / No", "Scale": " | ", "Element width": "Not set | Not set / px / % / Auto / Fill / Fit", "Element height": "Not set | Not set / px / Auto / Extra small / Small / Medium / Large / Extra large / Xxl", "Size includes": "Not set | Not set / Content / Border", "Starting width": " | ", "Background": "None | None / Soft box in a theme colour", "Fill type": "Not set | Not set / Solid / Gradient", "Fill colour": " | ", "Second fill colour": " | ", "Gradient angle": " | ", "Overlay colour": " | ", "Overlay direction": "Not set | Not set / Top / Bottom / Left / Right / None", "All corners": "Box | Pill / Box", "Top-left corner": " | ", "Top-right corner": " | ", "Bottom-right corner": " | ", "Bottom-left corner": " | ", "Border width": " | ", "Border colour": " | ", "Border style": "Not set | Not set / Solid / Dashed / Dotted / None", "Border sides": "Not set | Not set / All / Top / Bottom", "Theme shadow": "Not set | Not set / Small / Medium / Large / Extra large", "Horizontal offset": " | ", "Vertical offset": " | ", "Shadow blur": " | ", "Shadow spread": " | ", "Shadow colour": " | ", "Top padding": " | ", "Right padding": " | ", "Bottom padding": " | ", "Left padding": " | ", "Letter spacing": "Not set | Not set / px / × page text / × text", "Vertical space": "Section gap | None / Extra small / Small / Medium / Large / Extra large / Section gap", "Space above": "Not set | Not set / px / Extra small / Small / Medium / Large / Extra large / Xxl / -xs / -sm / -md / -lg / -xl / -xxl", "Space below": " | ", "Left space": " | ", "Right space": " | ", "Space between items": "Not set | Not set / px / Extra small / Small / Medium / Large / Extra large / Xxl", "Page": " | ", "Column": " | ", "Header row": " | ", "Progress row": " | ", "Progress track": " | ", "Progress fill": " | ", "Progress label": " | ", "Pinned bar": " | ", "Popup": " | ", "Footer row": " | ", "Frame background": " | ", "Back button": " | ", "Headline": " | ", "Sub line": " | ", "Body text": " | ", "Helper text": " | ", "Legal text": " | ", "Highlight": " | ", "Big number": " | ", "Field label": " | ", "Error text": " | ", "Chart label": " | ", "Chart drawing": " | ", "Answer list": " | ", "Answer card": " | ", "Answer text": " | ", "Answer picture": " | ", "Answer tick": " | ", "Chip": " | ", "Button": " | ", "Button text": " | ", "Input": " | ", "Unit switch": " | ", "Slider": " | ", "Slider fill": " | ", "Slider handle": " | ", "Info card": " | ", "Info card text": " | ", "Group box": " | ", "Review card": " | ", "Review text": " | ", "Picture": " | ", "Divider": " | ", "Slot": " | ", "Link": " | ", "List icon": " | "};
const BUTTON: Record<string, string> = {};
