// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T128 set-up: Cover (East, West, one empty page each) with its routing rules, a gate over every request of the editor, and a person's
// eyes and hands on Screens. Everything is found by role, name, words and place; all words stand at the top here.
import type { Page } from "playwright";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { noteBreak } from "./cms-design";
import { expect } from "vitest";
export type { Obj };

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const WINTER = "Winter campaign from Facebook", LONG = "M".repeat(80);
export const L = {
  refused: "Not saved. Try again.", unsure: "Save not confirmed. Try again.", other: "Changed in another window. Copy your change, reload, then save again.",
  notLoaded: "Rules not loaded. Reload the page.", noName: "Enter a rule name.", noField: "Choose what the condition looks at.", noAction: "Switch on at least one action.",
};
/** Words of the server, the browser or the program: none of them is ever shown. */
export const FOREIGN = /zebra|failed to fetch|load failed|network ?error|validation failed|is required|unexpected (token|end)|\((400|404|409|500|503)\)|bad_request|conditions_json|rule_name|force_offer|undefined|\[object|could not/i;
export const ACTIONS = { target: "Target funnel", tag: "Traffic tag", only: "Only this offer", multiplier: "FB multiplier", percent: "Redirect %", redirect: "Redirect target" };
export const MORE = [ACTIONS.multiplier, ACTIONS.percent, ACTIONS.redirect];

export const EYES = String.raw`window.T128 = (() => {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const CLICK = "button, a[href], summary, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=switch], label", SW = "[role=switch], input[type=checkbox], [role=menuitemcheckbox]";
  const clean = t => (t || "").replace(/[‹›▶►▸▾▼▴▲⌄✓✔●○◷◔⎘✎✖✕×\u270E\uFE0E\uFE0F]/g, " ").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), text = e => clean(e.innerText), spoken = e => clean(e.getAttribute("aria-label") || e.title) || text(e);
  const q = (s, root) => root === null ? [] : [...(root || document).querySelectorAll(s)].filter(seen), box = e => e.getBoundingClientRect();
  const mark = (k, e) => { for (const x of document.querySelectorAll('[data-t128="' + k + '"]')) if (x !== e) x.removeAttribute("data-t128"); if (e) e.setAttribute("data-t128", k); return e || null; };
  const hit = e => { for (const x of document.querySelectorAll("[data-t128-hit]")) x.removeAttribute("data-t128-hit"); if (e) e.setAttribute("data-t128-hit", ""); return !!e; };
  const is = (e, w) => w.test(text(e)) || w.test(spoken(e)), press = (w, root) => q(CLICK, root).filter(e => is(e, w));
  const after = (a, b) => !!(a.compareDocumentPosition(b) & 4), leaf = e => ![...e.children].some(c => seen(c) && text(c) === text(e));
  const holder = lists => { if (lists.some(l => !l.length)) return null; let best = null; for (const a of lists[0]) for (let p = a; p && p !== document.documentElement; p = p.parentElement) if (lists.every(l => l.some(e => p.contains(e)))) { if (!best || best.contains(p)) best = p; break; } return best; };
  const dialog = () => mark("dialog", q("dialog[open], [role=dialog], [role=alertdialog]").pop() || (() => { const c = press(/^Cancel$/).pop(); if (!c) return null; let p = c.parentElement; while (p.parentElement !== document.body && !q("input, h1, h2, h3, h4", p).length) p = p.parentElement; return p; })());
  const outside = e => !e.closest("dialog, [role=dialog], [role=alertdialog]");
  const head = () => q("*").find(e => /^routing rules$/i.test(own(e)) && outside(e)) || null, plus = () => press(/^\+ ?(New )?rule$/i).find(outside) || null;
  const rail = () => { const h = head(), p = plus(); return mark("rail", h && p ? holder([[h], [p]]) : null); };
  /** Inside a menu that lies over the card; the former row of buttons in the card is none. */
  const inMenu = e => { if (e.closest("[role=menu], .menu")) return true; for (let p = e; p && !p.matches("[data-t128=rail]") && p !== document.body; p = p.parentElement) if (/^(absolute|fixed)$/.test(getComputedStyle(p).position) && /Edit/.test(p.innerText) && /Duplicate/.test(p.innerText)) return true; return false; };
  const norm = t => clean(t).replace(/^\d+ ?·? ?/, "");
  const heads = names => { const r = rail(); return r ? q("*", r).filter(e => !inMenu(e) && names.some(n => norm(own(e)) === n || norm(text(e)) === n || own(e) === n || e.title === n && n.startsWith(norm(text(e)).replace(/…$/, "")) && text(e))).filter((e, i, all) => !all.some(x => x !== e && e.contains(x))) : []; };
  /** The cards, by the rule's name in them: the first bordered box around it, else the biggest thing that holds no other. */
  const cards = names => { const all = heads(names), r = rail(), h = head(), p = plus(); return all.map(e => { let c = e, last = e; while (c.parentElement && c.parentElement !== r.parentElement && !all.some(o => o !== e && c.parentElement.contains(o)) && !c.parentElement.contains(p) && !c.parentElement.contains(h)) { c = c.parentElement; last = c; const s = getComputedStyle(c); if (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderTopLeftRadius) >= 6 && box(c).width > 150) break; } const n = names.find(n => norm(own(e)) === n || norm(text(e)) === n || own(e) === n || e.title === n); return { e: last, head: e, name: n }; }); };
  const card = (n, names, nth = 0) => mark("card", cards(names).filter(c => c.name === n)[nth]?.e);
  /** What a card says without the menu under it. */
  const says1 = c => clean([...function* walk(e) { for (const n of e.childNodes) if (n.nodeType === 3) { if (seen(n.parentElement)) yield n.data; } else if (n.nodeType === 1 && !inMenu(n) && !n.matches("script, style, select, svg")) { yield " "; yield* walk(n); } }(c)].join(""));
  const rgb = c => { const m = c.match(/[\d.]+/g).map(Number); return m[3] === 0 ? "" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  const read = names => cards(names).map(c => { const s = getComputedStyle(c.head), all = q("*", c.e).filter(e => !inMenu(e)), state = all.find(e => /^(On|Off)$/.test(own(e))), line = all.filter(e => /→/.test(e.innerText) && !text(e).includes(c.name)).pop(), small = all.filter(e => { const r = box(e); return !text(e) && Math.abs(r.width - r.height) < 2 && r.width >= 4 && r.width <= 12; })[0];
    return { name: c.name, says: says1(c.e), high: Math.round(box(c.e).height), top: Math.round(box(c.e).top), corner: getComputedStyle(c.e).borderTopLeftRadius, title: c.head.title || c.e.title || [...c.e.querySelectorAll("[title]")].map(x => x.title).find(t => t.includes(c.name)) || "", cut: c.head.scrollWidth > c.head.clientWidth + 1, dots: s.textOverflow, bold: s.fontWeight,
      state: state ? own(state) : "", stateColour: state ? rgb(getComputedStyle(state).color) : "", dot: small ? rgb(getComputedStyle(small).backgroundColor) : "", line: line ? text(line) : "", lineColour: line ? rgb(getComputedStyle(line).color) : "", lineSize: line ? parseFloat(getComputedStyle(line).fontSize) : 0,
      amber: all.filter(e => own(e) && rgb(getComputedStyle(e).color) === "#8a5a00" && /[a-z]/i.test(own(e))).map(text), controls: q("button, a, select, input, " + SW, c.e).filter(e => !inMenu(e) && e !== c.head && !e.contains(c.head)).map(e => spoken(e) || e.tagName) }; });
  /** The menu of a card; before this batch the row of buttons in the card itself. */
  const menu = c => { const mineOf = e => { if (!c || c.contains(e)) return true; const m = e.closest("[role=menu], .menu") || e.parentElement, a = box(m), b = box(c); return a.top >= b.top && a.top <= b.bottom + 12 && a.left < b.right && a.right > b.left; };
    const E = press(/^Edit/).filter(outside).filter(mineOf), D = press(/^Duplicate/).filter(outside), X = press(/^Delete/).filter(outside).concat(c ? press(/^Delete/, c) : []); if (!E.length || !D.length) return null; const m = E[0].closest("[role=menu], .menu"); if (m) return mark("menu", m); const inside = c && c.contains(E.find(e => c.contains(e)) || null) ? holder([E.filter(e => c.contains(e)), D.filter(e => c.contains(e)), X.filter(e => c.contains(e))]) : holder([E, D, X]); return mark("menu", inside); };
  const menus = () => new Set(press(/^Edit/).filter(outside).map(e => e.closest("[role=menu], .menu") || e.parentElement)).size;
  const switchIn = (re, root) => { const S = q(SW, root); const byName = S.find(e => is(e, re) || [...(e.labels || [])].some(l => re.test(text(l)))); if (byName) return byName; const l = q("*", root).filter(e => re.test(own(e)))[0]; if (!l) return null; for (let p = l; p && p !== root.parentElement; p = p.parentElement) { const f = q(SW, p); if (f.length) return f.length === 1 ? f[0] : f.filter(s => after(l, s))[0] || f[0]; } return null; };
  const on = e => e ? e.getAttribute("aria-checked") === "true" || e.checked === true : null;
  const drawn = e => { if (!e) return ""; const a = getComputedStyle(e, "::after"), r = box(e), w = parseFloat(a.width), h = parseFloat(a.height); if (e.matches("button, [role=menuitemcheckbox]") && Math.abs(w - 26) < .6) return Math.round(w) + "x" + Math.round(h); const inner = [e, ...e.querySelectorAll("*")].map(box).find(x => Math.abs(x.width - 26) < .6); return inner ? Math.round(inner.width) + "x" + Math.round(inner.height) : Math.round(r.width) + "x" + Math.round(r.height); };
  const BOX = "input:not([type=hidden], [type=checkbox], [type=radio]), select, textarea";
  /** The box of a name: by its own label, else the next box behind the words. */
  const field = (re, root = dialog()) => { const F = q(BOX, root), named = F.find(e => re.test(clean(e.getAttribute("aria-label"))) || [...(e.labels || [])].some(l => re.test(text(l)) || re.test(own(l)))); if (named) return named; const l = q("*", root).find(e => re.test(own(e))); return l ? F.find(e => after(l, e)) || null : null; };
  const conditions = () => { const d = dialog(), F = q(BOX, d); return F.filter(e => e.matches("select") && [...e.options].some(o => /^UTM Source$/.test(clean(o.text)))).map((what, i, all) => { const rest = F.filter(e => after(what, e) && !(all[i + 1] && !after(e, all[i + 1]))); const how = rest.find(e => e.matches("select") && [...e.options].some(o => /^is\b/.test(clean(o.text)))); return { what, how, value: rest.find(e => e.matches("input") && how && after(how, e)) || null, custom: rest.find(e => e.matches("input") && (!how || !after(how, e))) || null }; }); };
  const chosen = s => s ? s.matches("select") ? clean(s.selectedOptions[0]?.text) : s.value : null;
  const readConditions = () => conditions().map(c => [chosen(c.what), chosen(c.how), chosen(c.value)]);
  const WORDS = { target: /^Target funnel/, tag: /^Traffic tag/, only: /^(Present )?only this offer/i, multiplier: /^FB multiplier/, percent: /^Redirect %/, redirect: /^Redirect target/ };
  const actions = () => { const d = dialog(), out = {}; for (const [k, re] of Object.entries(WORDS)) { const s = switchIn(re, d), l = q("*", d).filter(e => re.test(own(e)))[0]; if (!l) { out[k] = null; continue; } const next = q("*", d).filter(e => after(l, e) && Object.entries(WORDS).some(([o, r]) => o !== k && r.test(own(e))) || /^More actions/.test(own(e)) && after(l, e))[0]; const b = q(BOX, d).find(e => after(l, e) && (!next || after(e, next)) && !e.disabled); out[k] = { on: on(s), size: drawn(s), value: b ? chosen(b) : null, box: !!b }; } return out; };
  const actionBox = k => { const d = dialog(), l = q("*", d).filter(e => WORDS[k].test(own(e)))[0]; return l ? q(BOX, d).find(e => after(l, e)) : null; };
  const bar = () => q("button, [role=radio]", dialog()).filter(e => /^Match (all|any)$/i.test(text(e))).map(e => ({ e, name: text(e), on: getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)" }));
  const mains = () => q("button", dialog()).filter(e => getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)" && !e.matches("[aria-pressed], [role=radio], [role=tab], [role=switch]") && !/^Match /i.test(text(e))).map(text);
  /** The window itself: the first white box around Save rule that also holds the name. */
  const panel = () => { const d = dialog(), n = field(/^Rule name/, d); let p = press(/^Save rule$/, d)[0]; while (p && p !== document.body && !(n && p.contains(n) && getComputedStyle(p).backgroundColor === "rgb(255, 255, 255)")) p = p.parentElement; return p === document.body ? null : mark("window", p); };
  /** The first ground behind a condition that isn't the window's white. */
  const pale = c => { for (let p = c && c.what.parentElement; p && p !== panel(); p = p.parentElement) { const g = rgb(getComputedStyle(p).backgroundColor); if (g && g !== "#ffffff") return g; } return ""; };
  /** How far a line stands from a box: under or over it, on its width. */
  const near = (t, e) => { const l = at(t)[0]; if (!l || !e) return null; const a = box(l), b = box(e); return a.right < b.left || a.left > b.right ? 999 : Math.round(Math.max(a.top - b.bottom, b.top - a.bottom, 0)); };
  /** A name cut with …: the box that cuts it lies inside its card and beside the state. */
  const cutFits = (n, names) => cards(names).filter(c => c.name === n).every(c => { let p = c.head; while (p !== c.e && getComputedStyle(p).textOverflow !== "ellipsis") p = p.parentElement; const s = q("*", c.e).find(e => /^(On|Off)$/.test(own(e))), a = box(p), b = box(c.e); return p !== c.e && a.left >= b.left && a.right <= b.right && (!s || a.right <= box(s).left + 1); });
  /** What stands there in the person's own words: line 2 of each card and the last line of the window. */
  const ownLines = names => cards(names).flatMap(c => q("*", c.e).filter(e => !inMenu(e) && /→/.test(e.innerText) && !e.contains(c.head))).concat(dialog() ? q("*", dialog()).filter(e => /^(When|For) .*\.$/.test(text(e)) && !q("button, input, select", e).length) : []);
  const pageSays = root => [...new Set(q("*", root || document.body).filter(e => own(e) && !e.closest("option, svg, script, style")).map(text))].filter(t => t.length < 300);
  const at = t => q("body *").filter(e => !e.closest("option, svg, script, style") && (text(e) === t || own(e) === t) && ![...e.children].some(c => seen(c) && text(c) === t));
  return { seen, own, text, spoken, q, box, mark, hit, is, press, holder, dialog, head, plus, rail, cards, card, read, menu, menus, switchIn, on, drawn, field, conditions, readConditions, actions, actionBox, bar, mains, pageSays, at, rgb, WORDS, panel, pale, near, cutFits, ownLines, inMenu };
})();`;

export type Reply = "empty" | "unreadable" | "cut" | "letters" | "400" | "404" | "field" | "409" | "500" | "503" | "lost" | "dropped" | "silence" | "late";
export interface Rule extends Obj { public_id: string; rule_name: string; priority: number; status: string }
export interface World {
  page: Page; kit: Awaited<ReturnType<typeof openKit>>; quote: string; west: { id: number; public_id: string }; offer: { id: number; offer_name: string }; url: string;
  writes: { method: string; path: string; body: string }[]; asked: string[]; accept: boolean; late: (() => Promise<unknown>)[];
  answer: { as: Reply; times: number } | null; reads: Reply | null; blind: { on: boolean }; hold: boolean; held: (() => void)[]; readCount: number;
  rules(): Rule[]; names(): string[]; close(): Promise<void>;
}
export interface Options { many?: boolean; none?: boolean; long?: boolean; twins?: boolean; stored?: "percent" | "multiplier"; strange?: boolean }
const when = (field: string, value: string) => ({ groups: [{ field, op: "eq", value }] });

export async function addRule(w: Pick<World, "kit" | "quote">, r: Obj): Promise<Rule> { return await w.kit.send("POST", `/quotes/${w.quote}/routing-rules`, r) as Rule; }
export async function startWorld(width: number, o: Options = {}): Promise<World> {
  const kit = await openKit(), db = kit.database;
  // One active offer: a real one of the fixture, its name read there. East's auction holds none.
  const offer = db.prepare("SELECT id, offer_name FROM leadgen_offers WHERE status='active' AND activity='Insurance' AND vertical='Home' ORDER BY id LIMIT 1").get();
  db.prepare("UPDATE leadgen_offers SET status='paused' WHERE status='active' AND id <> ?").run(offer.id);
  const q = await kit.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", activity: "Insurance", verticals: ["Home"], status: "draft" }), quote = String(q.public_id);
  const west = await kit.send("POST", `/quotes/${quote}/funnels`, { funnel_name: "West" });
  for (const v of [q.funnels[0].variants[0], west.variants[0]]) await kit.send("PUT", "/variants/" + v.public_id, { pages: [{ slots: [] }] });
  await markNewerEngine(db);
  const auction = db.prepare("SELECT * FROM leadgen_auctions ORDER BY id LIMIT 1").get(); delete auction.id; Object.assign(auction, { public_id: "lga_00000000000000000000000128", auction_name: "Cover auction", quote_id: q.id, backfill_source_offer_id: null });
  db.prepare(`INSERT INTO leadgen_auctions (${Object.keys(auction).join(",")}) VALUES (${Object.keys(auction).map(() => "?").join(",")})`).run(...Object.values(auction));
  db.prepare("UPDATE leadgen_funnel_variants SET auction_id = (SELECT id FROM leadgen_auctions WHERE public_id = 'lga_00000000000000000000000128') WHERE public_id = ?").run(q.funnels[0].variants[0].public_id);
  const at = { kit, quote }, add = (r: Obj) => addRule(at, r);
  if (!o.none) await add({ rule_name: o.long ? LONG : WINTER, priority: 1, conditions_json: when("utm_source", "facebook"), feed_name: "winter" });
  const to = { target_funnel_id: west.id }, only = { force_offer_id: offer.id };
  if (o.many) for (const [i, [rule_name, field, value, act, status]] of ([["Morning news", "utm_source", "alpha", to, "active"], ["Evening news", "utm_source", "bravo", only, "active"], ["Weekend", "utm_source", "charlie", to, "disabled"], ["Garden", "utm_source", "delta", only, "active"], ["Holiday", "utm_campaign", "echo", to, "active"], ["Market", "utm_source", "foxtrot", only, "disabled"]] as const).entries()) await add({ rule_name, priority: i + 2, status, conditions_json: when(field, value), ...act });
  // A rule on an answer that no funnel asks for: the one rule today's cards call unreachable. Another rule never hides one (base run 52057888144).
  if (o.twins) { await add({ rule_name: "Moon", priority: 2, conditions_json: when("utm_source", "bing"), ...to }); db.prepare("UPDATE leadgen_quote_routing_rules SET conditions_json = ? WHERE rule_name = 'Moon'").run(JSON.stringify(when("moon_phase", "full"))); }
  // The server refuses a percent without its target, so it is put into the table: opened only. The multiplier can be saved again.
  if (o.stored) db.prepare(`UPDATE leadgen_quote_routing_rules SET ${o.stored === "percent" ? "redirect_pct = 20" : "value_multiplier = 1.5"} WHERE quote_id = ?`).run(q.id);
  if (o.strange) db.prepare("UPDATE leadgen_quote_routing_rules SET conditions_json = ? WHERE quote_id = ?").run(JSON.stringify({ groups: [{ field: "utm_source", op: "eq", value: "facebook" }, { field: "moon_phase", op: "eq", value: "full" }] }), q.id);
  const DB = kit.env.DB, blind = { on: false };
  kit.env.DB = new Proxy(DB, { get: (t, k) => k !== "prepare" ? typeof t[k] === "function" ? t[k].bind(t) : t[k] : (sql: string) => { if (blind.on && /SELECT[\s\S]*FROM\s+leadgen_quote_routing_rules/i.test(sql)) { const no = () => Promise.reject(new Error("zebra: the table can't be read")), s = { bind: () => s, all: no, first: no, run: no, raw: no }; return s; } return t.prepare(sql); } });
  const known = new Set<string>(); // also the names of rules deleted meanwhile: their card may still stand
  const w = { kit, quote, west: { id: west.id, public_id: west.public_id }, offer, url: `${EDITOR}/admin/leadgen/quotes/${quote}/edit`, writes: [], asked: [], accept: true, late: [], answer: null, reads: null, blind, hold: false, held: [], readCount: 0,
    rules: () => db.prepare("SELECT * FROM leadgen_quote_routing_rules WHERE quote_id = ? ORDER BY priority, id").all(q.id).map(r => ({ ...r, conditions: JSON.parse(r.conditions_json) })),
    names: () => { for (const r of (w as World).rules()) known.add(r.rule_name); return [...known]; },
    async close() { for (const h of w.held.splice(0)) h(); await kit.close(); } } as unknown as World;
  w.names(); w.page = await gate(w, width);
  return w;
}
/** One more window of the editor over the same store, behind the same gate. */
export async function gate(w: World, width: number): Promise<Page> {
  const { kit } = w, page = await kit.open(width, width < 800 ? 844 : 900);
  page.removeAllListeners("dialog"); page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); (d.type() === "beforeunload" || w.accept ? d.accept() : d.dismiss()).catch(() => {}); });
  page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message.slice(0, 300) + "\n"); });
  await page.addInitScript(EYES);
  await page.route("**/*", async route => {
    const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method(), body = r.postData();
    if (url.origin !== EDITOR) return route.fallback();
    if (!/^\/(api\/)?admin\//.test(url.pathname)) { // fonts and page scripts: the whole worker, as an operator's browser meets it
      const res = await app.fetch(new Request(url.href, { headers: r.headers() }), { ...kit.env, ADMIN_HOST: url.hostname } as never, ctxCapture().ctx as never);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    }
    const ours = url.pathname.startsWith(API) && /\/routing-rules\b/.test(path), write = ours && method !== "GET";
    if (!ours) return route.fallback();
    if (write) w.writes.push({ method, path: url.pathname.slice(API.length), body: body ?? "" }); else w.readCount++;
    const as = write ? w.answer && w.answer.times > 0 ? (w.answer.times--, w.answer.as) : null : w.reads, handle = () => kit.ask(path, { method, headers: r.headers(), body });
    const wait = async () => { if (write && w.hold) await new Promise<void>(go => w.held.push(go)); };
    if (as === "dropped") return route.abort("connectionreset").catch(() => {});
    if (as === "late") { w.late.push(handle); return route.abort("connectionreset").catch(() => {}); }
    if (as === "silence") { await new Promise<void>(go => w.held.push(go)); return route.abort().catch(() => {}); }
    if (as === "empty" || as === "unreadable") return route.fulfill({ status: 400, contentType: "application/json", body: as === "empty" ? "" : "zebra {" }).catch(() => {});
    if (as === "field") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Validation failed", fields: { rule_name: "Rule name is required." } }) }).catch(() => {});
    if (as && /^\d/.test(as)) { await wait(); return route.fulfill({ status: Number(as), contentType: "application/json", body: JSON.stringify(as === "404" ? { error: "Not Found" } : as === "400" ? { error: "Validation failed", fields: { zebra: "zebra_internal is required" } } : { error: "zebra_internal " + "z".repeat(200) }) }).catch(() => {}); }
    const res = await handle(), bytes = Buffer.from(await res.arrayBuffer()), headers = Object.fromEntries(res.headers); delete headers["content-length"];
    await wait();
    if (as === "lost") return route.abort("connectionreset").catch(() => {});
    if (as === "cut") return route.fulfill({ status: res.status, contentType: "application/json", body: '{"id":1,"zebra":[{"na' }).catch(() => {});
    if (as === "letters") return route.fulfill({ status: res.status, contentType: "text/plain", body: "zebra letters" }).catch(() => {});
    return route.fulfill({ status: res.status, headers, body: bytes }).catch(() => {});
  });
  return page;
}

export const js = <T = unknown>(page: Page, code: string): Promise<T> => page.evaluate(code) as Promise<T>;
export async function until<T>(page: Page, read: () => Promise<T> | T, ok: (x: T) => unknown, ms = 6000): Promise<T> { const end = Date.now() + ms; let x = await read(); while (!ok(x) && Date.now() < end) { await page.waitForTimeout(120); x = await read(); } return x; }
export const says = (page: Page) => js<string[]>(page, "T128.pageSays()");
export const there = async (page: Page) => (await js<string[]>(page, "T128.pageSays(T128.dialog() || T128.rail() || undefined)")).join(" | ").slice(0, 700);
/** Screens, the board with its rules, freshly loaded, in Inter. */
export async function enter(w: World, page = w.page) {
  if (page.url().split("#")[0] === w.url) await page.reload({ waitUntil: "domcontentloaded" }); else await page.goto(w.url, { waitUntil: "domcontentloaded" });
  if (!await until(page, () => js<boolean>(page, "!!T128.rail()").catch(() => false), Boolean, 12_000)) throw new Error("no Routing rules with its button; the page reads: " + await there(page));
  await page.evaluate("document.fonts.ready"); if (!await js<boolean>(page, "[...document.fonts].some(f => /Inter/.test(f.family) && f.status === 'loaded')")) throw new Error("Inter isn't loaded"); await page.waitForTimeout(500);
}
export const tap = async (page: Page, how: { twice?: boolean } = {}) => { const at = page.locator("[data-t128-hit]").first(); await (how.twice ? at.dblclick({ force: true, timeout: 5000 }) : at.click({ timeout: 5000 })); await page.waitForTimeout(200); };
export const hit = async (page: Page, find: string, what: string, how = {}) => { if (!await js<boolean>(page, `T128.hit(${find})`)) throw new Error(`${what} isn't there; there stands: ${await there(page)}`); await tap(page, how); };
export const press = (page: Page, re: RegExp, where = "undefined", how = {}) => hit(page, `T128.press(${re}, ${where})[0]`, String(re), how);
export interface Card { name: string; says: string; high: number; top: number; corner: string; title: string; cut: boolean; dots: string; bold: string; state: string; stateColour: string; dot: string; line: string; lineColour: string; lineSize: number; amber: string[]; controls: string[] }
const N = (names: string[]) => JSON.stringify(names);
export const cards = (w: World, page = w.page, names = w.names()) => js<Card[]>(page, `T128.read(${N(names)})`);
/** The menu of a rule. Before this batch its buttons stand in the card and nothing has to be opened. */
export type RuleBoard = Pick<World, "names" | "page" | "asked" | "accept">;
export async function openMenu(w: RuleBoard, name = w.names()[0]!, page = w.page, nth = 0, names = w.names()) {
  const card = `T128.card(${JSON.stringify(name)}, ${N(names)}, ${nth})`, open = () => js<boolean>(page, `!!T128.menu(${card})`);
  if (await open()) return; if (!await js<boolean>(page, "T128.press(/^(Edit|Duplicate)/).length === 0") && await js<boolean>(page, "T128.press(/^Edit/).some(e => T128.inMenu(e))")) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); } // another card's menu lies over this one
  await hit(page, card, "the card " + name.slice(0, 40)); if (!await until(page, open, Boolean, 4000)) throw new Error("pressing the card opens no Edit and Duplicate; there stands: " + await there(page));
}
export type Item = "Edit" | "Duplicate" | "Enabled" | "Delete";
export async function item(w: RuleBoard, what: Item, name?: string, how = {}, page = w.page, nth = 0) {
  await openMenu(w, name, page, nth); await hit(page, what === "Enabled" ? `(T128.switchIn(/^(Enabled|Enable|Disable|On|Off|Active)/i, T128.q("[data-t128=menu]")[0]) || T128.q("[role=switch]", T128.q("[data-t128=menu]")[0])[0])` : `T128.press(/^${what}/, T128.q("[data-t128=menu]")[0])[0]`, what + " of the rule", how);
}
export const isOpen = (page: Page) => js<boolean>(page, "!!T128.field(/^Rule name/, T128.dialog())");
export async function windowOpen(page: Page) { if (!await until(page, () => isOpen(page), Boolean, 5000)) throw new Error("no window with Rule name; there stands: " + await there(page)); await page.waitForTimeout(250); }
export async function openNew(w: World, page = w.page) { await hit(page, "T128.plus()", "+ Rule"); await windowOpen(page); }
export async function openEdit(w: RuleBoard, name?: string, page = w.page) { await item(w, "Edit", name, {}, page); await windowOpen(page); }
export const fill = async (page: Page, find: string, value: string, what: string) => { if (!await js<boolean>(page, `T128.hit(${find})`)) throw new Error(`no box for ${what}; there stands: ${await there(page)}`); const at = page.locator("[data-t128-hit]").first(); if (await js<boolean>(page, `document.querySelector("[data-t128-hit]").matches("select")`)) { const v = await js<string | undefined>(page, `[...document.querySelector("[data-t128-hit]").options].find(o => o.text.trim().startsWith(${JSON.stringify(value)}))?.value`); if (v === undefined) throw new Error(`${what} doesn't offer ${value}: ` + await js<string>(page, `document.querySelector("[data-t128-hit]").innerText.replace(/\\s+/g, " ").slice(0, 400)`)); await at.selectOption(v); } else await at.fill(value); await page.waitForTimeout(150); };
export const nameIt = (page: Page, value: string) => fill(page, "T128.field(/^Rule name/)", value, "Rule name");
export const addCondition = (page: Page) => press(page, /^\+ ?(Add )?condition$/i, "T128.dialog()");
export async function condition(page: Page, what: string, value: string, i = 0) { if (await js<number>(page, "T128.conditions().length") <= i) await addCondition(page); await fill(page, `T128.conditions()[${i}]?.what`, what, "what the condition looks at"); await fill(page, `T128.conditions()[${i}]?.value`, value, "the condition's value"); }
export async function action(page: Page, key: keyof typeof ACTIONS, value?: string) { const now = async () => (await js<Obj>(page, "T128.actions()"))[key]; if (!(await now())?.on) await hit(page, `T128.switchIn(T128.WORDS.${key}, T128.dialog())`, "the switch of " + ACTIONS[key]); if (value !== undefined) await fill(page, `T128.actionBox("${key}")`, value, ACTIONS[key]); }
/** The page's NEW: Search, 2, UTM Source is google, tag spring. */
export async function typeNew(w: World, o: { name?: string } = {}, page = w.page) { await openNew(w, page); if (o.name !== "") await nameIt(page, o.name ?? "Search"); await fill(page, "T128.field(/^Priority/)", "2", "Priority"); await condition(page, "UTM Source", "google"); await action(page, "tag", "spring"); }
export const save = (page: Page, how = {}) => press(page, /^Save rule$/, "T128.dialog()", how);
export const cancel = (page: Page) => press(page, /^Cancel$/, "T128.dialog()");
/** The board draws itself again: one more page in East. Pressed by the page itself, a window may lie over it. */
export async function redraw(page: Page) { if (!await js<boolean>(page, "(() => { const h = T128.head(), b = T128.press(/^\\+ ?Add page$/)[0]; if (!h || !b) return false; window.__t128old = h; b.click(); return true; })()")) throw new Error("no + Add page or no rules on the board"); if (!await until(page, () => js<boolean>(page, "!window.__t128old.isConnected && !!T128.head()"), Boolean, 10000)) throw new Error("the board wasn't drawn again; the page reads: " + (await says(page)).join(" | ").slice(0, 400)); await page.waitForTimeout(600); }
/** The last press again, whatever stands over it: a second press while the first runs. */
export const again = (page: Page) => page.locator("[data-t128-hit]").first().click({ force: true, timeout: 800 }).catch(() => {});
export const release = (w: World) => { w.hold = false; for (const h of w.held.splice(0)) h(); };
/** The question of Delete, in the page or in the browser. */
export async function askDelete(w: RuleBoard, name?: string, page = w.page): Promise<string> {
  const n = w.asked.length; await item(w, "Delete", name, {}, page);
  const inPage = () => js<string>(page, "(() => { const d = T128.dialog(); return d && T128.press(/^(Delete|Yes)/, d).length ? T128.text(d) : ''; })()");
  return await until(page, async () => w.asked.slice(n).map(a => a.replace(/^\w+: /, "")).join(" ") || await inPage(), Boolean, 3000);
}
export async function remove(w: RuleBoard, name?: string, page = w.page) { w.accept = true; const q = await askDelete(w, name, page); if (await js<boolean>(page, "!!T128.dialog() && T128.press(/^(Delete|Yes)/, T128.dialog()).length > 0")) await press(page, /^(Delete|Yes)/, "T128.dialog()"); return q; }
/** One request of these screens: how a person sends it, sends it again, and what the store holds then. */
export interface Action { name: string; first(w: World): Promise<unknown>; again(w: World): Promise<unknown>; done(w: World): boolean; left: number }
const count = (w: World, n: string) => w.rules().filter(r => r.rule_name === n).length;
const once = (name: string, left: number, first: Action["first"], done: Action["done"], next: Action["again"] = first): Action => ({ name, first, again: next, done, left });
export const RULE_ACTIONS: Action[] = [
  once("New", 2, async w => { await typeNew(w); await save(w.page); }, w => count(w, "Search") === 1, w => save(w.page)),
  once("Edit", 1, async w => { await openEdit(w); await nameIt(w.page, "Winter two"); await save(w.page); }, w => count(w, "Winter two") === 1, w => save(w.page)),
  once("Duplicate", 2, w => item(w, "Duplicate"), w => count(w, WINTER + " (copy)") === 1),
  once("Enabled", 1, w => item(w, "Enabled"), w => w.rules()[0]?.status === "disabled"),
  once("Delete", 0, w => remove(w, WINTER), w => w.rules().length === 0),
];
/** What the open window holds. */
export const form = async (page: Page) => ({ name: await js(page, "T128.field(/^Rule name/)?.value"), priority: await js(page, "T128.field(/^Priority/)?.value"), match: await js<string[]>(page, "T128.bar().filter(b => b.on).map(b => b.name.toLowerCase())"), conditions: await js<(string | null)[][]>(page, "T128.readConditions()"), actions: await js<Record<string, { on: boolean; size: string; value: string | null; box: boolean } | null>>(page, "T128.actions()") });

/** The one line stands there once, no word of the server, no second line. */
export async function message(page: Page, line: string, ms = 6000): Promise<string[]> {
  const n = await until(page, () => js<number>(page, `T128.at(${JSON.stringify(line)}).length`), n => n > 0, ms), all = await says(page), out: string[] = [];
  if (n !== 1) out.push(`"${line}" stands ${n} times; the page reads: ${all.filter(t => /sav|try|error|could|confirm|reload|required|name|condition/i.test(t)).join(" | ").slice(0, 400)}`);
  for (const t of all) if (FOREIGN.test(t)) out.push("words of the server or the program: " + t.slice(0, 160));
  for (const o of Object.values(L)) if (o !== line && all.includes(o)) out.push("a second message: " + o);
  return out;
}
export const noLine = async (page: Page) => (await says(page)).filter(t => (Object.values(L) as string[]).includes(t) || FOREIGN.test(t)).map(t => "a line though nothing is wrong: " + t.slice(0, 120));
export const clean = (row: string, seen: unknown[]) => expect(seen, `${row}: ${JSON.stringify(seen)}`).toEqual([]);
/** Right as it stands, and red once the fault is put into the loaded page (put in again up to twice: a slow page may draw over it). */
export async function proven(row: string, read: () => Promise<string[]>, what: string, plant: () => Promise<unknown> | unknown) {
  clean(row, await read()); let red: string[] = []; for (let i = 0; i < 3 && !red.length; i++) { await plant(); red = await read(); }
  expect(red.length, `${row}: the check is blind for: ${what}`).toBeGreaterThan(0); noteBreak("State", `${row}: ${what}`, red[0]!.slice(0, 200));
}
export const plantText = (page: Page, t: string) => js(page, `(() => { const p = document.createElement("p"); p.textContent = ${JSON.stringify(t)}; document.body.append(p); })()`);
export const lineProven = (row: string, page: Page, line: string) => proven(row, () => message(page, line), "the line a second time", () => plantText(page, line));
/** Changes the words inside a card or the window, as a wrong build would. */
export const reword = (page: Page, find: string, from: string, to: string) => js(page, `(() => { const r = ${find}, t = document.createTreeWalker(r, 4); for (let n; (n = t.nextNode());) n.data = n.data.replace(${from}, ${JSON.stringify(to)}); })()`);
export async function inWorld(width: number, o: Options, run: (w: World, page: Page) => Promise<void>) { const w = await startWorld(width, o); try { await enter(w); await run(w, w.page); } finally { await w.close(); } }
