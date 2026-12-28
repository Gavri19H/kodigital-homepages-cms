// T335.1 and T335.4. Short steps on top of the T308 page; its functions are used as they are.
import { appendFileSync } from "node:fs";
import { byName, dot, line } from "./dyn-t308-pieces";
import { choose as pick, dragBox, frames, js, measure, N, openEditor, panel, phone, readRow, reload, style, visit, world,
  type Box, type Ed, type Obj, type One, type Tab, type World } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
import { API } from "./t39-stage";

export type Width = 390 | 1280;
export const mode = (w: Width) => w === 390 ? "Phone" as const : "Desktop" as const;
export const steps = ["Small", "Medium", "Large"];
/** The steps after the one that is picked now, that one, and 'Auto' last. */
export const order = (picked: string) => [...steps.filter(x => x !== picked), ...steps.filter(x => x === picked), "Auto"];
export const near = (a: number, b: number) => a > 0 && b > 0 && Math.abs(a - b) <= 1;

/** One world for each part, made when the first row asks for it; every row starts from the same stored section. */
const made = new Map<string, Promise<World>>(), first = new Map<string, Obj>();
export async function part(entry: string) {
  if (!made.has(entry)) made.set(entry, world([entry]));
  const w = await made.get(entry)!, one = w.parts.get(entry);
  if (!one) throw Error("no part " + entry + ": " + w.failed.get(entry));
  const now = await stored(w, one);
  if (!first.has(entry)) first.set(entry, now); else if (N(now) !== N(first.get(entry))) await put(w, one, first.get(entry)!);
  return { w, one };
}
export async function closeAll() { for (const w of made.values()) await w.then(x => x.close(), () => {}); made.clear(); first.clear(); }
export async function stored(w: World, one: One): Promise<Obj> {
  const s = await w.s.send("GET", "/sections/" + one.id);
  return { content_json: s.content_json, dyn: s.dyn, design_overrides_json: s.design_overrides_json };
}
export const put = (w: World, one: One, was: Obj) => w.s.send("PATCH", "/sections/" + one.id, { content_json: was.content_json, dyn: was.dyn });
export const mine = (one: One) => (m: string, path: string) => m === "PATCH" && path === API + "/sections/" + one.id;

const styleName = (one: One) => one.entry === "part-create-account" ? one.entry : one.q;
export async function toStyle(p: Ed, one: One) {
  if (one.entry === "part-create-account" || !await p.locator(panel + ' [data-insp-tab-btn="Style"][aria-selected=true]').filter({ visible: true }).first().isVisible()) await style(p, styleName(one));
}
export async function open(w: World, one: One, width: Width = 1280, before?: (p: Ed) => Promise<void>) {
  const p = await openEditor(w.s, one, width, before); await style(p, styleName(one)); return p;
}
/** Only requests that start with this pick are waited for: others can stay open for good. */
export async function choose(p: Ed, axis: "h" | "w", name: string) { p.busy.clear(); await pick(p, axis, name); }
async function calmed(p: Ed) { for (let calm = 0, i = 0; calm < 3 && i < 45; i++) { await p.waitForTimeout(65); calm = p.busy.size ? 0 : calm + 1; } await frames(p); }
/** The canvas once every request has ended and the box stands still. It doesn't ask that the part was drawn anew, only what is seen. */
export async function look(p: Ed, one: One, width: Width): Promise<Box> {
  const b = await byName(p, mode(width), "[data-canvas-switch]");
  await b.evaluate((e: any) => { if (e.getAttribute("aria-pressed") !== "true") e.click(); (globalThis as any).__LG_INSPECTOR__.studio.flushCanvas(); });
  await calmed(p);
  let last = "", calm = 0, box: Box | undefined;
  for (let i = 0; i < 100 && calm < 9; i++) {
    box = await measure(p, one, true).catch(() => undefined);
    const key = box?.page === width ? N(box) : "";
    calm = key && key === last ? calm + 1 : 0; last = key; await p.waitForTimeout(60);
  }
  if (!box || calm < 9) throw Error("the canvas never stood still at " + width + " " + last);
  return box;
}
export async function save(p: Ed) {
  await saveSection(p).catch(async e => { throw Error(String(e).slice(0, 200) + " | the page says " + N(await p.locator("[data-insp-save-status],[role=alert]").filter({ visible: true }).allInnerTexts().catch(() => []))); });
  await calmed(p); p.busy.clear();
}
/** A line for the log alone, to lay the start beside the build. */
export function note(words: string) { if (process.env.T335_LOG) appendFileSync(process.env.T335_LOG, "NOTE " + words + "\n"); }
export async function seen(w: World, one: One, width: Width, more?: (p: Tab) => Promise<unknown>): Promise<Box> {
  const v = await w.s.open(width, 844); try { const b = await visit(v, one, width); await more?.(v); return b; } finally { await v.context().close(); }
}
/** All typing boxes of the account form, on the canvas or on the visitor's page. */
export const boxes = (p: Tab, canvas: boolean) => js<number[]>(p, `(()=>{const d=${canvas ? `document.querySelector("${phone}").contentDocument` : "document"};
  return [...d.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio])')].filter(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1).map(e=>e.getBoundingClientRect().height)})()`);
/** Pulls the lower edge down; what is drawn under the hand, and what stands there after it let go. */
export async function pull(p: Ed, one: One, width: Width, q?: string) {
  const start = await look(p, one, width), h = await readRow(p, "h"), custom = h.names.find(x => x.startsWith("Custom"));
  if (!custom) throw Error("no Custom in " + N(h));
  await choose(p, "h", custom);
  const before = await look(p, one, width);
  const edge = p.frameLocator(phone).locator(q ? `[data-m04-height-handle="${q}"]` : one.entry === "part-create-account" ? "[data-account-height-handle]" : "[data-m04-height-handle]").filter({ visible: true }).first();
  await edge.scrollIntoViewIfNeeded();
  const r = await edge.boundingBox(); if (!r) throw Error("no edge to drag");
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  await p.mouse.move(x, y); await p.mouse.down(); let held: Box;
  try { await p.mouse.move(x, y + 55, { steps: 6 }); await frames(p); await p.waitForTimeout(120); held = dragBox(await measure(p, one, true)); }
  finally { await p.mouse.up(); }
  await calmed(p);
  return { start: dragBox(start), before: dragBox(before), held, after: dragBox(await look(p, one, width)) };
}
/** Every stored leaf that differs, "path was→is". */
export function changes(a: any, b: any, path = ""): string[] {
  if (a === b) return [];
  if ((a == null || typeof a === "object") && (b == null || typeof b === "object")) return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].flatMap(k => changes(a?.[k], b?.[k], path + "." + k));
  return [path + " " + N(a) + "→" + N(b)];
}
export const HEIGHT = /\.(?:height|height_px|min_height|box_height|height\.custom_px)$/, WITH = /\.(?:size\.box_sizing|size\.height_shown|size\.pad_y|box\.pad\.(?:top|bottom))$/;
export const heights = (o: unknown) => changes({}, o).filter(x => HEIGHT.test(x.split(" ")[0]!));
/** Presses Save with the mouse and answers "Save for all" once. */
export async function press(p: Ed, sent: () => number) {
  const n = sent(); await p.locator("#lg-section-save").click();
  const all = p.locator("[data-insp-save-all]").filter({ visible: true });
  for (let i = 0; i < 150 && sent() === n; i++) { if (await all.count()) { await all.click(); break; } await p.waitForTimeout(40); }
}
/** Runs one row to its end and throws everything it saw at once; T335_LOG=<file> keeps each line even when the run is cut short. */
export async function tell(name: string, body: (red: string[]) => Promise<void>) {
  const red: string[] = [], from = Date.now(), log = process.env.T335_LOG;
  try { await body(red); } catch (e) { red.push("STOPPED " + String(e).slice(0, 600)); }
  if (log) appendFileSync(log, `${red.length ? "RED" : "GREEN"} ${name} ${Date.now() - from}ms ${red.join(" / ").replace(/\s+/g, " ")}\n`);
  if (red.length) throw Error(name + " " + red.join("\n"));
}
export { dot, line, N, readRow, reload, type Ed, type One, type World };
