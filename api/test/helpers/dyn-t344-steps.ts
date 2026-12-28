/** T344.2: the names of Named steps on the canvas and the visitor's page, read as they are drawn, whatever they are called in the code. */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { control, enter, go, js, openFolds, openTab, pick, press, progressStyle, save, scan, stored, until, visitor, type World } from "./dyn-t127-page";

export interface Steps { names: string[]; bars: string[]; told: string[]; high: number; barHigh: number; seen: boolean }
const READ = `(() => { const docs = [document, ...[...document.querySelectorAll("iframe")].map(f => { try { return f.contentDocument } catch { return null } }).filter(Boolean)], out = [];
  for (const d of docs) { const segs = [...d.querySelectorAll("[data-lg-dyn-seg]")]; if (!segs.length) continue; const V = d.defaultView, host = segs[0].closest("[role=progressbar]") || segs[0].parentElement.parentElement;
    const shown = e => { for (let p = e; p && p !== host.parentElement; p = p.parentElement) { const c = V.getComputedStyle(p), r = p.getBoundingClientRect(); if (c.display === "none" || c.visibility === "hidden" || +c.opacity === 0 || parseFloat(c.fontSize) === 0 || host.checkVisibility() && (r.width <= 1 || r.height <= 1) && c.overflow !== "visible") return false; } return true; };
    const names = [], walk = d.createTreeWalker(host, 4); for (let n; (n = walk.nextNode());) if (n.data.trim() && !n.parentElement.closest("style,script") && shown(n.parentElement)) names.push(n.data.trim());
    const solid = segs.flatMap(s => [...s.querySelectorAll("*")]).filter(e => !e.textContent.trim() && !/^rgba\\(0, 0, 0, 0\\)$|^$/.test(V.getComputedStyle(e).backgroundColor));
    out.push({ names, bars: solid.map(e => V.getComputedStyle(e).backgroundColor + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height)),
      told: ["aria-label", "aria-valuenow", "aria-valuemax"].map(a => host.getAttribute(a) || ""), high: Math.round(host.getBoundingClientRect().height), barHigh: Math.max(0, ...solid.map(e => Math.round(e.getBoundingClientRect().height))), seen: host.checkVisibility() }); }
  return out; })()`;
export const steps = async (page: World["page"]): Promise<Steps> => { const all = await until(page, () => js<Steps[]>(page, READ).catch(() => []), a => a.length > 0); const one = all.find(s => s.seen) ?? all[0]; if (!one) throw new Error("no named steps on this page"); return one; };
/** The names once the canvas has drawn again: waits for what is wanted, returns what stands there. */
export const drawn = async (page: World["page"], wanted: boolean, ms = 3000) => (await until(page, () => steps(page), s => (s.names.length > 0) === wanted, ms)).names;
export const look = async (w: World) => { await go(w, "Layout Progress"); await openTab(w.page, "Look"); return control(w.page, /^Show label$/, /switch/); };
export const again = async (w: World) => { await enter(w); return look(w); };
export async function flip(w: World, on: 0 | 1) { const c = await look(w); if (c.on !== on) { await press(w, c); } const now = await control(w.page, /^Show label$/, /switch/); if (now.on !== on) throw new Error(`Show label stands ${now.on ? "on" : "off"} after the press`); }
export const labelStore = (w: World) => Object.fromEntries(Object.entries(stored(w)).filter(([k]) => /label/i.test(k)));
/** Named steps, saved by the editor itself; then the switch as an older funnel has it: true, false or absent. */
export async function namedSteps(w: World, was: boolean | null, centred = false) {
  await go(w, "Layout Progress"); await openTab(w.page, "Style"); await progressStyle(w, /^Named steps/);
  if (centred) { await openFolds(w.page); const third = async () => (await scan(w.page)).find(c => c.opts.length === 3 && c.opts[0] === "Default" && !c.opts.includes("One centred"));
    const c = await third(); if (!c) throw new Error("no list for the look of the steps: " + (await scan(w.page)).map(x => x.name + " " + x.opts.join("/")).join(" | ")); await pick(w, c, new RegExp("^" + c.opts[2] + "$")); await openFolds(w.page);
    const l = (await scan(w.page)).find(x => x.opts.includes("One centred")); if (!l) throw new Error("no ‘One centred’: " + (await scan(w.page)).map(x => x.name + " " + x.opts.join("/")).join(" | ")); await pick(w, l, /^One centred$/); }
  await save(w); const db = w.kit.database, row = db.prepare("SELECT frame_config_json AS j FROM leadgen_funnels WHERE public_id = ?").get(w.funnel) as { j: string | null };
  const frame = JSON.parse(row.j ?? "{}"); if (frame.progress?.style !== "dyn_sections") throw new Error("Named steps isn't stored: " + JSON.stringify(frame.progress));
  delete frame.progress.show_label; if (was !== null) frame.progress.show_label = was;
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), w.funnel);
}
/** What the visitor sees on EVERY screen of the funnel. */
export async function everyScreen(w: World, width: number, shot = "", read: (page: World["page"]) => Promise<unknown> = async () => 0) { const out: Record<string, Steps> = {};
  for (const name of Object.keys(w.ids)) { const v = await visitor(w, width, name); try { out[name] = await steps(v.page); await read(v.page); if (shot && name === "Welcome" && process.env.DESIGN_PICS) { mkdirSync(process.env.DESIGN_PICS, { recursive: true }); await v.page.screenshot({ path: join(process.env.DESIGN_PICS, `${shot}-${width}.png`) }); } } finally { await v.page.close(); } } return out; }
export const namesOf = (all: Record<string, Steps>) => Object.fromEntries(Object.entries(all).map(([k, s]) => [k, s.names]));
export function noteFault(what: string, red: string) { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `- ${what}: red, ${red}\n`); } }
