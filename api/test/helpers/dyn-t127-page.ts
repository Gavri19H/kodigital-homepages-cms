// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T127 set-up: Cedar of T125 (Welcome and Details, named steps Start and Finish, a logo) with a legal page Terms; a person's walk through
// every element of Layout and every group of Settings. A setting is known by WHAT IT CHANGES in the store after one press on the top Save.
import type { Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dress, enter, inWorld as t125World, js, pickElement, startWorld as t125Start, tap, until, type World as W125 } from "./dyn-t125-page";
export { clean, enter, js, pickElement, proven, says, until, visitor } from "./dyn-t125-page";

// ---- all words, by what a person sees ----
export const ELEMENTS = ["Background", "Logo", "Phone / URL", "Disclosure", "Free text", "Brand logos", "Images", "Back button", "Progress", "Footer", "Redirect"] as const;
/** The groups of Settings this batch changes, with the parts each has (a tab today). */
export const GROUPS: Record<string, string[]> = { "Header and logo": ["Header", "Extras"], Progress: ["Style", "Look"], "Page frame": ["Background", "Disclosure", "Logos", "Footer", "Buttons", "Redirect"], "Page templates": [] };
export const OTHER_GROUPS = ["Colours", "Fonts and text sizes", "Pop-up frame", "Chart colours", "Saved themes", "Part and motion defaults", "Build checklist", "Check before publishing"];
export const SLOW = { timeout: 540_000 };

const EYES = String.raw`window.T127 = (() => {
  const T = () => window.T125, GROUPS = ${JSON.stringify([...Object.keys(GROUPS), ...OTHER_GROUPS])}, FIXED = ["Header and logo", "Page frame", "Colours", "Chart colours"];
  const mark = (k, e) => { for (const x of document.querySelectorAll('[data-t127="' + k + '"]')) if (x !== e) x.removeAttribute("data-t127"); if (e) e.setAttribute("data-t127", k); return e || null; };
  const clean = t => (t || "").replace(/\s+/g, " ").trim();
  const out = e => !e.closest("dialog, [role=dialog], [role=menu]");
  const groups = () => mark("groups", T().holder(FIXED.map(n => T().press(n).filter(out))));
  /** The settings of the picked group: the biggest thing beside the list of groups that holds a control. */
  const content = () => { const g = groups(); if (!g) return null; const no = [g, T().press("Save")[0], T().press("Screens")[0], T().press("Layout")[0]].filter(Boolean); let best = null;
    for (const c of T().q("input, select, textarea, button, [role=switch], h2, h3, h4").filter(e => out(e) && !no.some(x => x.contains(e)))) { let p = c; while (p.parentElement && !no.some(x => p.parentElement.contains(x))) p = p.parentElement; const r = T().box(p); if (r.top >= T().box(g).top - 60 && (!best || r.width * r.height > T().box(best).width * T().box(best).height)) best = p; } return best; };
  const place = () => mark("place", groups() ? content() : T().panel());
  const CTRL = "button, select, option, input, textarea, [role=radio], [role=tab], [role=option], svg, script, style, label:has(input[type=radio])";
  const root = () => document.querySelector("[data-t127=place]") && T().seen(document.querySelector("[data-t127=place]")) ? document.querySelector("[data-t127=place]") : place();
  const COLOURS = ["Brand", "Second brand", "Accent", "Success", "Error", "Page", "Card", "Soft fill", "Border", "Text", "Muted text", "Button", "Button text", "Second button"];
  /** A colour box that isn't a list of the browser: it says the picked colour, and 14 names stand behind it. */
  const tint = e => !e.matches("select, option") && e.matches("summary, button, [role=button], [role=combobox]") && (/^(follows|theme:)/i.test(T().text(e)) || !!e.closest("details") && e.matches("summary") && /muted text/i.test(e.parentElement.textContent) && !e.parentElement.querySelector("select, details") || !!e.getAttribute("aria-haspopup") && (COLOURS.includes(T().text(e)) || /^#[0-9a-f]{6}$/i.test(T().text(e))));
  const folds = () => { let n = 0; const R = root(); if (!R) return 0; for (const s of R.querySelectorAll("details:not([open]) > summary")) if (T().seen(s) && !s.closest("[role=menu], .menu, .builder-menu") && T().text(s) && !tint(s) && !/^(off theme|⋯|…)/i.test(T().text(s))) { s.click(); n++; }
    for (const b of T().q("[aria-expanded=false]", R)) if (!b.matches("[aria-haspopup], select, input, summary") && T().text(b) && !tint(b) && !/^(off theme|⋯|…)/i.test(T().text(b))) { b.click(); n++; } return n; };
  const nameOf = (e, R) => { if (tint(e)) { const box = e.closest("details") || e, t = [...R.querySelectorAll("*")].filter(x => !box.contains(x) && !x.closest(CTRL) && T().seen(x) && T().own(x) && x.compareDocumentPosition(box) & 4).map(x => T().own(x)); return t[t.length - 1] || ""; } const l = e.labels && e.labels[0]; if (l && T().own(l)) return T().own(l); const a = clean(e.getAttribute("aria-label") || e.getAttribute("placeholder")); for (let p = e; p && p !== R.parentElement; p = p.parentElement) { if (p !== e || e.matches("label, [role=switch]")) { const t = [p, ...p.querySelectorAll("*")].filter(x => (x === p && e.matches("[role=switch]") || !x.closest(CTRL) || x.closest(CTRL).contains(p)) && T().seen(x) && T().own(x) && !!(x.compareDocumentPosition(e) & 4 || x.contains(e) || e.contains(x) || e.matches("input[type=checkbox], [role=switch]"))).map(x => T().own(x)); if (t.length) return a && p.querySelectorAll("input, select, textarea").length > 1 ? a : t[t.length - 1]; } } return a || ""; };
  const act = new Map();
  /** Every control a person sees in the place: its kind, its name, its choices, the picked one. */
  const scan = () => { const R = root(); if (!R) return []; act.clear(); const all = [], count = {}, add = (kind, e, more) => { const name = nameOf(e, R).slice(0, 60), k = kind + "|" + name; count[k] = (count[k] || 0) + 1; const sig = k + "|" + count[k]; act.set(sig, more.els || [e]); all.push({ sig, kind, name, opts: more.opts || [], on: more.on ?? -1, value: more.value ?? "", type: e.type || "", top: Math.round(T().box(e).top), y: 0, fold: !!e.closest("details") }); };
    const seen = e => T().seen(e) || [...(e.labels || [])].some(T().seen), done = new Set(), q = [...R.querySelectorAll("input, select, textarea, button, summary, a[href], [role=switch], [role=radio], [aria-pressed], label:has(input[type=radio])")].filter(e => seen(e) && out(e) && !e.closest("[data-t125=canvas]") && !e.matches("[type=hidden], [type=file], [type=radio]"));
    for (const e of q) { if (done.has(e)) continue;
      if (tint(e)) { add("colour", e, { opts: COLOURS, value: T().text(e) }); continue; } if (e.matches("[role=tab], summary") || e.closest("details:not([open])") && !e.matches("summary")) continue;
      if (e.matches("input[type=checkbox], [role=switch]")) add("switch", e, { on: e.checked === true || e.getAttribute("aria-checked") === "true" ? 1 : 0 });
      else if (e.matches("[aria-pressed], [role=radio], label")) { const g = e.closest("[role=radiogroup], [role=group], fieldset") || e.parentElement, els = q.filter(x => x.matches("[aria-pressed], [role=radio], label:has(input[type=radio])") && (x.closest("[role=radiogroup], [role=group], fieldset") || x.parentElement) === g); els.forEach(x => done.add(x)); add("choice", g, { els, opts: els.map(x => T().spoken(x)), on: els.findIndex(x => x.getAttribute("aria-pressed") === "true" || x.getAttribute("aria-checked") === "true" || !!x.querySelector("input:checked")) }); }
      else if (e.matches("select")) { const o = [...e.options].filter(x => !x.hidden && !x.disabled); add(o.some(x => /muted text/i.test(x.text)) ? "colour" : "list", e, { opts: o.map(x => clean(x.text)), on: o.indexOf(e.selectedOptions[0]), value: e.value }); }
      else if (e.matches("input, textarea")) add(e.type === "number" ? "number" : e.type === "color" ? "spot" : "text", e, { value: e.value });
      else { const n = T().spoken(e); if (!n) continue; const k = "button|" + n; count[k] = (count[k] || 0) + 1; act.set(k + "|" + count[k], [e]); all.push({ sig: k + "|" + count[k], kind: "button", name: n, opts: [], on: -1, value: "", type: e.getAttribute("aria-haspopup") || "", top: Math.round(T().box(e).top), fold: !!e.closest("details") }); } }
    return all; };
  const at = (sig, i) => { const e = act.get(sig)?.[i || 0]; return T().hit(e && e.isConnected ? e : null); };
  return { COLOURS, tint, groups, content, place, root, folds, scan, at, mark, nameOf };
})();`;

export interface World extends W125 { busy: number; asked: string[]; last?: Record<string, string>; answers: { path: string; status: number; text: string }[] }
export interface Control { sig: string; kind: "switch" | "choice" | "list" | "colour" | "text" | "number" | "spot" | "button"; name: string; opts: string[]; on: number; value: string; type: string; top: number; fold: boolean }
export interface Found { place: string; items?: boolean; kind: Control["kind"]; name: string; open: boolean; opts: string[]; /** stored path: the values it took */ paths: Record<string, string[]>; refused?: string; error?: string }

export async function startWorld(width: number, o = {}): Promise<World> {
  const w = await t125Start(width, o) as World, { page } = w; w.busy = 0; w.answers = [];
  w.kit.database.prepare("INSERT INTO pages (slug, title, content_json, status, site_id, page_type) VALUES ('terms', 'Terms', '{}', 'published', 'sample', 'terms')").run();
  const counts = r => r.method() !== "GET" && /\/api\//.test(r.url()) && !/preview/.test(r.url());
  page.on("request", r => { if (counts(r)) w.busy++; }); for (const e of ["requestfinished", "requestfailed"]) page.on(e, r => { if (counts(r)) w.busy--; });
  page.on("response", async r => { if (counts(r.request())) { const a = { path: new URL(r.url()).pathname, status: r.status(), text: "" }; w.answers.push(a); if (a.status >= 400) a.text = await r.text().catch(() => ""); } });
  await page.addInitScript(EYES); return w;
}
/** Throwaway: a second editor window of another browser over the same store, with its own notes. */
export async function another(first: World, width: number): Promise<World> {
  const w = { ...first, writes: [], dry: [], asked: [], held: [], answers: [], answer: null, reads: null, hold: null, last: undefined, busy: 0 } as World; await dress(w, width); const { page } = w;
  const counts = r => r.method() !== "GET" && /\/api\//.test(r.url()) && !/preview/.test(r.url());
  page.on("request", r => { if (counts(r)) w.busy++; }); for (const e of ["requestfinished", "requestfailed"]) page.on(e, r => { if (counts(r)) w.busy--; });
  page.on("response", r => { if (counts(r.request())) w.answers.push({ path: new URL(r.url()).pathname, status: r.status(), text: "" }); });
  await page.addInitScript(EYES); return w;
}
export async function inWorld(width: number, o: object, run: (w: World, page: Page) => Promise<void>) { const w = await startWorld(width, o); try { await enter(w); await run(w, w.page); } finally { await w.close(); } }
const hit = async (page: Page, find: string, what: string) => { if (!await js<boolean>(page, `T125.hit(${find})`)) throw new Error(`${what} isn't there; the page reads: ${(await js<string[]>(page, "T125.says()")).join(" | ").slice(0, 500)}`); await tap(page); };
/** Templates > Settings, and there one group and one part of it. */
export async function openSettings(w: World) { const { page } = w; if (await js(page, "!!T127.groups()")) return; await hit(page, `T125.press("Settings").filter(e => !e.closest("[role=menu], .builder-menu, .builder-pop, dialog")).sort((a, b) => T125.box(a).top - T125.box(b).top)[0]`, "Settings"); if (!await until(page, () => js<boolean>(page, "!!T127.groups()"), Boolean, 6000)) throw new Error("Settings shows no list of groups"); }
export async function openLayout(w: World) { const { page } = w; if (!await js(page, "!!T127.groups()")) return; await hit(page, `T125.press("Layout")[0]`, "Layout"); await until(page, () => js<boolean>(page, "!!T125.list()"), Boolean, 6000); }
export async function openGroup(w: World, group: string, part = ""): Promise<boolean> {
  const { page } = w; await openSettings(w); await hit(page, `T125.press(${JSON.stringify(group)}, T127.groups())[0]`, group); await page.waitForTimeout(150); await js(page, "T127.place()"); if (!await js<boolean>(page, "!!T127.groups()")) return false; /* the line leads to the element in Layout */
  if (part) { const there = `T125.press(${JSON.stringify(part)}).filter(e => !e.matches("[aria-pressed]") && !e.closest("[data-t125=bar], [role=menu], dialog") && T125.box(e).top >= T125.box(T127.groups()).top - 2)[0]`; if (!await js<boolean>(page, `!!${there}`)) { await js(page, "T127.place()"); return false; } await hit(page, there, part); }
  await page.waitForTimeout(150); await js(page, "T127.place()"); return true;
}
/** Every place that holds settings: "Layout Logo", "Settings Page frame / Footer". False: the new page has no such part any more. */
export const LAYOUT = ELEMENTS.map(e => "Layout " + e), SETTINGS = Object.entries(GROUPS).flatMap(([g, parts]) => parts.length ? parts.map(p => `Settings ${g} / ${p}`) : [`Settings ${g}`]);
export async function go(w: World, place: string): Promise<boolean> {
  const [, where, name, part] = place.match(/^(Layout|Settings) ([^/]+?(?: \/ URL)?)(?: \/ (.+))?$/)!; if (where === "Settings") return openGroup(w, name, part);
  await openLayout(w); await pickElement(w.page, name); await js(w.page, "T127.place()"); return true;
}
export const scan = (page: Page) => js<Control[]>(page, "T127.scan()");
export async function openFolds(page: Page) { for (let i = 0; i < 4 && await js<number>(page, "T127.folds()"); i++) await page.waitForTimeout(120); }

// ---- what is stored ----
const flat = (x: unknown, at: string, out: Record<string, string>) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) flat(v, at ? at + "." + k : k, out); else if (x !== undefined) out[at] = JSON.stringify(x); return out; };
/** The stored settings of Cedar as path: value. The frame of the version wins over the funnel's. */
export function stored(w: World): Record<string, string> {
  const r = w.row(), v = w.kit.database.prepare("SELECT frame_overrides_json AS o FROM leadgen_funnel_variants WHERE public_id = ?").get(w.variant), p = w.kit.database.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'progress' AND quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?)").get(w.quote);
  return { ...flat(r.frame, "", {}), ...flat(JSON.parse(v.o ?? "{}"), "", {}), ...flat(r.theme, "theme", {}), ...flat(JSON.parse(p?.json ?? "{}"), "steps", {}) };
}
/** Everything the last requests wanted to store, also when the server refused it. */
const asked = (w: World, from: number) => { const out: Record<string, string> = {}; for (const x of w.writes.slice(from)) try { const b = JSON.parse(x.body); flat(b.frame_config_json ?? b.frame_overrides_json ?? {}, "", out); if (/progress/.test(x.path)) flat(b, "steps", out); if (b.theme_json) flat(b.theme_json, "theme", out); } catch { /* no JSON */ } return out; };
const diff = (a: Record<string, string>, b: Record<string, string>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
/** One press on the top Save, and the end of what it sends. */
export async function save(w: World) {
  const { page } = w; if (!await js<boolean>(page, `T125.hit(T125.press("Save").filter(e => !e.closest("dialog, [role=dialog]")).sort((a, b) => T125.box(a).top - T125.box(b).top)[0])`)) throw new Error("no Save on top");
  await page.locator("[data-t125-hit]").click({ timeout: 5000 }); await page.waitForTimeout(150);
  for (let quiet = 0, i = 0; quiet < 3 && i < 80; i++) { await page.waitForTimeout(50); quiet = w.busy > 0 ? 0 : quiet + 1; }
}
/** A window that a choice opened (the library of pictures) is closed again. */
export async function shut(w: World): Promise<boolean> {
  const { page } = w, covered = () => js<boolean>(page, `(() => { const s = T125.press("Save").filter(e => !e.closest("dialog, [role=dialog]")).sort((a, b) => T125.box(a).top - T125.box(b).top)[0]; if (!s) return false; const r = T125.box(s), x = r.left + r.width / 2, y = r.top + r.height / 2; if (y < 0 || y > innerHeight) return false; const t = document.elementFromPoint(x, y); return !!t && !s.contains(t) && !t.contains(s); })()`);
  if (!await covered()) return false; for (let i = 0; i < 3 && await covered(); i++) { if (i && await js<boolean>(page, `T125.hit(T125.press(/^(close|cancel|done|×|✕|x)$/i).pop())`)) await page.locator("[data-t125-hit]").click({ timeout: 2000 }).catch(() => {}); else await page.keyboard.press("Escape"); await page.waitForTimeout(250); } return true;
}
/** What one act changes: [paths that are stored now, or what a refused Save wanted]. */
async function change(w: World, act: () => Promise<unknown>): Promise<{ now: Record<string, string>; keys: string[]; refused?: string }> {
  const was = w.last ?? stored(w), from = w.writes.length, said = w.answers.length; await act(); await w.page.waitForTimeout(60); await shut(w); await save(w);
  const no = w.answers.slice(said).find(a => a.status >= 400), now = no ? { ...was, ...asked(w, from) } : stored(w); w.last = now; return { now, keys: diff(was, now), ...(no && { refused: `${no.status} ${no.text.slice(0, 160)}` }) };
}

// ---- a walk through one place ----
const typed = (c: Control, n: number) => /(image|logo).*(url|address)|(url|address).*(image|logo)/i.test(c.name) ? `https://pictures.example/a${n}.png` : /\{n\}|countdown/i.test(c.name) || /\{n\}/.test(c.value) ? `Zed ${n} in {n}` : c.type === "url" || /address|url|link$|goes to|href/i.test(c.name) ? "/terms" + (n > 1 ? "?" + n : "") : /phone number|^phone$|^number$|\btel\b/i.test(c.name) ? "202555012" + n : /pages|screens/i.test(c.name) && !/name/i.test(c.name) ? String(n) : "Zed " + n;
const here = async (page: Page) => "; here stand " + (await scan(page)).map(c => c.name + (c.kind === "switch" ? c.on ? " on" : " off" : "")).join(", ") + "; folds " + await js<string>(page, `[...document.querySelectorAll("[data-t127=place] details")].map(d => d.querySelector("summary").textContent.slice(0, 20) + (d.open ? " open" : " shut")).join(", ")`);
export async function press(w: World, c: Pick<Control, "sig">, i = 0) { if (!await js<boolean>(w.page, `(T127.scan(), T127.at(${JSON.stringify(c.sig)}, ${i}))`)) throw new Error("gone: " + c.sig + await here(w.page)); const at = w.page.locator("[data-t125-hit]"); await at.click({ timeout: 2500 }).catch(() => js(w.page, "(e => (e.labels?.[0] ?? e).click())(document.querySelector('[data-t125-hit]'))")); }
export async function put(w: World, c: Pick<Control, "sig">, value: string | number) {
  const { page } = w, at = page.locator("[data-t125-hit]"); if (!await js<boolean>(page, `(T127.scan(), T127.at(${JSON.stringify(c.sig)}))`)) throw new Error("gone: " + c.sig + await here(w.page));
  if (typeof value === "string") { await at.fill(value, { timeout: 2500 }); await at.blur(); return; }
  const v = await js<string | null>(page, `(e => e.matches("select") ? [...e.options].filter(x => !x.hidden && !x.disabled)[${value}].value : null)(document.querySelector("[data-t125-hit]"))`); if (v !== null) return void await at.selectOption(v, { timeout: 2500 });
  await at.click({ timeout: 2500 }); await page.waitForTimeout(200); const name = await js<string>(page, `T127.COLOURS[${value}]`); await hit(page, `T125.press(${JSON.stringify(name)}).filter(e => !e.matches("[data-t125-hit]")).pop()`, "the colour " + name);
}

/** The tabs of a panel (Style, Look), when it has any. */
export const tabsOf = (page: Page) => js<string[]>(page, `T125.q("[role=tab]", T127.root()).map(T125.text).filter(Boolean)`);
export async function openTab(page: Page, name: string) { if (await js<boolean>(page, `T125.hit(T125.q("[role=tab]", T127.root()).find(e => T125.text(e) === ${JSON.stringify(name)}))`)) await tap(page); await js(page, "T127.place()"); }
/** Uses every control of the place once, each choice of each, one Save after each, and says what was stored.
 *  A setting that only shows under a condition is met right after the choice that shows it. */
export async function walk(w: World, place: string, only: "settings" | "items" | "all" = "all"): Promise<Found[]> {
  const { page } = w, out: Found[] = [], met = new Set<string>(); if (!await go(w, place) && !await js<boolean>(page, "!!T127.groups()")) return out;
  const fresh = new Set((await scan(page)).map(c => c.sig)); await openFolds(page); let first = true;
  const look = async () => { if (!await js(page, "!!T127.place()")) await go(w, place); await openFolds(page); return (await scan(page)).filter(c => !met.has(c.sig)).sort((a, b) => Number(b.kind === "text") * Number(b.fold) - Number(a.kind === "text") * Number(a.fold)); /* what an item needs first is typed first */ };
  const use = async (c: Control, deep: number): Promise<void> => {
    if (met.has(c.sig)) return; met.add(c.sig); const f: Found = { place, items: only === "items", kind: c.kind, name: c.name, open: fresh.has(c.sig), opts: c.opts, paths: {} }; out.push(f);
    const did = async (act: () => Promise<unknown>) => { try { const r = await change(w, act); if (r.refused) f.refused = r.refused; for (const k of r.keys) { const all = f.paths[k] ??= []; if (!all.includes(r.now[k] ?? "-")) all.push(r.now[k] ?? "-"); } } catch (e) { f.error = (e as Error).message.split("\n")[0]!.slice(0, 700); } };
    const back = async (act: () => Promise<unknown>) => { if (f.refused && (c.value || !deep)) try { await change(w, act); } catch { /* it is gone again */ } };
    const more = async () => { if (deep < 4) for (const n of await look()) if (!met.has(n.sig)) await use(n, deep + 1); };
    if (c.kind === "button") { if (/^\+|^add\b/i.test(c.name) && !/theme|variable/i.test(c.name)) { await press(w, c).catch(e => { f.error = (e as Error).message.split("\n")[0]!.slice(0, 700); }); await page.waitForTimeout(400); /* no Save yet: an empty item is dropped by it */ const n = met.size; await more(); if (met.size === n) f.error ??= "nothing new shows; here stand " + (await scan(page)).map(c => c.name).join(", ").slice(0, 300); } return; }
    if (c.kind === "switch") { await did(() => press(w, c)); if (c.on) { await did(() => press(w, c)); } await more(); if (!c.on) await did(() => press(w, c)); if (!c.on && !f.refused) await press(w, c).catch(() => {}); }
    else if (c.kind === "choice" || c.kind === "list") { const act = (i: number) => c.kind === "list" ? put(w, c, i) : press(w, c, i); for (let i = 0; i < c.opts.length; i++) if (i !== c.on) { await did(() => act(i)); await more(); } if (c.on >= 0 && c.opts.length > 1) await did(() => act(c.on)); }
    else if (c.kind === "colour") { const i = c.opts.findIndex((o, i) => i !== c.on && /^success$/i.test(o)); await did(() => put(w, c, i < 0 ? c.opts.length - 1 : i)); await more(); }
    else if (c.kind === "text" || c.kind === "number") for (const n of [1, 2]) await did(() => put(w, c, c.kind === "number" ? String((/height/i.test(c.name) ? 60 : /total/i.test(c.name) ? 20 /* above the start offset */ : Math.max(1, Number(c.value) || 3)) + n) : /^#[0-9a-f]{6}$/i.test(c.value) ? "#12345" + n : typed(c, n))).then(() => n > 1 ? back(() => put(w, c, c.value)) : undefined);
  };
  const adds = (c: Control) => c.kind === "button" && /^\+|^add\b/i.test(c.name);
  const tabs = place.startsWith("Layout") ? await tabsOf(page) : []; for (const tab of tabs.length ? tabs : [""]) { if (tab) { await openTab(page, tab); for (const c of await scan(page)) fresh.add(c.sig); }
  if (only === "items") for (const c of await look()) if (c.kind === "switch" && !c.on && /show|strip|bar/i.test(c.name)) { met.add(c.sig); await press(w, c); await page.waitForTimeout(200); }
  const here = await look(); for (const c of here) if (only !== "all" && adds(c) === (only === "settings")) met.add(c.sig);
  for (let round = 0, now = here; round < 4 && now.length; round++, now = await look()) for (const c of now) { if (met.has(c.sig) || only === "settings" && adds(c)) continue; await use(c, 0); if (first && out.some(f => Object.keys(f.paths).length)) { first = false; if (out.length < 4) { met.delete(out[0]!.name); out[0]!.paths = Object.fromEntries(Object.entries(out[0]!.paths).filter(([, v]) => v.length > 1)); } } } // what stood too deep comes in the next round
  }
  note((only === "items" ? "items " : "") + place, page, out); const odd = out.filter(f => f.refused || f.error); if (odd.length) process.stdout.write(`[walk] ${place}: ${odd.map(f => `${f.name}: ${(f.error ?? f.refused ?? "").slice(0, 700)}`).join(" || ").slice(0, 3500)}\n`); return out;
}
const note = (place: string, page: Page, out: unknown) => { const dir = process.env.DESIGN_PICS; if (!dir) return; mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `map-${place.toLowerCase().replace(/[^a-z]+/g, "-")}-${page.viewportSize()!.width}.json`), JSON.stringify(out)); };

// ---- the sixteen screens, by the place where a person meets them ----
/** Opens the fold that holds a setting, found by its words, when the setting doesn't stand open yet. */
export async function unfold(page: Page, words: RegExp) {
  await js(page, `(() => { const R = T127.root(), has = () => T125.q("*", R).some(e => ${words}.test(T125.own(e)) && !e.closest("option, svg")); if (!R || has()) return; for (const s of [...R.querySelectorAll("details:not([open]) > summary")]) if (T125.seen(s) && ${words}.test(s.parentElement.textContent)) { s.click(); if (has()) return; } for (const b of T125.q("[aria-expanded=false]:not([aria-haspopup])", R)) { const t = document.getElementById(b.getAttribute("aria-controls") || "?"); if (t && ${words}.test(t.textContent)) { b.click(); if (has()) return; } } })()`); await page.waitForTimeout(200);
}
/** A control by its name, in the place that stands open, folds opened when it isn't seen. */
export async function control(page: Page, name: RegExp, kind?: RegExp): Promise<Control> {
  const find = async () => (await scan(page)).find(c => name.test(c.name) && (!kind || kind.test(c.kind))); let c = await find(); if (!c) { await openFolds(page); c = await find(); }
  if (!c) throw new Error(`no ${name} here; it holds: ${(await scan(page)).map(c => c.kind + " " + c.name).join(" | ").slice(0, 600)}`); return c;
}
/** The style of the progress in the one list (today: little pictures). */
export async function progressStyle(w: World, style: RegExp) {
  const all = await scan(w.page), c = all.find(c => /choice|list/.test(c.kind) && c.opts.some(o => style.test(o))) ?? all.find(c => c.kind === "button" && style.test(c.name)); if (!c) throw new Error(`no progress style ${style}; here stand ${all.map(c => c.name + " " + c.opts.join("/")).join(" | ").slice(0, 500)}`);
  const i = c.opts.findIndex(o => style.test(o)); await (c.kind === "list" ? put(w, c, i) : press(w, c, Math.max(0, i))); await w.page.waitForTimeout(250); await js(w.page, "T127.place()");
}
/** A named step's line, opened: its name and its screens stand under it. */
export async function openStep(w: World, step: string) {
  const line = `T125.q("summary, button, [role=button], [aria-expanded]", T127.root()).find(e => T125.text(e).startsWith(${JSON.stringify(step)}))`;
  if (await js<boolean>(w.page, `(e => !!e && !(e.matches("summary") ? e.parentElement.open : e.getAttribute("aria-expanded") === "true"))(${line})`)) { await js(w.page, `T125.hit(${line})`); await tap(w.page); }
}
export const LONG_NAME = "Which of these many and very different plans would suit your household best this winter";
/** The first of these places that holds the control stands open afterwards. */
export async function find(w: World, places: string[], name: RegExp, kind: RegExp, opt?: RegExp): Promise<Control> {
  const seen: string[] = []; for (const p of places) { if (!await go(w, p) && !await js<boolean>(w.page, "!!T127.groups()")) { seen.push(p + ": leads to Layout"); continue; } for (const folds of [false, true]) { if (folds) await openFolds(w.page); const all = await scan(w.page), c = all.find(c => name.test(c.name) && kind.test(c.kind) && (!opt || c.opts.some(o => opt.test(o)))); if (c) return c; if (folds) seen.push(p + ": " + all.map(c => c.kind + " " + c.name + (c.opts.length && c.opts.length < 9 ? " (" + c.opts.join("/") + ")" : "")).join(", ")); } }
  throw new Error(`no ${kind} ${name}${opt ? " with " + opt : ""} in ${seen.join(" || ").slice(0, 900)}`);
}
export const pick = async (w: World, c: Control, option: RegExp) => { const i = c.opts.findIndex(o => option.test(o)); if (i < 0) throw new Error(`${c.name} has no ${option}: ${c.opts.join("/")}`); await (c.kind === "choice" ? press(w, c, i) : put(w, c, i)); await w.page.waitForTimeout(250); };
/** What a control says now: the picked choice, on or off, the text. */
export const reads = (c: Control) => c.kind === "switch" ? (c.on ? "on" : "off") : c.kind === "choice" || c.kind === "list" || c.kind === "colour" && c.on >= 0 ? c.opts[c.on] ?? "" : c.value;
export const dot = (w: World) => js<boolean>(w.page, "T125.dot()");
