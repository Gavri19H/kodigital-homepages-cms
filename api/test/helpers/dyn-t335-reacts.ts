// T335.3. One walk for each part, on T308's own page: pick, read the canvas before Save, Save, visit, reload, drag.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resetVehicleStoreMemo } from "../../src/leadgen/vehicles/store";
import { saveSection } from "./dyn-look-section-save";
import { canvas, choose, frames, js, openEditor, phone, picsDir, quiet, readRow, reload, style, visit, world, N, type Ed, type One, type Tab, type World } from "./dyn-t308-page";

export type Width = 390 | 1280;
export interface Form { name: string; entry: string; look?: string; sizes: string[] }
const SML = ["Small", "Medium", "Large"];
export const FORMS: Form[] = [
  { name: "car-box", entry: "part-car", look: "dropdown", sizes: SML },
  { name: "car-answers", entry: "part-car", look: "buttons", sizes: SML },
  { name: "yes-no", entry: "part-yes-no", sizes: SML },
  { name: "tick-box", entry: "part-tick-box", sizes: SML },
  { name: "icon-list", entry: "part-iconlist", sizes: SML },
  { name: "sticky-bar", entry: "part-sticky", sizes: ["Small"] },
];
/** What the visitor sees get higher: the box, each answer, each button, else the part itself. */
const pieces = (f: Form) => f.name === "car-box" ? "input:not([type=hidden]),select" : f.name === "car-answers" ? "[data-lg-choice],select" : f.name === "yes-no" ? "[data-lg-choice]" : "";
export interface Seen { part: number; h: number[]; need: number[]; square: number }
const script = (f: Form, q: string, inCanvas: boolean, need: boolean) => `(()=>{
  const d=${inCanvas ? `document.querySelector("${phone}").contentDocument` : "document"},tall=e=>Math.round(e.getBoundingClientRect().height*100)/100,
    drawn=e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1;
  const el=[...d.querySelectorAll('[data-question-id="${q}"],[data-lg-dyn-id="${q}"]')].find(drawn);if(!el)throw Error("no part ${f.name}");
  const of=${N(pieces(f))}?[...el.querySelectorAll(${N(pieces(f) || "x")})].filter(drawn):[el];if(!of.length)throw Error("no piece of ${f.name} in "+el.innerHTML.slice(0,300));
  const tick=el.querySelector("[data-l2-tick]"),out={part:tall(el),h:of.map(tall),need:[],square:tick?tall(tick):0};
  if(${need})out.need=of.map(e=>{const was=e.getAttribute("style");for(const k of ["height","min-height"])e.style.setProperty(k,k==="height"?"auto":"0px","important");const n=tall(e);was===null?e.removeAttribute("style"):e.setAttribute("style",was);return n});
  return out})()`;
export const look = (p: Tab, f: Form, one: One, inCanvas: boolean, need = false) => js<Seen>(p, script(f, one.q, inCanvas, need));

const CARS = { snapshot: "2026-10-05", makes: [{ make_id: 441, name: "Chevrolet", slug: "chevrolet" }, { make_id: 448, name: "Toyota", slug: "toyota" }, { make_id: 474, name: "Honda", slug: "honda" }] };
export async function open(f: Form): Promise<{ w: World; one: One }> {
  const w = await world([f.entry]);
  try {
    const one = w.parts.get(f.entry); if (!one) throw Error("set-up " + N([...w.failed]));
    resetVehicleStoreMemo();
    if (f.name === "car-answers") { const media = w.s.env.MEDIA as any, get = media.get.bind(media), files: Record<string, unknown> = { "vehicles/live.json": { snapshot: CARS.snapshot }, [`vehicles/${CARS.snapshot}/makes.json`]: CARS };
      media.get = async (key: string, ...more: unknown[]) => files[key] ? { httpEtag: '"made-up"', body: N(files[key]), text: async () => N(files[key]) } : get(key, ...more); }
    if (f.look) await change(w, one, c => { c.props.dyn.choice_look.car_look = f.look; });
    return { w, one };
  } catch (e) { await w.close(); throw e; }
}
export async function change(w: World, one: One, put: (part: any) => void) {
  const content = (await w.s.send("GET", "/sections/" + one.id)).content_json;
  put(content.components.find((x: any) => x.question_id === one.q)); await w.s.send("PATCH", "/sections/" + one.id, { content_json: content });
}
export const stored = async (w: World, one: One) => (await w.s.send("GET", "/sections/" + one.id)).content_json.components.find((x: any) => x.question_id === one.q);

export interface Step { size: string; canvas: Record<Width, Seen>; page: Record<Width, Seen>; again?: Record<Width, Seen>; picked?: string; rowWidth: string }
export interface Walk { steps: Step[]; drag?: Step & { before: Seen; during: Seen }; errors: string[] }
const both = async (p: Ed, f: Form, one: One) => { const out = {} as Record<Width, Seen>;
  for (const [mode, width] of [["Phone", 390], ["Desktop", 1280]] as const) { await canvas(p, one, mode); out[width] = await look(p, f, one, true); } return out; };
const visits = async (v: Record<Width, Tab>, f: Form, one: One) => { const out = {} as Record<Width, Seen>;
  await Promise.all(([390, 1280] as const).map(async width => { await visit(v[width], one, width); out[width] = await look(v[width], f, one, false, true); })); return out; };

async function run(f: Form): Promise<Walk> {
  const it: Walk = { steps: [], errors: [] }, { w, one } = await open(f); let at = "open";
  try {
    const p = await openEditor(w.s, one, 1280), v = { 390: await w.s.open(390, 844), 1280: await w.s.open(1280, 900) } as Record<Width, Tab>; await style(p, one.q);
    const rowWidth = async () => (await readRow(p, "w")).picked;
    for (const size of f.sizes) { at = "pick " + size;
      if ((await readRow(p, "h")).picked === size) await choose(p, "h", "Auto");
      await choose(p, "h", size); const drawn = await both(p, f, one); at = "save " + size; await saveSection(p);
      const page = await visits(v, f, one); await style(p, one.q);
      it.steps.push({ size, canvas: drawn, page, rowWidth: await rowWidth() }); }
    const last = it.steps.at(-1)!; at = "reload " + last.size; await reload(p); await style(p, one.q);
    last.picked = (await readRow(p, "h")).picked; last.again = await both(p, f, one);
    await pictures(p, v, f, one);
    if (f.name === "yes-no") await plant(v, f, one);
    at = "drag"; await canvas(p, one, "Phone"); const before = await look(p, f, one, true);
    await choose(p, "h", "Custom"); await quiet(p); await js(p, "void(window.t308Previous=undefined)"); // Custom alone redraws nothing
    const edge = p.frameLocator(phone).locator("[data-m04-height-handle]").filter({ visible: true }).first(); await edge.scrollIntoViewIfNeeded();
    const box = await edge.boundingBox(); if (!box) throw Error("no free edge");
    const x = box.x + box.width / 2, y = box.y + box.height / 2, way = f.name === "sticky-bar" ? -1 : 1;
    await p.mouse.move(x, y); await p.mouse.down(); let during: Seen;
    try { await p.mouse.move(x, y + way * 60, { steps: 6 }); await frames(p); during = await look(p, f, one, true); } finally { await p.mouse.up(); }
    await quiet(p); const drawn = await both(p, f, one); at = "save the drag"; await saveSection(p);
    const page = await visits(v, f, one); await reload(p); await style(p, one.q);
    it.drag = { size: "Custom", before, during, canvas: drawn, page, picked: (await readRow(p, "h")).picked, again: await both(p, f, one), rowWidth: await rowWidth() };
  } catch (e) { it.errors.push(at + ": " + String(e).slice(0, 400)); } finally { await w.close(); }
  console.log("T335.3 " + f.name + " " + N(it)); return it;
}
const walks = new Map<string, Promise<Walk>>();
/** The first `it` that asks walks the part; the next ones read the same walk. */
export const walk = (f: Form) => { if (!walks.has(f.name)) walks.set(f.name, run(f)); return walks.get(f.name)!; };

const differ = (a: Seen, b: Seen) => a.h.length === b.h.length && a.h.every((n, i) => n > 0 && Math.abs(n - b.h[i]!) <= 1) ? "" : `${N(a.h)} and ${N(b.h)}`;
/** Each larger size higher wherever it is above what the content needs, Large above Small in any case. */
export function rises(seen: { size: string; at: Seen }[]): string {
  for (let i = 0; i < seen[0]!.at.h.length; i++) { const h = seen.map(s => s.at.h[i]!), said = seen.map((s, k) => s.size + " " + h[k]).join(", ");
    for (let k = 1; k < h.length; k++) { const need = seen[k]!.at.need[i] ?? 0;
      if (h[k]! < h[k - 1]! - 0.5 || h[k]! > need + 1 && h[k]! <= h[k - 1]! + 1) return `piece ${i + 1}: ${seen[k]!.size} is not higher than ${seen[k - 1]!.size}: ${said}`; }
    if (h.at(-1)! <= h[0]! + 1) return `piece ${i + 1}: no change: ${said}`; }
  return ""; }
const whole = (it: Walk, ok: unknown) => ok ? "" : it.errors.join(" / ") || "the walk did not get there";
export function line1(it: Walk, width: Width): string[] {
  const all = it.steps.length === 3; if (!all) return [whole(it, false)];
  return [rises(it.steps.map(s => ({ size: s.size, at: s.page[width] }))), ...it.steps.map(s => { const d = differ(s.canvas[width], s.page[width]); return d && `${s.size}: canvas before Save and visitor's page differ: ${d}`; })].filter(Boolean); }
export function line2(it: Walk, width: Width): string[] {
  if (it.steps.length !== 3) return [whole(it, false)]; const out: string[] = [];
  for (const where of ["canvas", "page"] as const) { const h = it.steps.map(s => s[where][width].h[0]!); if (h.some((n, i) => i && n < h[i - 1]! - 0.5)) out.push(`${where}: a larger size is lower: ${N(h)}`); }
  if (new Set(it.steps.map(s => s.rowWidth)).size !== 1) out.push("Row width changed " + N(it.steps.map(s => s.rowWidth))); return out; }
export function line3(it: Walk, width: Width): string[] {
  const d = it.drag; if (!d) return [whole(it, false)]; const out: string[] = [], b = d.before.h[0]!;
  if (d.during.h.some((n, i) => n <= d.before.h[i]! + 1)) out.push(`not higher while dragging: ${N(d.before.h)} then ${N(d.during.h)}`);
  if (d.page[width].h[0]! <= b + 1) out.push(`visitor's page not higher after Save: ${b} then ${N(d.page[width].h)}`);
  const x = differ(d.canvas[width], d.page[width]); if (x) out.push("canvas and visitor's page differ after Save: " + x);
  if (width === 390) { const y = differ(d.during, d.page[390]); if (y) out.push("the dragged height was not kept: " + y); } return out; }
export function line4(it: Walk, width: Width): string[] { const out: string[] = [];
  for (const s of [it.steps.at(-1), it.drag]) { if (!s?.again) { out.push(whole(it, false)); continue; }
    if (s.picked !== s.size) out.push(`${s.size} picked, after the reload ${s.picked}`);
    const c = differ(s.canvas[width], s.again[width]), v = differ(s.again[width], s.page[width]);
    if (c) out.push(`${s.size}: the canvas is drawn differently after the reload: ${c}`); if (v) out.push(`${s.size}: after the reload the canvas is not the visitor's page: ${v}`); } return out; }

async function pictures(p: Ed, v: Record<Width, Tab>, f: Form, one: One) { const dir = picsDir(); if (!dir || !["yes-no", "tick-box"].includes(f.name)) return;
  for (const [mode, width] of [["Phone", 390], ["Desktop", 1280]] as const) { await canvas(p, one, mode);
    await p.locator(phone).screenshot({ path: `${dir}/T335-3-${f.name}-large-canvas-${width}.png` }); await v[width].screenshot({ path: `${dir}/T335-3-${f.name}-large-visitor-${width}.png` }); } }
/** Three heights put into the visitor's own page must read right; the same with ‘Large’ left at ‘Medium’ must read wrong. */
async function plant(v: Record<Width, Tab>, f: Form, one: One) { const lines: string[] = [];
  for (const width of [390, 1280] as const) { const read = async (large: number) => { const seen: { size: string; at: Seen }[] = [];
      for (const [size, px] of [["Small", 60], ["Medium", 76], ["Large", large]] as const) {
        const tag = await v[width].addStyleTag({ content: `[data-question-id="${one.q}"] [data-lg-choice]{min-height:${px}px!important;height:${px}px!important;transition:none!important}` });
        seen.push({ size, at: await look(v[width], f, one, false) }); await tag.evaluate((e: any) => e.remove()); } return rises(seen); };
    const good = await read(92), bad = await read(76); if (good || !bad) throw Error("planted fault at " + width + ": right heights say " + N(good) + ", the fault says " + N(bad));
    lines.push(`T335.3 line 1 yes-no ${width} | both buttons on Large left as high as on Medium | red: ${bad}`); }
  const dir = picsDir(); if (dir) writeFileSync(dir + "/BROKEN-3.md", lines.join("\n") + "\n"); }

/* ---------- leave alone ---------- */
const START = new URL("../fixtures/dyn-t335-3-start.json", import.meta.url);
/** Compares with what the start version drew; T335_RECORD=1 writes it (only ever on the start version). */
export function asAtStart(key: string, now: unknown): string {
  const all = existsSync(START) ? JSON.parse(readFileSync(START, "utf8")) as Record<string, unknown> : {};
  if (process.env.T335_RECORD) { all[key] = now; writeFileSync(START, JSON.stringify(all, null, 1) + "\n"); return ""; }
  return N(all[key]) === N(now) ? "" : `${key}: at the start ${N(all[key])}, now ${N(now)}`; }
async function before(f: Form): Promise<string[]> {
  const { w, one } = await open(f), out: string[] = [];
  try { for (const height of ["small", "large", { custom_px: 120 }]) {
      await change(w, one, c => { c.design_overrides = { ...c.design_overrides, size: { ...c.design_overrides?.size, height } }; });
      const kept = N(await stored(w, one));
      await Promise.all(([390, 1280] as const).map(async width => { const v = await w.s.open(width, 844); await visit(v, one, width);
        const { h, part, square } = await look(v, f, one, false), html = await js<string>(v, `fetch(location.href).then(r=>r.text()).then(t=>{const e=new DOMParser().parseFromString(t,"text/html").querySelector('[data-question-id="${one.q}"]');if(!e)throw Error("not in the page's HTML");return e.outerHTML})`);
        const now: Record<string, unknown> = { part, h, square, html: createHash("sha256").update(html.replace(/lg[a-z]+_[0-9A-Z]{26}/g, "ID")).digest("hex").slice(0, 24) };
        if (width === 390 && height === "large" && !["icon-list", "sticky-bar"].includes(f.name)) now.sent = await answer(v, f, one);
        out.push(asAtStart(`${f.name} ${N(height)} ${width}`, now)); await v.context().close(); }));
      if (N(await stored(w, one)) !== kept) out.push("a visit changed what is stored"); } }
  finally { await w.close(); } return out.filter(Boolean); }
/** Answers the question and presses on; what the page sends for it. */
async function answer(v: Tab, f: Form, one: One): Promise<string[]> {
  const at = v.locator(`[data-question-id="${one.q}"]`).filter({ visible: true }).first(), n = v.sent.length, field = await at.getAttribute("data-lg-field");
  if (f.name === "car-box") await at.locator("input").first().fill("Toyota");
  else if (f.name === "tick-box") await at.locator("[data-l2-tick]").first().check({ force: true });
  else { const b = at.locator("[data-lg-choice]").filter({ visible: true }).first(); if (await b.count()) await b.click(); else await at.locator("select").first().selectOption({ index: 1 }); }
  await v.waitForTimeout(300); const on = v.locator("[data-lg-continue],[data-lg-next],.lg-btn-primary,[data-component-type=ContinueButton] button").filter({ visible: true }).first();
  if (await on.count()) await on.click({ timeout: 2000 }).catch(() => {}); await v.waitForTimeout(700);
  const said = v.sent.slice(n).map(r => r.body.replaceAll("\\\"", "\"")).join("\n");
  return [...new Set([...said.matchAll(new RegExp(`[^{,]{0,40}"?${field}"?[^}]{0,160}`, "g"))].map(m => m[0].replace(/,"event_id".*$/, "")))].sort()
    // Typed words are told a moment later ("answer_change"); the start recording ended before that, so whether it is caught is chance.
    .filter(m => !(f.name === "car-box" && /"event_type":"answer_change"/.test(m))); }
/** While recording, Yes / No is read again on a second set-up of its own: the fixture must hold there too. */
export async function leaveAlone(f: Form): Promise<string[]> {
  const out = await before(f), record = process.env.T335_RECORD; if (!record || f.name !== "yes-no") return out;
  delete process.env.T335_RECORD; try { return [...out, ...await before(f)]; } finally { process.env.T335_RECORD = record; } }
