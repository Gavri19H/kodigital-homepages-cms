// T154 set-up and eyes: Funnel A with a second version that has two colours of its own, opened in Look, Themes. The world and the finders are T121's.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { startWorld, type Obj, type World } from "./dyn-t121-world";
import { COLOURS, FOURTEEN, closeBox, colour, j, js, openBox, openThemes, says, until } from "./dyn-t121-themes";

export const FUNNEL = { accent: "#a05234", page: "#eef4ff" }, OWN = { page: "#ffeedd", border: "success" };
const INK = "#1a1f36", FAINT = "#8a93a3", WORDS = "Reset to inherited";

export async function startVersion(width: number): Promise<World> {
  const w = await startWorld(width, { theme: { palette: { accent: FUNNEL.accent, page_background: FUNNEL.page } }, second: true });
  const row = versions(w).find(v => v.public_id === w.second); if (!row) throw new Error(`set-up: the second version ${j(w.second)} isn't among ${j(versions(w))}`);
  w.kit.database.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE public_id = ?").run(j({ ...JSON.parse(row.frame_overrides_json || "{}"), theme: { palette: { page_background: OWN.page, border: OWN.border } } }), w.second);
  const own = JSON.parse(versions(w).find(v => v.public_id === w.second)?.frame_overrides_json || "{}") as Obj;
  if (j(own.theme?.palette) !== j({ page_background: OWN.page, border: OWN.border })) throw new Error(`set-up: the second version stores ${j(own)}`);
  if (!w.raw(w.a).includes(FUNNEL.accent) || !w.raw(w.a).includes(FUNNEL.page)) throw new Error(`set-up: Funnel A stores ${w.raw(w.a)}`);
  await openThemes(w, true); const page = w.page;
  const how = await until(page, () => js<string>(page, `(() => { const re = /^(override|own colou?rs)/i; for (const s of T121.q("select", T121.at("col"))) if ([...s.options].some(o => re.test(o.text.trim()))) return re.test(s.selectedOptions[0].text.trim()) ? "" : "picked is " + s.selectedOptions[0].text; const e = T121.q(T121.CLICK, T121.at("col")).find(e => re.test(T121.text(e))); return !e ? "no Override in the settings" : T121.picked(e) ? "" : "Override isn't picked"; })()`), x => !x, 8000);
  if (how) throw new Error(`set-up: ${how}; the page says ${(await says(page)).join(" | ").slice(0, 900)}`);
  const seen = await until(page, () => grounds(page), g => g.includes(OWN.page), 10_000); if (!seen.includes(OWN.page)) throw new Error(`set-up: the phone's grounds are ${j(seen)}, not ${OWN.page}`);
  return w;
}
const versions = (w: World) => w.kit.database.prepare("SELECT public_id, frame_overrides_json FROM leadgen_funnel_variants ORDER BY id").all() as { public_id: string; frame_overrides_json: string | null }[];
/** Everything the store holds of the colours: both funnels and every version. */
export const stored = (w: World): Obj => ({ "Funnel A": sorted(JSON.parse(w.raw(w.a) || "{}")), Birch: sorted(JSON.parse(w.raw(w.b) || "{}")), ...Object.fromEntries(versions(w).map(v => [v.public_id === w.mainA ? "A's main version" : v.public_id === w.second ? "A's second version" : "Birch's version", sorted(JSON.parse(v.frame_overrides_json || "{}"))])) });
/** The same values in another order are the same. */
const sorted = (x: unknown): unknown => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : x;
export const changed = (w: World, was: Obj): string[] => Object.entries(stored(w)).filter(([k, v]) => j(v) !== j(was[k])).map(([k, v]) => `the store changed, ${k}: from ${j(was[k])} to ${j(v)}`);
/** The large grounds in the phone. */
export const grounds = (page: Page) => js<string[]>(page, `(() => { const D = T121.at("frame")?.contentDocument; if (!D || !D.body) return []; const W = D.defaultView; return [...new Set([D.documentElement, ...D.querySelectorAll("body, body *")].filter(e => { const r = e.getBoundingClientRect(); return r.width * r.height > W.innerWidth * W.innerHeight * 0.3; }).map(e => T121.hex(W.getComputedStyle(e).backgroundColor)).filter(Boolean))]; })()`);

/** The small orange dot of unsaved changes at the top of the editor: its place, or null. Its words are for the ear alone (letters of size 0), so text in it is right. */
export const DOT = `(() => { const orange = c => { const m = c.match(/[\\d.]+/g) || []; return m[3] !== "0" && +m[0] > 150 && +m[1] > +m[0] * 0.4 && +m[1] < +m[0] * 0.82 && +m[2] < +m[0] * 0.45; };
  for (const e of T121.q("body *")) { const r = e.getBoundingClientRect(); if (r.top + scrollY > 110 || T121.at("col")?.contains(e)) continue; if (r.width <= 12 && r.height <= 12 && orange(getComputedStyle(e).backgroundColor)) return { left: r.left, right: r.right, y: r.top + r.height / 2 };
    for (const p of ["::before", "::after"]) { const s = getComputedStyle(e, p); if (s.content !== "none" && parseFloat(s.width) <= 12 && orange(s.backgroundColor)) return { left: r.right, right: r.right, y: r.top + r.height / 2 }; } } return null; })()`;
export const dot = async (page: Page) => !!await js(page, DOT);
/** S0: the dot may take up to one second. The wait is longer, a slow machine changes nothing. */
export const dotComes = (page: Page, ms: number) => until(page, () => dot(page), Boolean, ms);

export async function openMenu(page: Page, name: string): Promise<void> {
  const miss = await openBox(page, `^${name}$`, COLOURS.find(c => c[1] === name)![2] ? "top" : "more", FOURTEEN); if (miss.length) throw new Error(`${name} opened lacks ${miss.join(", ")}; the page says ${(await says(page)).join(" | ").slice(0, 900)}`);
  await page.waitForTimeout(250);
}
/** Reset is found by its words, whether it can be pressed or not. */
export const RESETS = `(() => { const f = R => T121.q("*", R).filter(e => T121.own(e) === ${j(WORDS)} && !e.closest("option")), M = T121.at("menu"), L = M ? f(M) : []; return L.length ? L : f(document); })()`;
interface Reset { n: number; x: number; y: number; ink: string; dim: number; grounds: string[]; cursor: string; free: boolean; off: boolean }
const look = (page: Page) => js<Reset>(page, `(() => { const L = ${RESETS}, e = L[0]; if (!e) return { n: 0 }; const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y), grounds = []; let dim = 1, off = false;
  for (let p = e; p && p !== document.body; p = p.parentElement) { dim *= +getComputedStyle(p).opacity; if (T121.q(T121.CLICK, p).some(c => !c.contains(e) && !e.contains(c))) break; const c = T121.hex(getComputedStyle(p).backgroundColor); if (c && c !== "#ffffff") grounds.push(c); off ||= p.matches(":disabled, [aria-disabled=true], [inert]"); }
  return { n: L.length, x, y, ink: T121.hex(getComputedStyle(e).color), dim, grounds, cursor: h ? getComputedStyle(h).cursor : "", free: !!h && (h === e || h.contains(e) || e.contains(h)), off }; })()`);
async function reach(page: Page): Promise<Reset> { await js(page, `${RESETS}[0]?.scrollIntoView({ block: "nearest" })`); await page.waitForTimeout(80); return look(page); }

/** What is wrong with a Reset that has to be off. */
export async function off(page: Page): Promise<string[]> {
  await page.mouse.move(2, 2); await page.waitForTimeout(300); const a = await reach(page), out: string[] = []; if (a.n !== 1) return [`Reset to inherited stands ${a.n} times in the opened colour`];
  await page.mouse.move(a.x, a.y); await page.waitForTimeout(350); const b = await look(page);
  if (!a.free) out.push("something lies over the words Reset to inherited");
  for (const [when, s] of [["at rest", a], ["pointed at", b]] as const) { if (s.ink !== FAINT || s.dim < 0.99) out.push(`${when} its words are ${s.ink}${s.dim < 0.99 ? " at opacity " + s.dim : ""}, not ${FAINT}`); if (s.grounds.length) out.push(`${when} it has the ground ${s.grounds}`); }
  if (/pointer|grab/.test(b.cursor)) out.push(`pointed at it shows a hand (${b.cursor})`); return out;
}
/** What is wrong with a Reset that can be pressed. */
export async function on(page: Page): Promise<string[]> {
  await page.mouse.move(2, 2); await page.waitForTimeout(300); const a = await reach(page), out: string[] = []; if (a.n !== 1) return [`Reset to inherited stands ${a.n} times in the opened colour`];
  if (a.ink !== INK || a.dim < 0.99) out.push(`its words are ${a.ink}${a.dim < 0.99 ? " at opacity " + a.dim : ""}, not ${INK}`); if (a.off) out.push("it is switched off"); if (!a.free) out.push("something lies over the words Reset to inherited"); return out;
}
/** The mouse on the words, whatever they are. False = no such words in sight. */
export async function clickReset(page: Page): Promise<boolean> { const a = await reach(page); if (!a.n) return false; await page.mouse.click(a.x, a.y); await page.waitForTimeout(400); return true; }
export async function clickSave(page: Page): Promise<void> {
  const at = await js<{ x: number; y: number } | null>(page, `(() => { const e = T121.q("button").find(e => T121.text(e) === "Save" && !e.closest("dialog, [role=dialog]")); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!at) throw new Error("no Save in the editor"); await page.mouse.click(at.x, at.y); await page.waitForTimeout(300);
}
/** A colour's box, closed: its spot and its words. */
export async function reads(page: Page, name: string, spot: string | null, words: RegExp | null): Promise<string[]> {
  const read = async () => { const r = await colour(page, name), out: string[] = []; if (r.length !== 1) return [`${name} stands ${r.length} times`]; if (spot && r[0]!.sample !== spot) out.push(`${name}'s spot is ${r[0]!.sample || "empty"}, not ${spot} (it says ${j(r[0]!.says)})`); if (words && !words.test(r[0]!.says)) out.push(`${name} says ${j(r[0]!.says)}, not ${words.source}`); return out; };
  return until(page, read, x => !x.length, 2500);
}
export { closeBox };

const notes: string[] = [];
/** A fault put into the loaded page: the same reading must say something new. Written down; an unnoticed one comes back as a finding. */
export async function plant(row: string, what: string, put: () => Promise<unknown>, undo: () => Promise<unknown>, read: () => Promise<string[]>): Promise<string[]> {
  const old = await read(); await put(); const red = (await read()).find(x => !old.includes(x)); await undo(); notes.push(`${row} | ${what} | ${red ? "red: " + red : "UNNOTICED"}`);
  const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "BROKEN-rows.md"), notes.join("\n") + "\n"); }
  return red ? [] : [`BREAK UNNOTICED: ${what}`];
}
/** An inline, important style on what the code finds; `undoStyle` takes it back. */
export const style = (page: Page, found: string, css: Record<string, string>) => js(page, `(() => { for (const e of [${found}].flat().filter(Boolean)) { e.setAttribute("data-t154-was", e.getAttribute("style") ?? ""); for (const [k, v] of Object.entries(${j({ transition: "none", ...css })})) e.style.setProperty(k, v, "important"); } })()`);
export const undoStyle = (page: Page) => js(page, `document.querySelectorAll("[data-t154-was]").forEach(e => { const s = e.getAttribute("data-t154-was"); s ? e.setAttribute("style", s) : e.removeAttribute("style"); e.removeAttribute("data-t154-was"); })`);
export const add = (page: Page, into: string, html: string) => js(page, `(() => { const d = document.createElement("div"); d.innerHTML = ${j(html)}; const e = d.firstElementChild; e.id = "t154-plant"; (${into}).append(e); })()`);
export const take = (page: Page) => js(page, `document.getElementById("t154-plant")?.remove()`);
/** Fails with everything that was seen, one line each. */
export function verdict(found: string[]): void { if (found.length) throw new Error(`${found.length} findings\n${found.map(f => j(f)).join("\n")}`); }
export type { World };
