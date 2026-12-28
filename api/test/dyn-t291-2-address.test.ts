// T291.2: Launch, Activation, Sites: a site that is On says ‘Visitors open’ over a link, one that is Off ‘Address when On’ over plain words.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { LINE, UNSURE, heads, open, save, see, set, startRig, toSites, type Rig, type Site } from "./helpers/dyn-t234-rig";
import { draft, turnOff } from "./helpers/dyn-t246-steps";
import { settle } from "./helpers/dyn-t252-pieces";
import { noteRed } from "./helpers/dyn-t280";
for (const [name, x] of Object.entries({ LINE, UNSURE, draft, heads, judge, noteRed, open, picture, save, see, set, settle, startRig, toSites, turnOff })) if (typeof x === "undefined") throw new Error(`dyn-t291-2: ${name} is undefined`);

const N = JSON.stringify, ONWORD = "Visitors open", OFFWORD = "Address when On", whole = (site: Site, x: string) => `https://${site.toLowerCase()}.example${x}`;
type State = "ON" | "OFF";
interface T { r: Rig; place: string; width: number; faults: string[] }
interface Place { left: number; top: number; right: number; bottom: number }
interface Words extends Place { words: string; link: string; size: string; weight: string; colour: string; cut: string }
interface Look { names: Words[]; addresses: Words[]; lines: string[]; red: string[]; sideways: number }

/** What a person sees of one open row. The line Site name says ‘east.example’ alone: that is a name, no address. */
/** data-t291 marks what was found, for the tab key and the planted faults. */
const LOOK = (site: Site) => String.raw`
  const T = window.T234, px = n => Math.round(n * 10) / 10; document.querySelectorAll("[data-t291]").forEach(e => e.removeAttribute("data-t291"));
  const flat = e => (e.textContent || "").replace(/\s+/g, " ").trim(), row = [...T.root().querySelectorAll("*")].filter(e => T.seen(e) && !e.closest("script, style, option, svg, button, input, textarea, select") && T.inside(e, "${site}"));
  const deepest = L => L.filter(e => !L.some(o => o !== e && e.contains(o)));
  const cut = e => { const b = T.box(e); if (b.left < -0.5 || b.right > innerWidth + 0.5) return "it runs out of the window (" + px(b.left) + " to " + px(b.right) + " of " + innerWidth + ")";
    for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p), r = p.getBoundingClientRect(); if (s.display === "inline") continue;
      if (/hidden|clip/.test(s.overflowX) && (b.right > r.right + 1 || b.left < r.left - 1)) return "it is cut at the side" + (s.textOverflow === "ellipsis" ? " with …" : "");
      if (/hidden|clip/.test(s.overflowY) && b.bottom > r.bottom + 2) return "it is cut below"; } return ""; };
  const hex = c => "#" + (c.match(/[0-9.]+/g) || []).slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, "0")).join("");
  const read = (e, mark) => { e.setAttribute("data-t291", mark); const b = T.box(e), s = getComputedStyle(e), a = e.closest("a, [role=link], button, [role=button]") || e.querySelector("a, [role=link], button, [role=button]");
    return { words: flat(e), link: a ? a.href || a.tagName.toLowerCase() + " without an address" : "", size: s.fontSize, weight: s.fontWeight, colour: hex(s.color), cut: cut(e), left: px(b.left), top: px(b.top), right: px(b.right), bottom: px(b.bottom) }; };
  const names = deepest(row.filter(e => /visitors open|address when on/i.test(flat(e)) && flat(e).length < 60)), addresses = deepest(row.filter(e => /^(https?:\/\/)?[a-z]+\.example\//i.test(flat(e)) && flat(e).length < 200));
  return { names: names.map(e => read(e, "name")), addresses: addresses.map(e => read(e, "address")), lines: T.lines("${site}"), red: T.red(), sideways: document.documentElement.scrollWidth - innerWidth };`;
const look = (t: T, site: Site) => see(t.r.page, LOOK(site)) as Promise<Look>;

/** ON x and OFF x as the page of the batch gives them. */
function measure(L: Look, state: State, x: string): string[] {
  const out: string[] = [], word = state === "ON" ? ONWORD : OFFWORD, names = L.names.map(n => n.words), [n] = L.names, [a] = L.addresses;
  if (N(names) !== N([word])) out.push(`the name over the address is ${N(names)} instead of ${N([word])}`);
  if (state === "OFF" && L.lines.some(l => /visitors open/i.test(l))) out.push("‘Visitors open’ stands in the row of a site that is Off");
  if (N(L.addresses.map(y => y.words)) !== N([x])) out.push(`the address is ${N(L.addresses.map(y => y.words))} instead of ${N([x])}`);
  if (a?.cut) out.push(`the address isn't whole: ${a.cut}`);
  if (a && state === "ON" && a.link !== x) out.push(`the address is no link to ${x}: ${a.link || "plain words"}`);
  if (a && state === "OFF" && a.link) out.push(`the address is a link: ${a.link}`);
  if (a && n && (a.top < n.bottom - 3 || a.top > n.bottom + 20)) out.push(`the address doesn't stand under its name (name ${n.top} to ${n.bottom}, address from ${a.top})`);
  return out;
}
/** From the box Address with the tab key to the row's Save: does it stop at the address? */
async function tabStops(t: T, site: Site): Promise<{ stops: boolean; way: string[] }> {
  const p = t.r.page; if (!await see(p, `T234.mark(T234.field("${site}", "Address"), "tab")`)) throw new Error(`no box Address in ${site}'s row`);
  await p.locator("[data-t234-tab]").focus(); const way: string[] = []; let stops = false;
  for (let i = 0; i < 12; i++) {
    await p.keyboard.press("Tab");
    const f = await see(p, `const e = document.activeElement, a = document.querySelector("[data-t291=address]"); return { at: !!a && !!e && e !== document.body && (e.contains(a) || a.contains(e)), name: e ? (e.getAttribute("aria-label") || e.innerText || e.tagName).replace(/\\s+/g, " ").trim().slice(0, 40) : "", mine: !!e && T234.siteOf(e) === "${site}" }`) as { at: boolean; name: string; mine: boolean };
    if (!f.mine) break; way.push(f.name); stops ||= f.at; if (f.name === "Save") break;
  }
  return { stops, way };
}
/** The row is opened (the page may still be loading itself anew), then looked at; nothing here ends the trial. */
async function stands(t: T, site: Site, when: string, state: State, path: string, beside = ""): Promise<void> {
  const x = whole(site, path), bad: string[] = []; let seen = "";
  try {
    for (const end = Date.now() + 9000; ;) { try { await open(t.r.page, site); break; } catch (e) { if (Date.now() > end) throw e; await t.r.page.waitForTimeout(300); } }
    await settle(t.r.page); const L = await look(t, site), tab = await tabStops(t, site); bad.push(...measure(L, state, x));
    if (tab.stops !== (state === "ON")) bad.push(`the tab key ${tab.stops ? "stops" : "doesn't stop"} at the address (${N(tab.way)})`);
    if (beside && !(L.lines.includes(beside) && L.red.includes(beside))) bad.push(`the red line ${N(beside)} doesn't stand in the row: ${N(L.lines).slice(0, 500)}`);
    seen = `${N(L.names.map(n => n.words))} over ${N(L.addresses.map(a => [a.words, a.link ? "link to " + a.link : "plain"]))}, tab ${tab.stops ? "stops" : "goes by"}, head ${(await heads(t.r.page))[site]?.state ?? "none"}, stored ${t.r.stored(site).raw.slice(0, 120)}`;
  } catch (e) { bad.push("not looked at: " + String(e).slice(0, 500)); }
  process.stdout.write(`T291 | ${t.place} | ${t.width} | ${site}, ${when} | wanted ${state} ${x}${beside && ` beside ${N(beside)}`} | seen ${seen || "nothing"} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}\n`);
  t.faults.push(...bad.map(b => `${site}, ${when}: ${b}`));
}
async function trial(place: string, width: number, go: (t: T) => Promise<void>): Promise<void> {
  const t: T = { r: await startRig(width), place, width, faults: [] };
  try { await go(t).catch(e => { t.faults.push("ended: " + String(e).slice(0, 900)); }); } finally { await t.r.close(); }
  expect(t.faults, `${place} at ${width}:\n${t.faults.join("\n")}\n`).toEqual([]);
}
/** One line of the table: what is pressed, then what stands there and what is stored. */
type Line = [when: string, press: (r: Rig) => Promise<unknown>, state: State, path: string, stored: boolean, beside?: string];
const none = async () => {};
const TABLE: { place: string; site: Site; lines: Line[] }[] = [
  { place: "T291.2 row 1 West", site: "West", lines: [
    ["never On", none, "OFF", "/lg", false],
    ["switch On, not saved", r => set(r.page, "West", { on: true }), "OFF", "/lg", false],
    ["On with w1 saved", async r => { await set(r.page, "West", { address: "w1" }); await save(r, "West"); }, "ON", "/lg/w1", true],
    ["switch Off, not saved", r => set(r.page, "West", { on: false }), "ON", "/lg/w1", true],
    ["Off saved, no reload", r => save(r, "West"), "OFF", "/lg/w1", false],
    ["w2 saved while Off", async r => { await set(r.page, "West", { address: "w2" }); await save(r, "West"); }, "OFF", "/lg/w2", false],
    ["after the reload", r => r.reload(), "OFF", "/lg/w2", false]] },
  { place: "T291.2 row 1 East", site: "East", lines: [
    ["On at join", none, "ON", "/lg/join", true],
    ["Deactivate, Turn off", r => turnOff(r, "East"), "OFF", "/lg/join", false],
    ["On saved", async r => { await set(r.page, "East", { on: true }); await save(r, "East"); }, "ON", "/lg/join", true],
    ["Status, Draft, back to Sites", async r => { await draft(r); await toSites(r.page); }, "OFF", "/lg/join", false]] },
  { place: "T291.2 row 2 a", site: "West", lines: [
    ["On with w1, the Save is lost", async r => { await set(r.page, "West", { on: true, address: "w1" }); r.loseNext(); await save(r, "West", { once: true }); }, "OFF", "/lg", false, UNSURE],
    ["Save again", r => save(r, "West"), "ON", "/lg/w1", true]] },
  { place: "T291.2 row 2 b", site: "West", lines: [
    ["On with w1, answered 412", async r => { await set(r.page, "West", { on: true, address: "w1" }); await r.refuse(true, 412); await save(r, "West", { once: true }); }, "OFF", "/lg", false, LINE],
    ["Deactivate, Turn off", async r => { await r.refuse(false); await turnOff(r, "West"); }, "OFF", "/lg", false]] },
  { place: "T291.2 row 2 c", site: "East", lines: [
    ["the Off Save is lost", async r => { await set(r.page, "East", { on: false }); r.loseNext(); await save(r, "East", { once: true }); }, "ON", "/lg/join", true, UNSURE]] },
];
async function walk(t: T, site: Site, lines: Line[]) {
  for (const [when, press, state, path, on, beside] of lines) {
    await press(t.r).catch(e => { t.faults.push(`${site}, ${when}: pressed, but ${String(e).slice(0, 500)}`); });
    if (t.r.stored(site).on !== on) t.faults.push(`SET-UP: ${site}, ${when}: stored is ${t.r.stored(site).raw}, wanted ${on ? "On" : "Off"}`);
    await stands(t, site, when, state, path, beside);
  }
}

// ---- THE PICTURES
/** Scrolls to what `x` finds, in the middle of the window. */
const middle = async (t: T, x: string) => { await see(t.r.page, `const e = (() => { ${x} })(); if (!e) throw new Error("nothing to scroll to"); e.scrollIntoView({ block: "center" }); return true;`); await settle(t.r.page); };
async function shoot(t: T, screen: string) {
  const p = t.r.page, dir = process.env.DESIGN_PICS; if (dir) mkdirSync(join(dir, "states"), { recursive: true });
  await picture(p, screen).catch(e => { t.faults.push(`picture ${screen}: ${String(e).slice(0, 300)}`); });
  await see(p, `T234.root().setAttribute("data-t291-root", ""); return true;`);
  const L = await judge(p, { root: "[data-t291-root]", content: `a[href^="https://"], [data-t291=address]` }).catch(e => [{ rule: "not judged", says: String(e).slice(0, 300) }]);
  for (const f of L.slice(0, 40)) process.stdout.write(`T291 OLD LOOK | ${screen} | ${t.width} | ${f.rule}: ${f.says}\n`);
}
/** East On and West Off, both open. */
async function launchSite(t: T) {
  const p = t.r.page; await open(p, "East"); await open(p, "West");
  if (!await see(p, `!!T234.field("East", "Address") && !!T234.field("West", "Address")`)) t.faults.push("SET-UP: East and West don't stand open together");
  const e = await look(t, "East"), w = await look(t, "West"), bad = [...measure(e, "ON", whole("East", "/lg/join")).map(x => "East: " + x), ...measure(w, "OFF", whole("West", "/lg")).map(x => "West: " + x)];
  // The look the page gives: the name like the other names, the address in the text colour, both where the link's stand.
  const [en, ea, wn, wa] = [e.names[0], e.addresses[0], w.names[0], w.addresses[0]], font = (x: Words) => `${x.size} ${x.weight} ${x.colour}`;
  if (wn && font(wn) !== "10.5px 600 #6b7486") bad.push(`West's name is ${font(wn)} instead of 10.5px 600 #6b7486`);
  if (wa && font(wa) !== "11.5px 400 #1a1f36") bad.push(`West's address is ${font(wa)} instead of 11.5px 400 #1a1f36`);
  if (en && ea && wn && wa) for (const [what, a, b] of [["left of the name", en.left, wn.left], ["left of the address", ea.left, wa.left], ["the address below its name", ea.top - en.top, wa.top - wn.top], ["the address's height", ea.bottom - ea.top, wa.bottom - wa.top]] as const)
    if (Math.abs(a - b) > 1) bad.push(`${what}: East ${a}, West ${b}`);
  await middle(t, `const h = T234.head("West"), s = T234.button("West", "Save"); let row = h; while (row && !row.contains(s)) row = row.parentElement; const a = document.querySelector("[data-t291=address]"); return row && row.getBoundingClientRect().height < innerHeight - 120 ? row : a;`);
  await shoot(t, "launch-site");
  process.stdout.write(`T291 | ${t.place} | ${t.width} | wanted East ON /lg/join, West OFF /lg, the same place and height | seen ${N([en, ea, wn, wa].map(x => x && [x.words, font(x), x.link || "plain"]))} | ${bad.join("; ") || "ok"}\n`); t.faults.push(...bad);
}
/** West's On Save lost, scrolled to West's Save: all of the row whole, Save, Deactivate and the red line free. */
async function siteFull(t: T) {
  const p = t.r.page; await open(p, "East"); await set(p, "West", { on: true, address: "w1" }); t.r.loseNext(); await save(t.r, "West", { once: true }); await open(p, "East"); await open(p, "West");
  await middle(t, `return T234.button("West", "Save");`); const L = await look(t, "West"), bad = measure(L, "OFF", whole("West", "/lg"));
  bad.push(...await see(p, `const T = T234, out = [], line = [...T.root().querySelectorAll("*")].filter(e => T.seen(e) && T.own(e) === ${N(UNSURE)} && T.inside(e, "West"))[0];
    for (const [w, e] of [["Save", T.button("West", "Save")], ["Deactivate", T.button("West", "Deactivate")], ["the red line", line]]) { if (!e) { out.push(w + " isn't there"); continue; }
      const r = T.box(e); if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) { out.push(w + " isn't whole in the window"); continue; }
      for (const [x, y] of [[r.left + 1, r.top + r.height / 2], [r.right - 1, r.top + r.height / 2], [r.left + r.width / 2, r.top + 1], [r.left + r.width / 2, r.bottom - 1]]) { const o = document.elementFromPoint(x, y); if (!o || !(e.contains(o) || o.contains(e))) { out.push(w + " is covered by " + (o ? o.tagName + " " + T.own(o) : "nothing")); break; } } }
    for (const e of [...T.root().querySelectorAll("*")].filter(e => T.seen(e) && T.own(e) && T.inside(e, "West") && !e.closest("option, svg, script, style"))) { const r = T.box(e), s = getComputedStyle(e);
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || /hidden|clip/.test(s.overflowX) && s.display !== "inline" && e.scrollWidth > e.clientWidth + 1) out.push("the line " + JSON.stringify(T.own(e)) + " isn't whole"); }
    return out;`) as string[]);
  if (L.sideways > 1) bad.push(`the page is ${L.sideways} px wider than the window`);
  await shoot(t, "states/state-site-full");
  process.stdout.write(`T291 | ${t.place} | ${t.width} | wanted OFF /lg, every line whole, Save, Deactivate and the red line free | ${bad.join("; ") || "so"}\n`); t.faults.push(...bad);
}

// ---- THE PLANTED FAULTS: each once, the row's own measure must turn red with its own finding, and go back.
const NAME = `document.querySelector("[data-t291=name]")`, ADDRESS = `document.querySelector("[data-t291=address]")`;
const word = (to: string) => `const n = [...${NAME}.childNodes].find(x => x.nodeType === 3 && x.data.trim()), was = n.data; n.data = ${N(to)}; window.t291undo = () => { n.data = was; };`;
const FAULTS: { what: string; site: Site; state: State; path: string; code: string; red: RegExp }[] = [
  { what: "‘Visitors open’ at West Off", site: "West", state: "OFF", path: "/lg", red: /^‘Visitors open’ stands/, code: word(ONWORD) },
  { what: "the address of West Off as a link", site: "West", state: "OFF", path: "/lg", red: /^the address is a link/, code: `const e = ${ADDRESS}, a = document.createElement("a"); a.href = "https://west.example/lg"; a.append(...e.childNodes); e.append(a); window.t291undo = () => { e.append(...a.childNodes); a.remove(); };` },
  { what: "‘Address when On’ at East On", site: "East", state: "ON", path: "/lg/join", red: /^the name over the address is/, code: word(OFFWORD) },
  { what: "the plain address cut with …", site: "West", state: "OFF", path: "/lg", red: /^the address isn't whole/, code: `const e = ${ADDRESS}, was = e.getAttribute("style"); for (const [k, v] of Object.entries({ display: "block", width: "60px", "min-width": "0", overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" })) e.style.setProperty(k, v, "important"); window.t291undo = () => { if (was === null) e.removeAttribute("style"); else e.setAttribute("style", was); };` },
];
async function planted(t: T) {
  const p = t.r.page;
  for (const f of FAULTS) {
    await open(p, f.site); const x = whole(f.site, f.path), clean = measure(await look(t, f.site), f.state, x);
    await see(p, `${f.code} return true;`); await settle(p); const red = measure(await look(t, f.site), f.state, x).find(y => f.red.test(y));
    await see(p, `window.t291undo(); return true;`); await settle(p); const after = measure(await look(t, f.site), f.state, x), had = clean.some(y => f.red.test(y));
    process.stdout.write(`T291 | ${t.place} | ${t.width} | ${f.what} | wanted red, then as before | ${red ? "red: " + red : "NOT SEEN"}${had ? " (the page had it already)" : ""}\n`);
    if (red) noteRed("Words", "launch-site", t.width, f.what, red); else t.faults.push(`the measure doesn't see: ${f.what}`);
    if (N(after) !== N(clean)) t.faults.push(`${f.what} wasn't taken out: ${N(after)} instead of ${N(clean)}`);
  }
}
describe("T291.2 the address of a site that is Off", () => {
  for (const width of [390, 1280]) {
    for (const row of TABLE) it(`${row.place} at ${width}`, () => trial(row.place, width, t => walk(t, row.site, row.lines)), 115_000);
    it(`picture launch-site at ${width}`, () => trial("picture launch-site", width, launchSite), 115_000);
    it(`picture state-site-full at ${width}`, () => trial("picture state-site-full", width, siteFull), 115_000);
    it(`planted faults of the address at ${width}`, () => trial("planted faults of the address", width, planted), 115_000);
  }
});
