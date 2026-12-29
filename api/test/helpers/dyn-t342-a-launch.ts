// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T342.3, the pieces: Status with the check open, read by its own eyes: the finished reader (dyn-t272) knows the link only as 'Open check ›'.
import { exactWait } from "./page-ready";
import { settle } from "./dyn-t249";
import { save, tab, toSites, words } from "./dyn-t234-rig";
import { toStatus } from "./dyn-t260";
import { refuseOnce, setState } from "./dyn-t272-kinds";
import { trial } from "./dyn-t284";
import { say } from "./dyn-t342-a";

const N = JSON.stringify;
export const WARN = "rgb(138, 90, 0)", RED = "rgb(192, 57, 43)", INK = "rgb(26, 31, 54)", OPENS = "Open check ›", CLOSES = "Close check", TODAY = "The auction is not set up right", NOT = "Not published. Fix the errors below.";
export const launch = (screen, name, width, run) => trial(`T342 ${name}`, width, async r => { const t = { screen, name, width, wrong: r.faults, r: r.r, p: r.r.page, t284: r }; await run(t); });
export const step = (t, label, wanted, saw, bad) => say(t, label, wanted, typeof saw === "string" ? saw : N(saw).slice(0, 700), bad);

/** Everything between 'Check' and 'Funnel status', row by row, and the refusal beside the Save on top. */
const readRows = async p => { await settle(p); return p.evaluate(`(() => {
  const one = t => (t || "").replace(/\\s+/g, " ").trim(), at = e => e.getBoundingClientRect(), css = getComputedStyle, seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && at(e).width > 1 && at(e).height > 1;
  const own = e => one([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style, option") && seen(e)), px = v => Math.round(v * 10) / 10;
  const head = all.filter(e => own(e) === "Check").pop(), foot = all.filter(e => own(e) === "Funnel status").pop(), link = all.filter(e => /^(Open check ›|Close check)$/.test(one(e.innerText))).pop(), press = link && (link.closest("button, a, summary, [role=button]") || link), GLYPH = /^[▸▾▶►▼▴▲›⌄˅]$/;
  document.querySelectorAll('[data-t342-fold]').forEach(e => e.removeAttribute('data-t342-fold')); const heads = [];
  const out = { toggles: all.filter(e => /^(Open check ›|Close check)$/.test(own(e))).length, refusals: 0, toggle: link ? { text: one(link.innerText), expanded: press.getAttribute("aria-expanded"), right: px(at(link).right), focus: press === document.activeElement } : null, state: null, rows: [], refusal: null, wide: document.documentElement.scrollWidth - innerWidth };
  if (head) { const m = (at(head).top + at(head).bottom) / 2, s = all.find(e => /^(Ready|Blocked)\\b/.test(own(e)) && Math.abs((at(e).top + at(e).bottom) / 2 - m) < 12); if (s) out.state = { text: one(s.innerText), colour: css(s).color }; }
  if (head && foot) { const from = Math.max(at(head).bottom, press ? at(press).bottom : 0) - 4, to = at(foot).top + 2, small = e => at(e).width >= 6 && at(e).width <= 22 && at(e).height >= 6 && at(e).height <= 22;
    const L = all.filter(e => own(e) && !e.closest("svg")).map(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { e, r, mid: (r.top + r.bottom) / 2 }; }).filter(x => x.mid > from && x.mid < to && x.r.width > 0), G = [];
    for (const x of L) { const g = G.find(g => Math.abs(g.mid - x.mid) < 7); g ? g.L.push(x) : G.push({ mid: x.mid, L: [x] }); }
    for (const g of G.sort((a, b) => a.mid - b.mid)) { const isLink = x => /^(Fix|Offer) ›$/.test(one((x.e.closest("a, button") || x.e).innerText)), W = g.L.filter(x => !isLink(x) && !(small(x.e) && one(x.e.innerText).length <= 1) && !GLYPH.test(own(x.e))); if (!W.length) continue;
      const w = W[0], end = Math.max(...W.map(x => x.r.right)), h = w.e.closest("summary, [aria-expanded]"), fold = !!h && h !== press, d = w.e.closest("details"), inner = !fold && (!!d && !w.e.closest("summary") && heads.some(x => x.parentElement === d) || heads.some(x => x.getAttribute("aria-expanded") === "true" && (x.nextElementSibling?.contains(w.e) || document.getElementById(x.getAttribute("aria-controls") || "-")?.contains(w.e)))), near = all.filter(e => small(e) && Math.abs((at(e).top + at(e).bottom) / 2 - g.mid) < 9 && !e.parentElement.closest("svg") && !e.closest("a"));
      const left = near.find(e => at(e).right <= w.r.left + 1 && !GLYPH.test(one(e.textContent))), arrows = [];
      if (fold) { for (const e of near) if (GLYPH.test(one(e.textContent)) || e.matches("svg") && at(e).left >= end) arrows.push({ left: px(at(e).left), right: px(at(e).right) });
        h.setAttribute("data-t342-fold", out.rows.length); }
      const links = [...new Set(g.L.filter(isLink).map(x => x.e.closest("a, button") || x.e))];
      if (fold) heads.push(h); out.rows.push({ inner, text: one(W.map(x => own(x.e)).join(" ")), colour: css(w.e).color, left: px(w.r.left), end: px(end), top: px(g.mid), size: css(w.e).fontSize, fold, open: fold ? (h.getAttribute("aria-expanded") ?? String(!!h.closest("details")?.open)) : null,
        mark: left ? { left: px(at(left).left), right: px(at(left).right), x: px((at(left).left + at(left).right) / 2), says: left.getAttribute("aria-label") || left.title || one(left.textContent) } : null, arrows, links: links.map(a => ({ text: one(a.innerText), href: a.getAttribute("href") || "", right: px(at(a).right) })) }); } }
  out.refusals = all.filter(e => own(e) === ${N(NOT)}).length; const no = all.find(e => own(e) === ${N(NOT)}), save = all.filter(e => e.matches("button") && /^Saved?$/.test(one(e.innerText))).sort((a, b) => at(a).top - at(b).top)[0];
  if (no) { const g = document.createRange(); g.selectNodeContents(no); const r = g.getBoundingClientRect(), s = save && at(save); out.refusal = { left: px(r.left), right: px(r.right), top: px(r.top), bottom: px(r.bottom), colour: css(no).color, cut: no.scrollWidth > no.clientWidth + 1 && no.clientWidth > 0, save: s ? { left: px(s.left), top: px(s.top), bottom: px(s.bottom) } : null }; }
  return out; })()`); };
/** What the browser draws through ::before, ::after and ::marker of a row's head, measured as it is SEEN: two pictures, with them and without. They are hidden and not taken away, so that the words don't move. */
export async function drawn(p, sel) {
  const back = await p.evaluate(`(() => { const e = document.querySelector(${N(sel)}), L = []; for (let x = e; x; x = x.parentElement) L.push([x, x.scrollTop, x.scrollLeft]); window.__t342scroll = L; const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) { e.scrollIntoView({ block: "center" }); return true; } return false; })()`);
  try {
    const box = await p.evaluate(`(() => { const r = document.querySelector(${N(sel)}).getBoundingClientRect(), x = Math.max(0, Math.floor(r.left)), y = Math.max(0, Math.floor(r.top)); return { x, y, width: Math.min(innerWidth, Math.ceil(r.right)) - x, height: Math.min(innerHeight, Math.ceil(r.bottom)) - y }; })()`);
    const still = await p.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }" }), one = await p.screenshot({ clip: box });
    const hide = await p.addStyleTag({ content: `${sel}::before, ${sel}::after, ${sel} *::before, ${sel} *::after { visibility: hidden !important; } ${sel}::marker, ${sel} *::marker { color: transparent !important; } ${sel}::-webkit-details-marker { visibility: hidden !important; }` }), two = await p.screenshot({ clip: box });
    await hide.evaluate(e => e.remove()); await still.evaluate(e => e.remove());
    const page = await p.context().newPage();
    try { const L = await page.evaluate(async ([a, b]) => { const get = async s => { const i = new Image(); i.src = "data:image/png;base64," + s; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
        const A = await get(a), B = await get(b), hit = []; for (let x = 0; x < A.width; x++) { let on = false; for (let y = 0; y < A.height && !on; y++) { const o = (y * A.width + x) * 4; on = [0, 1, 2].some(k => Math.abs(A.data[o + k] - B.data[o + k]) > 24); } if (on) hit.push(x); }
        const out = []; for (const x of hit) { const l = out[out.length - 1]; l && x - l[1] <= 5 ? l[1] = x : out.push([x, x]); } return { w: A.width, out }; }, [one.toString("base64"), two.toString("base64")]);
      const k = box.width / L.w; return L.out.map(([l, r]) => ({ left: Math.round((box.x + l * k) * 10) / 10, right: Math.round((box.x + (r + 1) * k) * 10) / 10, drawn: true }));
    } finally { await page.close(); await p.bringToFront(); }
  } finally { if (back) await p.evaluate("for (const [e, t, l] of window.__t342scroll) { e.scrollTop = t; e.scrollLeft = l; }"); }
}
export const read = async p => { const v = await readRows(p); for (const [i, r] of v.rows.entries()) if (r.fold) r.arrows.push(...(await drawn(p, `[data-t342-fold="${i}"]`)).filter(a => !r.mark || a.right <= r.mark.left || a.left >= r.mark.right)); return v; };
export const pressCheck = async p => { await p.locator("button, a, summary, [role=button]").filter({ visible: true, hasText: /^\s*(Open check ›|Close check)\s*$/ }).last().click(); await settle(p); };
export const foldHead = (p, text) => p.locator("summary, [aria-expanded]").filter({ visible: true, hasText: text }).last();

/* ---------- the three states ---------- */
export async function warned(t) { setState(t.r, "warned"); await t.r.reload(); await toStatus(t); }
/** West's Save is answered with every kind of finding (dyn-t272-kinds). */
export async function errors(t, own) { await toSites(t.p); const { set } = await import("./dyn-t234-rig"); await set(t.p, "West", { on: true, address: "west1" }); const used = refuseOnce(t.r, own); await save(t.r, "West", { once: true }); if (!used.used()) throw new Error("SET-UP: West's Save was not refused"); await toStatus(t); if ((await read(t.p)).toggle?.text !== CLOSES && !(await read(t.p)).rows.length) await pressCheck(t.p); }
export const versions = t => t.r.w.kit.database.prepare("SELECT v.id, v.public_id, v.variant_label AS label, v.auction_id, f.public_id AS funnel, f.funnel_name AS name FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id ORDER BY v.id").all();
/** The pages of version `from`, saved for version `to` through the server's own route: only the auction of `to` is broken then. */
async function samePages(t, from, to) {
  const { kit } = t.r.w, own = kit.database.prepare("SELECT s.public_id AS id FROM leadgen_funnel_variant_sections x JOIN leadgen_sections s ON s.id = x.section_id WHERE x.variant_id = ? ORDER BY x.position").all(from.id).map(x => x.id); if (!own.length) throw new Error("SET-UP: the first version has no sections");
  await kit.send("PUT", `/variants/${to.public_id}`, { pages: own.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
}
/** Version B, made by the server's own create as in dyn-t305 (it makes a second one only while the first is archived), with A's pages and A's good auction. */
async function versionB(t, a) {
  const { kit } = t.r.w, db = kit.database, state = to => db.prepare("UPDATE leadgen_funnel_variants SET status = ? WHERE id = ?").run(to, a.id), was = db.prepare("SELECT status FROM leadgen_funnel_variants WHERE id = ?").get(a.id).status;
  state("archived"); try { await kit.send("POST", `/funnels/${a.funnel}/variants`, {}); } finally { state(was); }
  const b = versions(t).filter(x => x.funnel === a.funnel && x.id !== a.id).at(-1); if (!b) throw new Error("SET-UP: version B isn't stored");
  await samePages(t, a, b); db.prepare("UPDATE leadgen_funnel_variants SET variant_label = 'B', status = ?, auction_id = ? WHERE id = ?").run(was, a.auction_id, b.id); return versions(t).find(x => x.id === b.id);
}
/** The version names an auction whose row is gone. `second`: a second version B of the same funnel is the broken one. */
export async function broken(t, second) {
  const db = t.r.w.kit.database; db.exec("PRAGMA foreign_keys = OFF"); let v = versions(t)[0];
  if (second) v = versions(t).find(x => x.funnel === v.funnel && x.label === "B") ?? await versionB(t, v);
  db.prepare("UPDATE leadgen_funnel_variants SET auction_id = 987654 WHERE id = ?").run(v.id); return v;
}
/** A real publish: the server itself refuses it. */
export async function publish(t) { await t.r.reload(); await toSites(t.p); const { set } = await import("./dyn-t234-rig"); await set(t.p, "West", { on: true, address: "west1" }); await save(t.r, "West", { once: true }); await toStatus(t); if (!(await read(t.p)).rows.length) await pressCheck(t.p); return t.r.stored("West").on; }

/* ---------- the rules of the page ---------- */
/** Marks in one column, a warning in its colour, the arrow where 'Fix ›' ends (decision 25: 5 px before the end of the row, within 1.5 px, in every fold, also where no 'Fix ›' stands). `warnings`: the texts that are warnings. */
export function rowFaults(v, isWarning, known) {
  const out = [], f = (rule, says) => out.push({ rule, says }), fix = v.rows.flatMap(r => r.links).map(l => l.right), end = fix.length ? Math.max(...fix) : v.toggle ? v.toggle.right - 5 : undefined, first = v.rows.find(r => !r.inner && r.mark)?.mark.x;
  // Decision 15: the rows of one level have one column; the rows inside an opened fold stand indented, in a column of their own.
  for (const L of [v.rows.filter(r => !r.inner), v.rows.filter(r => r.inner)]) { const col = L.find(r => r.mark)?.mark.x;
    if (L[0]?.inner && first !== undefined && col <= first) f("Look", `the rows inside the fold aren't indented: their mark at ${col}, the others at ${first}`);
    for (const r of L) { if (!r.mark) f("Look", `${N(r.text)} has no mark`); else if (Math.abs(r.mark.x - col) > 1) f("Look", `the mark of ${N(r.text)} at ${r.mark.x} instead of ${col}`);
      if (isWarning(r) && r.colour !== WARN) f("Look", `${N(r.text)} is a warning in ${r.colour} instead of ${WARN}`);
      if (Math.abs(r.left - L[0].left) > 1) f("Look", `the words of ${N(r.text)} start at ${r.left} instead of ${L[0].left}`);
      if (known && !r.inner && !known(r)) f("Minimal", `${N(r.text)} is more than the findings`);
      if (r.fold) { if (r.arrows.length !== 1) f("Controls", `${N(r.text)} has ${r.arrows.length} arrows`); const a = r.arrows[0]; if (a && (a.left < r.end || !(Math.abs(a.right - end) <= 1.5))) f("Controls", `the arrow of ${N(r.text)} ends at ${a.right} instead of where Fix ends, ${end}`); } } }
  if (v.state && /warning/.test(v.state.text) && v.state.colour !== WARN) f("Look", `${N(v.state.text)} in ${v.state.colour} instead of ${WARN}`);
  if (v.wide > 1) f("Phone and computer", `the page is ${v.wide} px wider than the window`); if (v.toggles > 1) f("One place", `the link of the check stands there ${v.toggles} times`);
  if (!v.toggle) f("Controls", "no link of the check"); else if (v.rows.length && v.toggle.text !== CLOSES) f("Words", `the open check says ${N(v.toggle.text)} instead of ${N(CLOSES)}`);
  return out;
}
export function refusalFaults(v, width) { const r = v.refusal, out = [], f = (rule, says) => out.push({ rule, says }); if (!r || !r.save) { f("Clear", `${N(NOT)} or the Save on top isn't there`); return out; } if (v.refusals > 1) f("One place", `${N(NOT)} stands there ${v.refusals} times`);
  const beside = r.top < r.save.bottom && r.bottom > r.save.top; if (width >= 1280 ? !beside || r.right > r.save.left : beside) f("Look", `the refusal at ${r.top}–${r.bottom}, Save at ${r.save.top}–${r.save.bottom}: ${width >= 1280 ? "not beside it" : "not in a row of its own"}`);
  if (r.cut || r.right > width) f("Phone and computer", "the refusal is cut"); if (r.colour !== RED) f("Look", "the refusal in " + r.colour); return out; }

/* ---------- 'Fix ›' of the auction's row ---------- */
export const auctionRow = v => v.rows.find(r => /auction/i.test(r.text));
export async function pressFix(p, row) {
  const at = p.locator("a, button").filter({ visible: true, hasText: /^\s*Fix ›\s*$/ }), i = await at.evaluateAll((L, y) => L.findIndex(e => { const r = e.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - y) < 8; }), row.top);
  if (i < 0) throw new Error("no 'Fix ›' at the height of the row"); await at.nth(i).click();
}
const BOX = (title, names) => `(() => { const e = document.querySelector("#lg-auction-id"), one = t => (t || "").replace(/\\s+/g, " ").trim(), a = document.activeElement;
  const every = [...document.querySelectorAll("details[open] > summary, [aria-expanded=true], [aria-selected=true], [aria-pressed=true], dialog[open], [role=dialog]")].filter(x => x.checkVisibility()).map(x => one(x.getAttribute("aria-label") || x.innerText)), open = every.map(x => x.slice(0, 24)).slice(0, 12), titles = every.flatMap(x => ${N(names)}.filter(n => x === n || x.startsWith(n + " ") || x.startsWith(n + ",")).map(n => n + (/^, version \\S+/.exec(x.slice(n.length)) || [""])[0])), out = { titles, keyboard: a ? a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") + " " + one(a.getAttribute("aria-label") || a.innerText).slice(0, 24) : "", open, url: location.pathname + location.search };
  if (!e) return { ...out, box: null }; const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); let gone = ""; for (let x = e; x && !gone; x = x.parentElement) if (getComputedStyle(x).display === "none" || x.matches("details:not([open])")) gone = x.tagName.toLowerCase() + "#" + x.id + "." + String(x.className).slice(0, 30);
  return { ...out, box: [r.left, r.top, r.right, r.bottom].map(Math.round), closed: gone, over: top ? top.tagName.toLowerCase() + "#" + top.id : "", focus: e === a, sight: e.checkVisibility() && r.width > 1 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && (e.contains(top) || !!top?.closest("label")?.contains(e)), version: titles.length > 0 && titles.every(x => x === ${N(title)}) }; })()`;
/** Looks after 0.3, 1 and 5 seconds (earlier if everything is right) and prints what it saw each time. */
/** Decision 26: "First way" for the version on the board, "First way, version B" for another one, "Second way" for another funnel. */
export const titleOf = v => v.label === "A" ? v.name : `${v.name}, version ${v.label}`;
export const settingsNow = (t, v) => t.p.evaluate(BOX(titleOf(v), [...new Set(versions(t).map(x => x.name))]));
export async function landed(t, label, v) {
  const from = Date.now(), saw = []; let s; for (const ms of [300, 1000, 2000, 3000, 5000]) { await exactWait(t.p, Math.max(0, from + ms - Date.now())); s = await settingsNow(t, v); if (ms !== 2000 && ms !== 3000) saw.push(`${ms} ms: ${N(s)}`); if (s.box && s.sight && s.focus && s.version) break; }
  const miss = []; if (!s.box) miss.push("there is no box Auction"); else { if (!s.sight) miss.push("the box Auction isn't in sight"); if (!s.focus) miss.push("the keyboard isn't in the box Auction"); if (!s.version) miss.push(`the settings are titled ${N(s.titles)}, not ${N(titleOf(v))}`); }
  for (const x of saw) process.stdout.write(`T342 | ${t.screen} | ${t.name} ${t.width} | ${label} | after ${x}\n`.slice(0, 1100)); step(t, label, `the box Auction of ${v.name}, version ${v.label}, in sight, the keyboard in it`, s, miss); return !miss.length;
}
/** A second funnel of the same quote, stored through the set-up's own send; its version is the broken one. */
export async function secondFunnel(t) { const { kit, id } = t.r.w; const f = await kit.send("POST", `/quotes/${id}/funnels`, { funnel_name: "Second way" }), db = kit.database; db.exec("PRAGMA foreign_keys = OFF"); const v = versions(t).find(x => x.public_id === f.variants[0].public_id); if (!v) throw new Error("SET-UP: the second funnel isn't stored"); await samePages(t, versions(t)[0], v); db.prepare("UPDATE leadgen_funnel_variants SET auction_id = 987654 WHERE id = ?").run(v.id); return v; }
export const mend = (t, v) => t.r.w.kit.database.prepare("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE id = ?").run(v.auction_id, v.id);
/** Presses West's Save once more, without a reload (`quiet`: a page that refuses by itself, sending nothing, is an answer too), and 'Publish anyway' whenever the question stands there, until the page's write is answered. */
export async function again(t, quiet = false) {
  const { p, r } = t, { see, set } = await import("./dyn-t234-rig"); await toSites(p); await set(p, "West", { on: true, address: "west1" }); const from = r.sent.length, seen = []; if (!await see(p, `T234.mark(T234.button("West", "Save"), "save")`)) throw new Error("SET-UP: no Save in West's row; " + await words(p));
  await p.locator("[data-t234-save]").click(); const yes = p.getByRole("button", { name: "Publish anyway", exact: true }).filter({ visible: true }).first();
  for (const end = Date.now() + 20_000; Date.now() < end; await p.waitForTimeout(100)) { const L = r.sent.slice(from); if (L.length && L.every(s => s.status)) break; if (await yes.count() && await yes.isEnabled().catch(() => false)) { seen.push("asked"); r.questions.push("Publish anyway?"); await yes.click({ timeout: 1500 }).catch(() => {}); await yes.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {}); } }
  if (r.sent.length === from && !(quiet && (await read(p)).refusals)) throw new Error(`SET-UP: West's Save sent nothing in 20 s, asked ${seen.length} times; ${await words(p)}`); await p.waitForTimeout(1400); await settle(p); return r.stored("West").on;
}
/** The settings of the version on the screen, opened by hand, without 'Fix ›'. */
export async function toSettings(t) {
  const box = t.p.locator("#lg-auction-id").filter({ visible: true }); if (await box.count()) return; const { pick } = await import("./dyn-t117-editor");
  await pick(t.p, "Screens", "Funnel"); if (!await box.count()) await tab(t.p, "Settings"); await settle(t.p); if (!await box.count()) throw new Error("SET-UP: the settings with the box Auction don't open; " + await words(t.p));
}
/** What the database holds of a version's auction and pages, without ids and times: a save may write the same pages anew. */
export function held(t, v) {
  const db = t.r.w.kit.database, bare = L => L.map(x => Object.fromEntries(Object.entries(x).filter(([k]) => !/^(id|public_id|page_id|slot_revision|created_at|updated_at)$/.test(k))));
  return { auction: db.prepare("SELECT auction_id AS a FROM leadgen_funnel_variants WHERE id = ?").get(v.id).a, pages: N([db.prepare("SELECT * FROM leadgen_funnel_variant_sections WHERE variant_id = ? ORDER BY position").all(v.id), db.prepare("SELECT * FROM leadgen_funnel_pages WHERE variant_id = ? ORDER BY position").all(v.id),
    db.prepare("SELECT s.* FROM leadgen_funnel_page_slots s JOIN leadgen_funnel_pages p ON p.id = s.page_id WHERE p.variant_id = ? ORDER BY p.position, s.position").all(v.id)].map(bare)) };
}
/** A second auction of the same quote, through the server's own create. */
export async function goodAuction(t, name) { const { kit, id } = t.r.w, db = kit.database, q = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(id) ?? { id }; const a = await kit.send("POST", "/auctions", { auction_name: name, quote_id: q.id, auction_type: "static" }), row = db.prepare("SELECT id FROM leadgen_auctions WHERE public_id = ?").get(a.public_id); if (!row) throw new Error(`SET-UP: the auction ${name} isn't stored`); return row.id; }
/** Repairs as a person does: the box Auction on the screen, another auction picked, the settings' own Save. */
export async function repair(t, v, auction) {
  const { p, r } = t, box = p.locator("#lg-auction-id").filter({ visible: true }).first(), from = r.sent.length, bad = [];
  const there = await box.evaluate(e => [...e.options].map(o => o.value)); if (!there.includes(String(auction))) throw new Error(`the box Auction doesn't offer ${auction}, only ${N(there)}`); await box.selectOption(String(auction));
  await p.locator("[data-funnel-settings-save]").filter({ visible: true }).first().click(); for (const end = Date.now() + 10_000; Date.now() < end; await p.waitForTimeout(100)) { const L = r.sent.slice(from); if (L.length && L.every(s => s.status)) break; } await p.waitForTimeout(600); await settle(p);
  const now = held(t, v).auction; if (now !== auction) bad.push(`version ${v.label} holds the auction ${now} instead of ${auction}`); step(t, `version ${v.label}: an auction picked, Save`, `stored: ${auction}`, { stored: now, sent: r.sent.slice(from).map(s => s.status) }, bad); return !bad.length;
}
const TYPED = "123456789012345";
/** The check stands open: from the settings by 'Launch' first (there is no tab Status under Funnel), then Status, then the check, only when it is closed. */
export async function toCheck(t) {
  const { p } = t, status = p.locator("button, [role=tab]").filter({ visible: true, hasText: /^\s*Status\s*$/ }), bar = p.locator('[aria-label="Funnel status"]').filter({ visible: true });
  if (!await status.count() && !await bar.count()) await toSites(p); await toStatus(t); if (!(await read(p)).rows.length) await pressCheck(p);
}
/** The settings come back with the fold 'Opening lander' closed: it is opened as a person does, to see what was typed in it. */
async function openLander(p) {
  if (await p.evaluate(`["lg-lander-headline", "lg-lander-sub"].some(i => document.getElementById(i)?.checkVisibility())`)) return;
  const head = p.locator("summary, button, [aria-expanded]").filter({ visible: true, hasText: /^\s*Opening lander/ }).first(); if (!await head.count()) return;
  await head.click(); await settle(p); await p.waitForTimeout(300);
}
/** The page's own question about unsaved settings, when one is open. */
export const asksNow = async p => await p.evaluate(`[...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog]")].filter(e => e.checkVisibility()).map(e => e.innerText.replace(/\\s+/g, " ").slice(0, 160)).find(x => /unsaved|discard|leave|not saved/i.test(x)) || ""`);
/** Types into a settings box near Auction; which one is printed. Nothing is saved. */
export async function type(t) {
  const { p } = t, first = `["lg-funnel-meta-pixel", "lg-lander-headline", "lg-lander-sub"].map(i => document.getElementById(i)).find(e => e && e.checkVisibility() && !e.disabled)`;
  if (!await p.evaluate(`!!${first}`)) { // a closed fold hides them: it is opened as a person does
    const head = p.locator("summary, button, [aria-expanded]").filter({ visible: true, hasText: /^\s*Opening lander/ }).first(); if (!await head.count()) throw new Error("SET-UP: no fold Opening lander in the settings; " + await words(p));
    await p.evaluate(`document.querySelectorAll("input, textarea").forEach(e => { if (e.checkVisibility()) e.setAttribute("data-t342-before", ""); })`); await head.click(); await settle(p); await p.waitForTimeout(300);
  }
  const box = await p.evaluate(`(() => { const e = ${first} || [...document.querySelectorAll("input:not([type]), input[type=text], textarea")].find(e => e.checkVisibility() && !e.disabled && !e.readOnly && !e.hasAttribute("data-t342-before")); document.querySelectorAll("[data-t342-before]").forEach(x => x.removeAttribute("data-t342-before")); if (!e) return ""; e.setAttribute("data-t342-typed", ""); return e.id || e.name || e.getAttribute("aria-label") || "a box without a name"; })()`);
  if (!box) throw new Error("SET-UP: no text box in the settings; there are " + N(await p.evaluate(`[...document.querySelectorAll("input, select, textarea")].filter(e => e.checkVisibility()).map(e => e.id).slice(0, 30)`)));
  const at = p.locator("[data-t342-typed]").first(); await at.fill(TYPED); await at.evaluate(e => e.removeAttribute("data-t342-typed")); step(t, "typed, not saved", TYPED, box, []);
}
/** Decision 12 and 27: 'Fix ›' for another version while these settings hold unsaved values. The page's sentence once, the keyboard at the Save beside it, what was typed kept; then Cancel is pressed. */
export async function savedFirst(t, v) {
  const { p } = t, SAYS = "Save or cancel these settings first."; await p.waitForTimeout(1200);
  const look = () => p.evaluate(`(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), L = [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style") && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && own(e).includes(${N(SAYS)})), a = document.activeElement, press = e => [...e.querySelectorAll("button")].filter(b => b.checkVisibility()), says = (e, w) => press(e).find(b => b.innerText.trim() === w);
    let row = L[0]; while (row && !(says(row, "Save") && says(row, "Cancel"))) row = row.parentElement; const save = row && says(row, "Save"), cancel = row && says(row, "Cancel"); if (cancel) cancel.setAttribute("data-t342-cancel", "");
    return { times: L.length, keyboard: a.tagName.toLowerCase() + " " + (a === document.body ? "" : (a.innerText || a.value || "").trim().slice(0, 30)), atSave: !!save && a === save, cancel: !!cancel, typed: [...document.querySelectorAll("input, textarea")].some(e => e.value === "${TYPED}") }; })()`), s = await look(), now = await settingsNow(t, v), bad = [];
  if (!s.typed) { await openLander(p); s.typed = (await look()).typed; } // the sentence and the keyboard were read before the fold is touched
  if (s.times !== 1) bad.push(`'${SAYS}' stands there ${s.times} times`); if (!s.atSave) bad.push(`the keyboard is at '${s.keyboard}', not at the settings' Save`); if (!s.typed) bad.push("what was typed is gone"); if (!now.version) bad.push(`the settings are titled ${N(now.titles)}, not ${N(titleOf(v))}`);
  step(t, "Fix, away from unsaved settings", `'${SAYS}' once, the keyboard at Save, what was typed kept`, { ...s, titles: now.titles }, bad); if (!s.cancel) return false;
  await p.locator("[data-t342-cancel]").first().click(); await settle(p); await p.waitForTimeout(500); await openLander(p); const left = await p.evaluate(`({ typed: [...document.querySelectorAll("input, textarea")].some(e => e.value === "${TYPED}"), says: [...document.querySelectorAll("body *")].some(e => e.checkVisibility() && e.childElementCount === 0 && e.textContent.includes(${N(SAYS)})) })`);
  const stored = ["leadgen_funnels", "leadgen_funnel_variants"].some(x => N(t.r.w.kit.database.prepare("SELECT * FROM " + x).all()).includes(TYPED)); step(t, "Cancel", "what was typed is gone, not stored, no sentence", { ...left, stored }, [...left.typed ? ["what was typed still stands there"] : [], ...left.says ? ["the sentence still stands there"] : [], ...stored ? ["it was stored"] : []]); return true;
}
/** Nothing typed is lost: it stands in a box, or it is stored, or the page asks before it leaves (then 'stay' is pressed and it stands there). */
export async function keptTyped(t, label, asked) {
  const p = t.p; await p.waitForTimeout(1000); const here = () => p.evaluate(`[...document.querySelectorAll("input, textarea")].some(e => e.value === "${TYPED}")`), db = t.r.w.kit.database;
  const question = await asksNow(p); if (!question && !await here()) await openLander(p); const at = await here(), stored = ["leadgen_funnels", "leadgen_funnel_variants"].some(x => N(db.prepare("SELECT * FROM " + x).all()).includes(TYPED)), more = t.r.questions.length - asked;
  let bad = []; if (question && !at) { await p.keyboard.press("Escape"); await p.waitForTimeout(500); if (!await here()) await openLander(p); if (!await here()) bad.push("after 'stay' the typed value is gone"); } else if (!at && !stored && more < 1) bad.push("what was typed is gone, and nothing asked");
  step(t, label, "what was typed stands there, is stored, or the page asks first", { inTheBox: at, stored, question, asked: t.r.questions.slice(asked).map(String) }, bad); return !!question || more > 0;
}
/** The refusal at the width of now: once, whole words, nothing over it, no sideways scrolling. */
export const refusalNow = p => p.evaluate(`(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style, option") && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })), L = all.filter(e => own(e) === ${N(NOT)}), bad = []; if (L.length !== 1) return ["it stands there " + L.length + " times"];
  const e = L[0], n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()), g = document.createRange(), R = []; for (const m of n.data.matchAll(/\\S+/g)) { g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const r = [...g.getClientRects()].filter(r => r.width > 0); if (r.length !== 1) bad.push(m[0] + " is broken in two"); for (const x of r) { R.push(x); if (x.left < 0 || x.right > innerWidth + 0.5) bad.push(m[0] + " stands past the edge"); const o = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); if (o && o !== e && !e.contains(o) && !o.contains(e)) bad.push(m[0] + " lies under " + (own(o).slice(0, 30) || o.tagName)); } }
  for (const o of all) { if (o === e || o.contains(e) || e.contains(o) || !(own(o) || o.matches("input, select, button"))) continue; let r; if (own(o)) { g.selectNodeContents(o); r = g.getBoundingClientRect(); } else r = o.getBoundingClientRect(); const c = o.getBoundingClientRect(), right = Math.min(r.right, c.right), left = Math.max(r.left, c.left); if (R.some(x => Math.min(x.right, right) - Math.max(x.left, left) > 1 && Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top) > 2)) bad.push("it lies over " + (own(o).slice(0, 30) || o.tagName)); }
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("the page scrolls sideways: " + document.documentElement.scrollWidth + " of " + innerWidth); return [...new Set(bad)]; })()`);
