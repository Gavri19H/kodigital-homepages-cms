// T127 rows 1 and 2, run for a list of places: what stands open in a fresh panel, and every setting of the version before once.
import { describe, expect, it } from "vitest";
import { GROUPS, LAYOUT, OTHER_GROUPS, SLOW, clean, go, inWorld, js, openGroup, openLayout, pickElement, press, proven, scan, walk, type Found, type World } from "./dyn-t127-page";
import { TABLE, type Setting } from "./dyn-t127-table";

/** What the page of the task calls common stands open at once; what it doesn't name and nobody sees first is folded. Names, by what a person reads. */
export const OPEN: Record<string, { common: RegExp[]; folded?: RegExp; switch?: RegExp }> = {
  Background: { common: [/style/i], folded: /width|margin|padding/i }, Logo: { common: [/align/i], folded: /tagline|badge|height|sticky|stays|phone number/i }, "Phone / URL": { common: [/^\+? ?add/i] },
  Disclosure: { common: [/show|disclosure/i, /where/i, /text/i], switch: /disclosure|show/i }, "Free text": { common: [/^\+? ?add/i] }, "Brand logos": { common: [/show|logos/i, /layout/i, /where|place|slot|position/i, /align/i, /^\+? ?add/i], switch: /logos|show/i, folded: /show on|screens|pages/i },
  Images: { common: [/^\+? ?add/i] }, "Back button": { common: [/look|style/i, /where|position/i, /label/i], folded: /previous page/i }, Progress: { common: [/style/i], folded: /thick|width|sticky|stays|height|space|padding/i },
  Footer: { common: [/^\+? ?add/i, /underline/i, /background|ground/i, /text/i], switch: /footer|show/i, folded: /font|size|between|separator|gap|spacing/i }, Redirect: { common: [], folded: /colour|corner|shadow|animation|size|seconds/i },
};
const fits = (page: World["page"]) => js<string[]>(page, `(() => { const R = T127.place(); if (!R) return ["the settings aren't there"]; const all = [R, ...T125.q("*", R)], low = Math.max(...all.map(e => T125.box(e).bottom)), high = low - T125.box(R).top, r = T125.box(R), out = [];
  if (innerWidth > 900 ? low > innerHeight + 1 : high > 844) out.push(innerWidth > 900 ? "ends " + Math.round(low - innerHeight) + " px under the window" : "is " + Math.round(high) + " px high"); for (const e of all) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && !e.matches("textarea, select") && e.scrollHeight > e.clientHeight + 1) out.push("scrolls inside: " + e.scrollHeight + " in " + e.clientHeight);
  for (const e of all) if (T125.own(e) && (T125.box(e).right > r.right + 1 || T125.box(e).right > innerWidth + 1)) out.push("past the edge: " + T125.own(e).slice(0, 40)); if (document.documentElement.scrollWidth > innerWidth + 1) out.push("the page scrolls sideways"); return [...new Set(out)]; })()`);
const tall = (page: World["page"]) => js(page, `{ const d = document.createElement("div"); d.textContent = "x"; d.style.cssText = "height:2000px;flex:none"; T127.place().append(d); }`);
export const rowOne = (names: string[]) => { for (const width of [1280, 390]) describe(`${width}px`, () => { for (const name of names) it(`T127.1 row 1 ${width}: ${name}: the common settings open, others folded, the panel ends in sight`, { timeout: 90_000 }, () => inWorld(width, {}, async (w, page) => {
  const { common, folded, switch: sw } = OPEN[name]!; await openLayout(w); await pickElement(page, name); await js(page, "T127.place()"); if (sw) { const c = (await scan(page)).find(c => c.kind === "switch" && sw.test(c.name)); if (c && !c.on) { await press(w, c); await page.waitForTimeout(250); } }
  const read = async () => { const all = await scan(page), out = await fits(page); for (const n of common) if (!all.some(c => n.test(c.name))) out.push(`${n} doesn't stand open`); if (folded) for (const c of all) if (folded.test(c.name) && !c.opts.some(o => /^preview/i.test(o)) && !common.some(n => n.test(c.name))) out.push(`not folded: ${c.name}`); return out; }; await proven(`row 1 ${name} ${width}`, read, "a panel 2,000 px high", () => tall(page));
})); }); };
export const rowOneGroups = () => { for (const width of [1280, 390]) describe(`${width}px`, () => { for (const group of Object.keys(GROUPS)) it(`T127.1 row 1 ${width}: Settings, ${group}: the fresh panel ends in sight`, { timeout: 90_000 }, () => inWorld(width, {}, async (w, page) => { await openGroup(w, group); await proven(`row 1 ${group} ${width}`, () => fits(page), "a panel 2,000 px high", () => tall(page)); }));
  it(`T127.1 row 1 ${width}: all twelve groups of Settings are reachable, a line each`, { timeout: 90_000 }, () => inWorld(width, {}, async (w, page) => { const out: string[] = []; for (const g of [...Object.keys(GROUPS), ...OTHER_GROUPS]) try { await openGroup(w, g); if (!(await js<number>(page, "T127.place() ? T125.text(T127.place()).length : 0"))) out.push(g + " shows nothing"); } catch (e) { out.push((e as Error).message.slice(0, 160)); } clean("groups", out); })); }); };

/** Three lines of Settings lead to the element whose settings stand in Layout alone. */
export const LEADS = { "Header and logo": "Logo", Progress: "Progress", "Page frame": "Background" } as const;
export const leads = () => { for (const width of [1280, 390]) describe(`${width}px`, () => { for (const [line, element] of Object.entries(LEADS)) it(`T127.1 row 1 ${width}: Settings, ${line} leads to ${element} in Layout`, { timeout: 90_000 }, () => inWorld(width, {}, async (w, page) => {
  await openGroup(w, line); expect(await js(page, `[!!T127.groups(), !!T125.list(), T125.q("*", T127.place()).map(T125.own).find(Boolean) ?? ""]`), "groups, elements, the name on top").toEqual([false, true, element]);
})); }); };

/** Every place of the subject is walked once; then each line of the table must be there, in one place, with all its choices. */
export const rowTwo = (subject: string, places: string[]) => describe("1280px", () => { it(`T127.1 row 2: ${subject}: the same settings and choices as before, once each`, SLOW, async () => {
  const found: Found[] = [], done = new Set<string>(); for (const p of places) await inWorld(1280, {}, async w => { let at = p; if (!await go(w, p)) at = p.split(" / ")[0]!; if (done.has(at)) return; done.add(at); found.push(...await walk(w, p, "settings")); });
  for (const p of done) if (LAYOUT.includes(p) || p.includes(" / ")) await inWorld(1280, {}, async w => { found.push(...await walk(w, p, "items")); });
  const out: string[] = []; for (const s of TABLE[subject]!) out.push(...missing(s, found)); expect(out, `row 2 ${subject}:\n${out.join("\n")}`).toEqual([]);
}); });
const missing = (s: Setting, found: Found[]): string[] => {
  const [words, path, n, name, kind] = s; if (!path) { const k = found.filter(f => (name!.test(f.name) || f.opts.some(o => name!.test(o))) && f.opts.length >= n && (!kind || kind.test(f.kind))); return k.length ? [] : [`${words}: gone${n ? ` (${n} choices)` : ""}`]; }
  // A setting is the control whose use changes this path as often as any other: a choice, a switch or a text.
  const near = found.filter(f => !(/condition/.test(path.source) && /match/i.test(f.name)) /* one or all of the conditions */).map(f => ({ f, most: Math.max(0, ...Object.entries(f.paths).filter(([k]) => path.test(k)).map(([, v]) => v.length)), top: Math.max(0, ...Object.values(f.paths).map(v => v.length)) })).filter(x => x.most > (/list|choice|colour/.test(x.f.kind) ? 0 : 1) && (x.most === x.top || x.most > 2)), plain = near.some(x => !x.f.items) ? near.filter(x => !x.f.items) : near /* the second walk is for what an Add brings */, all = plain.some(x => !x.f.refused) ? plain.filter(x => !x.f.refused) : plain.slice(0, 1); // what a refused Save wanted counts only when nothing better is seen
  if (!all.length && name && found.some(f => name.test(f.name) && f.opts.length >= n && Object.values(f.paths).some(v => v.length > 1))) return [];
  if (!all.length) return [`${words}: gone (nothing stores ${path})`]; if (all.length > 1 && !/hide_on/.test(path.source) /* a switch for each screen */) return [`${words}: ${all.length} times: ${all.map(x => `${x.f.place}, ${x.f.name}`).join(" and ")}`];
  const { f, most } = all[0]!; return f.opts.length < n || f.kind !== "colour" && most < Math.ceil(n / 2) ? [`${words}: ${f.opts.length} of ${n} choices, ${most} stored: ${f.opts.join(", ")}`] : [];
};
