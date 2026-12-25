/**
 * Theme script (contract 28.B P4). One theme value at a time; one page with a filled example of every part; before against
 * after at 390 and 1280. Expectations: contract 6.1 (one drawing for every part), 6.2 (one owner per value), 6.3 (the theme
 * holds one look per role; a part follows it unless it says "different here").
 */
import { afterAll, beforeAll, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
// Only the visitor page is measured here, so only that one is drawn (the canvas, Play and Preview belong to P3).
vi.mock("../helpers/dyn-look-check7-pages", async real => { const m = await real<any>(); return { ...m, drawPlace: (h: unknown, place: string, ...rest: unknown[]) => place === "page" ? m.drawPlace(h, place, ...rest) : Promise.resolve("") }; });
import type { Page } from "playwright";
import { entryForNode } from "../../src/admin/leadgen/inspector/engine";
import { lookKeyOffered } from "../../src/public/leadgen/look/index";
import { MAP_ROWS } from "../../src/public/leadgen/look/map/index";
import { ROLES } from "../../src/public/leadgen/look/index";
import { setup } from "../helpers/dyn-look-check7-pages";
import { parts as filled } from "../helpers/dyn-look-check7-surfaces";
import { closePages, onPage, part, put, ROOT, valuesOf, visitorPage, WIDTHS } from "../helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "../helpers/dyn-look-places";
import { list, mine, type Answer } from "./list";
import { inside } from "./table";

type Obj = Record<string, any>;
type Seen = { id: string; tag: string; v: string[] };
/** One rule per kind of value: theme value, a part's own value, the measured property and what it must show. */
const px = (n: number) => `${n}px`;
const KIND: Record<string, { theme: any; own: any; css: string; shows: (v: any) => string; with?: Obj }> = {
  "text.colour": { theme: "#C2185B", own: "#00695C", css: "color", shows: rgb },
  "text.size": { theme: 23, own: 31, css: "font-size", shows: px },
  "text.weight": { theme: 800, own: 300, css: "font-weight", shows: String },
  "text.font": { theme: "Roboto Mono", own: "Poppins", css: "font-family", shows: v => v },
  "box.fill.colour": { theme: "#C2185B", own: "#00695C", css: "background-color", shows: rgb },
  "box.border.width": { theme: 5, own: 9, css: "border-top-width", shows: px, with: { "box.border.style": "solid" } },
  "box.border.colour": { theme: "#C2185B", own: "#00695C", css: "border-top-color", shows: rgb, with: { "box.border.style": "solid", "box.border.width": 3 } },
  "box.corners.all": { theme: 13, own: 21, css: "border-top-left-radius", shows: px },
  "box.pad.left": { theme: 17, own: 27, css: "padding-left", shows: px },
  "box.pad.top": { theme: 17, own: 27, css: "padding-top", shows: px },
  "place.above": { theme: 37, own: 47, css: "above", shows: px },
  "place.gap": { theme: 19, own: 29, css: "row-gap", shows: px },
};
function rgb(hex: string) { return `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`; }
/** The theme's own colours, each one different, so that a colour on the page names the theme value it came from. */
const COLOURS: Obj = { brand_primary: "#113355", accent: "#225577", page_bg: "#FDFCFB", card: "#F1F2F3", text: "#141618", success: "#0E7C3A", error: "#B23A2C" };
/** Theme values for something this page does not show. */
const AWAY: [RegExp, string][] = [[/^theme-popups/, "no pop-up is open on this page"], [/short-messages/, "no short message is shown on this page"], [/checkout-plans/, "the plans wait for their prices"], [/defaults\/motion/, "movement: rule of the visitor page script"]];
const PER_ROLE = 3;
const skipEntry = /^(part-defaults|part-answers-table|part-popup|part-exit-offer)$/;
const rows = MAP_ROWS as unknown as Obj[];

beforeAll(async () => { await setup(); }, 100_000);
afterAll(closePages);

/** In the page: every shown element of these selectors, with the part it belongs to. */
const readRole = ({ sels, css }: { sels: { q: string; pseudo?: string }[]; css: string }) => {
  const w = globalThis as any, d = w.document, out: Seen[] = [], had = new Map<any, Set<string>>();
  // The part an element belongs to: the nearest named one around it, or the only one inside it (a part's own wrapper).
  const name = (e: any) => e.getAttribute("data-question-id") ?? e.getAttribute("data-lg-dyn-id"), NAMED = "[data-question-id],[data-lg-dyn-id]";
  const idOf = (e: any) => { const up = e.closest(NAMED); if (up) return name(up); for (let a = e; a && a !== d.body; a = a.parentElement) { const all = new Set([...a.querySelectorAll(NAMED)].map(name)); if (all.size) return all.size === 1 ? [...all][0] : name(a.querySelector(NAMED)); } return ""; };
  for (const { q, pseudo } of sels) for (const e of d.querySelectorAll(q)) {
    if (!e.getClientRects().length || had.get(e)?.has(pseudo ?? "")) continue;
    had.set(e, (had.get(e) ?? new Set()).add(pseudo ?? ""));
    const s = w.getComputedStyle(e, pseudo); if (pseudo && s.content === "none") continue;
    const p = e.parentElement, up = p && w.getComputedStyle(p);
    const v = css === "above" ? [s.marginTop, up.rowGap, up.marginTop, p.parentElement ? w.getComputedStyle(p.parentElement).marginTop : ""] : [s.getPropertyValue(css)];
    out.push({ id: idOf(e), tag: q + (pseudo ?? ""), v });
  }
  return out;
};
/** In the page: every element with all that a theme value can change, hidden ones too. */
const readAll = () => {
  const w = globalThis as any, P = ["color", "background-color", "background-image", "border-top-color", "border-top-width", "border-top-style", "border-top-left-radius", "box-shadow", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform", "padding-top", "padding-left", "margin-top", "margin-bottom", "row-gap", "min-height", "height", "width", "display", "fill", "stroke", "opacity", "animation-name", "animation-duration", "transition-duration"];
  return [...w.document.body.querySelectorAll("*:not(script):not(style)")].map((e: any) => { const s = w.getComputedStyle(e); return P.map(p => s.getPropertyValue(p)).join("|"); });
};
const STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/g;
const styles = (html: string) => [...html.matchAll(STYLE)].map(m => m[1]!);
/** The top-level rules of a style sheet, as text. */
function rulesOf(css: string): string[] {
  const out: string[] = []; let depth = 0, from = 0, quote = "";
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!;
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "/" && css[i + 1] === "*") { const end = css.indexOf("*/", i + 2) + 1; if (!css.slice(from, i).trim()) from = end + 1; i = end; continue; }
    if (c === '"' || c === "'") quote = c; else if (c === "{") depth++;
    else if ((c === "}" && --depth === 0) || (c === ";" && depth === 0)) { out.push(css.slice(from, i + 1).trim()); from = i + 1; }
  }
  return out;
}
/** What changed in one sheet: `gone` rules from place `at` on, `come` in their stead. */
type Step = { sheet: number; at: number; gone: string[]; come: string[] };
function stepOf(sheet: number, a: string[], b: string[]): Step {
  let at = 0, end = 0; while (at < a.length && at < b.length && a[at] === b[at]) at++;
  while (end < a.length - at && end < b.length - at && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { sheet, at, gone: a.slice(at, a.length - end), come: b.slice(at, b.length - end) };
}

it("theme", async () => {
  const out = list("theme"), h = await setup() as Obj, kept = structuredClone(h.record);
  const lose = (setting: string, why: string, width: number | null = null) => out.add({ setting, start: null, value: null, width, place: "page", expected: null, got: null, line: "6.3", answer: "NOT CHECKED", why });
  try {
    const entries = [...new Set(rows.filter(r => /^part-/.test(r.entry)).map(r => r.entry as string))].filter(e => !skipEntry.test(e));
    let serial = 8000; const nodes: Obj[] = [], entryOf = new Map<string, string>(), nodeOf = new Map<string, Obj>(), own = new Set<string>();
    const parentOf = new Map<string, string>(); /** A part and the boxes around it: a box may hold a look for what stands in it. */
    const chain = (id: string): string[] => { const up = parentOf.get(id); return nodeOf.has(id) ? [id, ...(up ? chain(up) : [])] : []; };
    const know = (n: Obj, entry?: string) => { const e = entry ?? String((entryForNode as any)(n) ?? ""); entryOf.set(n.question_id, e); nodeOf.set(n.question_id, n); for (const c of n.children ?? []) { parentOf.set(c.question_id, n.question_id); know(c); } };
    const make = (entry: string) => { const n = part(entry, serial++); n.props ??= {}; (filled as any)[entry]?.(n); know(n, entry); nodes.push(n); return n; };
    for (const e of entries) try { make(e); } catch (err: any) { lose(e, "example not made: " + err.message.slice(0, 80)); }
    // "Different here": beside them one more part per role that holds its own value for everything this script changes.
    const keysOf = (role: string) => Object.keys(KIND).filter(k => lookKeyOffered(role, k));
    const wear = (role: string, key: string, which: "theme" | "own"): Obj => ({ ...KIND[key]!.with, [key]: /size|above|gap|pad|corners|width/.test(key) ? inside(key, KIND[key]![which]) : KIND[key]![which] });
    for (const role of ROLES as unknown as Obj[]) {
      const at = role.elements.find((e: Obj) => entries.includes(e.part)); if (!at) continue;
      try { const n = make(at.part); own.add(n.question_id); n.look = { ...n.look, [role.id]: Object.assign({}, ...keysOf(role.id).map(k => wear(role.id, k, "own"))) }; } catch (err: any) { lose(role.id, "own example not made: " + err.message.slice(0, 80)); }
    }
    /** A part that already holds its own stored value for this role and key says "different here" too. */
    const has = (o: any, path: string) => path.split(".").reduce((v, k) => v?.[k], o) !== undefined;
    const differs = (id: string, role: string, key: string) => chain(id).some(at => { const n = nodeOf.get(at)!; return n.look?.[role]?.[key] !== undefined || rows.some(r => r.entry === entryOf.get(at) && r.role === role && r.look?.includes(key) && r.binding.path && has(n, r.binding.path)); });

    const base: Obj = { ...structuredClone(kept), roles: { ...kept.roles, ...COLOURS } };
    const setRecord = (r: Obj) => { for (const k of Object.keys(h.record)) delete h.record[k]; Object.assign(h.record, structuredClone(r)); };
    const root = [ROOT(nodes[0]!.question_id)], draw = async (r: Obj) => { setRecord(r); return visitorPage((await drawFourPlaces(lookFixture({ parts: nodes }), 390)).page, root); };

    type Job = { setting: string; line: string; record: Obj; value: unknown; role?: Obj; key?: string; colour?: [string, string] };
    const jobs: Job[][] = []; // one entry per theme value; a setting of the map with its first and its last choice
    // The amount is fixed beforehand, so that two runs give one result: PER_ROLE kinds of value per role, another choice of
    // kinds for each next role. What is left out is named the same way in every run.
    const out0: [string, string][] = [];
    for (const [n, role] of (ROLES as unknown as Obj[]).entries()) {
      const takes = keysOf(role.id).filter(k => role.elements.some((e: Obj) => !e.only || e.only.includes(k)) || void out0.push([`theme look/${role.id}/${k}`, "no element of this role takes this value"]));
      const pick = new Set(Array.from({ length: PER_ROLE }, (_, i) => takes[(n + Math.floor(i * takes.length / PER_ROLE)) % takes.length]));
      for (const key of takes) if (!pick.has(key)) out0.push([`theme look/${role.id}/${key}`, "left out by plan: the script's share is 4 minutes"]); else {
      const look = wear(role.id, key, "theme"); jobs.push([{ setting: `theme look/${role.id}/${key}`, line: "6.3", record: { ...base, looks: { ...base.looks, [role.id]: look } }, value: look[key], role, key }]); }
    }
    for (const [name, old] of Object.entries(COLOURS)) jobs.push([{ setting: `theme colour/${name}`, line: "6.3", record: { ...base, roles: { ...base.roles, [name]: "#7A1FA2" } }, value: "#7A1FA2", colour: [rgb(old), rgb("#7A1FA2")] }]);
    for (const r of rows.filter(r => /^(theme-|part-defaults)/.test(r.entry) && r.kind !== "content" && r.kind !== "behaviour")) {
      if (!/^(funnel-)?theme$/.test(r.binding.owner ?? "")) continue; // the frame's own settings belong to no part
      const away = AWAY.find(([q]) => q.test(r.control))?.[1]; if (away) { out0.push([r.control, away]); continue; }
      const values = valuesOf(r as any); if (typeof values === "string" || !values.length) { out0.push([r.control, typeof values === "string" ? values : "no value to set"]); continue; }
      jobs.push([...new Set([values[0]!, values.at(-1)!])].map(v => { const record = structuredClone(base); for (const w of v.writes) put(record, w.path, w.value); return { setting: r.control, line: "6.2", record, value: v.option }; }));
    }
    const began = Date.now(); for (const [setting, why] of mine(out0)) lose(setting, why);
    const work = mine(jobs).flat(), drawn: (string | Error)[] = [], first = await draw(base), t0 = Date.now();
    for (const j of work) drawn.push(await draw(j.record).catch((e: Error) => e));
    const drawMs = Date.now() - t0; const mark = (what: string) => { if (process.env.THEME_TIMES) console.log("TIME", Math.round((Date.now() - began) / 1000), what); }; mark("drawn"); let reloads = 0; setRecord(base);
    /** A setting counts as followed when one of its two choices changes the page: the other one may be what stands there already. */
    const taken = new Map<string, { j: Job; width: number; got: string; away?: string }>();
    const took = (j: Job, width: number, got: string, away?: string) => { const k = `${j.setting} ${width}`, was = taken.get(k); if (!was?.got) taken.set(k, { j, width, got, away: away ?? was?.away }); };
    const body = (t: string) => t.replace(STYLE, "").replace(/<script\b[\s\S]*?<\/script>/g, "");
    const plain = body(first), old = styles(first);
    const again: [Job, (typeof WIDTHS)[number], (p: Page) => Promise<unknown>][] = [];
    const calm = (page: Page) => page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
    await Promise.all(WIDTHS.map(async width => { let all0: string[] = []; try { await onPage(root, lookFixture({ parts: nodes }), width, async page => {
        await calm(page);
        // Only the changed rules are put in, so the browser works out the look again only where it changed.
        const sheets = old.map(rulesOf), counted = await page.evaluate(texts => { const w = globalThis as any, all = [...w.document.querySelectorAll("style")]; w.themeSheets = texts.map(t => { const i = all.findIndex((e: any) => e.textContent === t); return i < 0 ? null : all.splice(i, 1)[0].sheet; }); return w.themeSheets.map((s: any) => s ? s.cssRules.length : -1); }, old);
        /** One style sheet more or fewer than before: the new ones stand where they stand in the new page. */
        const whole = (step: Step, on: boolean) => page.evaluate(({ step, on }) => {
          const w = globalThis as any, S = w.themeSheets; for (const e of w.themeExtra ?? []) e.remove(); w.themeExtra = [];
          step.gone.forEach((_, i) => { if (S[step.at + i]) S[step.at + i].disabled = on; });
          let after = S[step.at - 1]?.ownerNode; if (on) for (const t of step.come) { const e = w.document.createElement("style"); e.textContent = t; if (after) after.after(e); else w.document.head.prepend(e); after = e; w.themeExtra.push(e); }
        }, { step, on });
        const paint = (from: string, to: string) => page.evaluate(([from, to]) => { const again = new RegExp(from!, "gi"); for (const e of (globalThis as any).document.querySelectorAll("*")) for (const a of [...e.attributes]) if (again.test(a.value)) { again.lastIndex = 0; e.setAttribute(a.name, a.value.replace(again, to!)); } }, [from, to]);
        const swap = (steps: Step[]) => page.evaluate(steps => { const w = globalThis as any; for (const { sheet, at, gone, come } of steps) { const s = w.themeSheets[sheet]; for (const _ of gone) s.deleteRule(at); come.forEach((r, i) => s.insertRule(r, at + i)); } }, steps);
        all0 = await page.evaluate(readAll); mark(`page ${width}`);
        for (const [i, j] of work.entries()) {
          const html = drawn[i]!; if (html instanceof Error) { lose(j.setting, "not drawn: " + html.message.slice(0, 100), width); continue; }
          try {
            const add = (a: Answer, expected: unknown, got: unknown, why: string) => out.add({ setting: j.setting, start: null, value: j.value, width, place: "page", expected, got, line: j.line, answer: a, why });
            // A colour that is also written on the elements themselves is changed there as well.
            const css = styles(html), hex = j.colour ? COLOURS[j.setting.split("/")[1]!] as string : "", recolour = !!hex && body(html) !== plain && body(html) === plain.replace(new RegExp(hex, "gi"), String(j.value));
            const easy = body(html) === plain || recolour;
            const compare = async (p: Page) => {
              if (j.role) {
                const k = KIND[j.key!]!, want = k.shows(j.value), sels = j.role.elements.filter((e: Obj) => !e.only || e.only.includes(j.key)).map((e: Obj) => ({ q: e.within ? `:is(${(ROLES as unknown as Obj[]).find(r => r.id === e.within)!.elements.map((c: Obj) => c.selector).join(",")}) ${e.selector}` : e.selector, pseudo: e.pseudo }));
                if (!sels.length) return lose(j.setting, "no element of this role takes this value", width);
                const seen = await p.evaluate(readRole, { sels, css: k.css }); if (!seen.length) return lose(j.setting, "no element of this role on the page", width);
                const hit = (s: Seen) => s.v.some(v => k.css === "font-family" ? v.replace(/["']/g, "").startsWith(want) : v === want);
                const mineToo = seen.filter(s => differs(s.id, j.role!.id, j.key!)), other = (s: Seen) => chain(s.id).some(at => Object.values(nodeOf.get(at)!.look ?? {}).some((l: any) => l[j.key!] !== undefined)), rest = seen.filter(s => !mineToo.includes(s) && !other(s)), name = (s: Seen) => `${entryOf.get(s.id) || "frame"} ${s.tag}: ${s.v[0]}`;
                const late = [...new Set(rest.filter(s => !hit(s)).map(name))], lost = [...new Set(mineToo.filter(hit).map(name))];
                if (rest.length) add(late.length ? "WRONG" : "RIGHT", want, late.length ? late.slice(0, 8) : `${rest.length} elements`, late.length === 0 ? "" : rest.some(hit) ? "a part does not follow the theme" : "nobody follows");
                if (mineToo.length) add(lost.length ? "WRONG" : "RIGHT", `not ${want}`, lost.length ? lost.slice(0, 8) : `${mineToo.length} elements keep their own`, lost.length ? "a part that says different here changed" : "");
                return;
              }
              const all = await p.evaluate(readAll), changed = all.filter((v, n) => v !== all0[n]).length;
              if (j.colour) { const [was, now] = j.colour, had = all0.filter(v => v.includes(was)).length, stay = all.filter(v => v.includes(was)).length, got = all.filter(v => v.includes(now)).length;
                return add(got && !stay ? "RIGHT" : "WRONG", { new: had, old: 0 }, { new: got, old: stay }, got && !stay ? "" : got ? "a part does not follow the theme" : "nobody follows"); }
              took(j, width, changed ? `${changed} of ${all.length} elements` : "");
            };
            // A setting that draws other markup is followed; this needs no second look. A script's own data proves nothing yet.
            if (!j.role && !j.colour && body(html) !== plain) { took(j, width, "other markup"); continue; }
            if (easy && !j.role && !j.colour && html !== first && css.join() === old.join()) { took(j, width, "", "only the page's script takes it: movement or a later moment"); continue; }
            const other = stepOf(0, old, css), sheetsDiffer = css.length !== old.length || css.some((c, n) => c !== old[n] && counted[n] !== sheets[n]!.length), steps = easy && !sheetsDiffer ? css.flatMap((c, n) => c === old[n] ? [] : [stepOf(n, sheets[n]!, rulesOf(c))]) : [];
            if (easy) { await swap(steps); if (sheetsDiffer) await whole(other, true); if (recolour) await paint(hex, String(j.value)); try { await compare(page); } finally { if (sheetsDiffer) await whole(other, false); if (recolour) await paint(String(j.value), hex); await swap(steps.map(t => ({ ...t, gone: t.come, come: t.gone }))); } }
            else if (j.colour) again.push([j, width, compare]);
            else lose(j.setting, "it draws other markup and needs the page loaded anew (20 s): left out by plan", width);
          } catch (e: any) { lose(j.setting, "crash: " + e.message.slice(0, 120), width); }
        }
      });
    } catch (e: any) { lose("every value", "page not drawn: " + e.message.slice(0, 200), width); } }));
    mark(`${again.length} to load anew: ${again.map(a => a[0].setting + " " + a[1])}`);
    // Other markup than before, not only other styles: the page is loaded anew.
    for (const [j, width, compare] of again) try { reloads++; setRecord(j.record); await onPage(root, lookFixture({ parts: nodes }), width, async p => { await calm(p); await compare(p); }); }
      catch (e: any) { lose(j.setting, "crash: " + e.message.slice(0, 120), width); } finally { setRecord(base); }
    for (const { j, width, got, away } of taken.values()) out.add({ setting: j.setting, start: null, value: j.value, width, place: "page", expected: "at least one element changes", got: got || "nothing changed", line: j.line, answer: got ? "RIGHT" : away ? "NOT CHECKED" : "WRONG", why: got ? "" : away ?? "nobody follows" });
    out.end(`${jobs.length} theme values, ${entries.length} parts, drawing ${Math.round(drawMs / 1000)} s, ${reloads} loaded anew: ${[...new Set(again.map(a => a[0].setting))].slice(0, 30)}`);
  } catch (e: any) { lose("theme script", "crash: " + e.message.slice(0, 200)); out.end("stopped early"); }
  finally { for (const k of Object.keys(h.record)) delete h.record[k]; Object.assign(h.record, kept); }
}, 600_000);
