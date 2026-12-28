// T302: a condition of an offer rule in one short row, and nothing that repeats it. The window and its way are T289's and T249's.
// Written from the page of the order and its rulings alone. One reader, `read`, sees the whole window in ONE look.
import { next, openStage, words, yesNo, type Obj } from "./t39-stage";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { noteBreak } from "./cms-design";
import { AUCTION, WINDOW, answers, here, inWindow, planted, settle, withEvidence, type Here, type Rule, type World } from "./dyn-t249";
import { CONDITION, LONG, LONG_OFFER, SHORT_OFFER, edit, saveRule, type World289 } from "./dyn-t289";
import { judgeView, mark as markOld, placeOf } from "./dyn-t289d";
import { place } from "./dyn-t301";

const N = JSON.stringify;
export const CHOICES = [["hills", "Walking in the green hills"], ["spring", "Early spring mornings"], ["rain", "Late autumn rain"]].map(([value, label]) => ({ value, analytics_id: value, label }));
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August"].map(label => ({ value: label.toLowerCase(), analytics_id: label.toLowerCase(), label }));
/** T289's world with four questions in the funnel's first screen: a list, a list of eight, a number, yes or no. */
export async function world302(): Promise<World289> {
  const s = await openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true });
  const list: Obj = { type: "DropdownQuestion", question_id: "q_season", question_key: "season", internal_field: "season", required: true, props: { label: "Season" }, choices: CHOICES };
  const amount: Obj = { type: "NumberInputQuestion", question_id: "q_amount", question_key: "amount", internal_field: "amount", required: true, props: { label: "Amount" } };
  const months: Obj = { ...list, question_id: "q_month", question_key: "month", internal_field: "month", props: { label: "Month" }, choices: MONTHS };
  const shared = await s.section("First", [words("First"), list, amount, yesNo("Walks", "walks"), months, next()]), own = await s.section("Plans", [words("Plans"), next()]);
  const q = await s.funnel("Fresh start", shared, [own]);
  const offer = async (offer_name: string, banner_url_template: string | null) => {
    const made = await s.send("POST", "/offers", { offer_name, activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl",
      conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", static_bid_value: 5, cap_enabled: false, status: "active", banner_url_template });
    const id = Number(made.id); s.db.prepare("UPDATE leadgen_offers SET banner_url_template = ? WHERE id = ?").run(banner_url_template, id); return id;
  };
  const offers = { long: await offer(LONG_OFFER, "https://partner.example.com/apply?sub={click_id}"), short: await offer(SHORT_OFFER, null) };
  const auction = String((await s.send("POST", "/auctions", { auction_name: AUCTION, quote_id: s.rowId("leadgen_quotes", q.id), status: "active" })).public_id);
  const base = `/variants/${q.variant}/rules`;
  const make = async (rule_name: string, rule_type: string, priority: number, status = "active", more: Obj = {}) =>
    String((await s.send("POST", base, { rule_name, rule_type, priority, status, match_mode: "all", conditions_json: { groups: [] }, ...more })).public_id);
  const winter = await make("Winter", "eligibility", 1), renters = await make("No renters", "disqualification", 3), long = await make(LONG, "auction_entry", 7, "disabled", { conditions_json: CONDITION });
  const rules = () => s.db.prepare("SELECT * FROM leadgen_funnel_rules ORDER BY id").all() as Rule[], one = (id: string) => rules().find(r => r.public_id === id);
  const elsewhere = (id: string, change: Obj) => s.send("PATCH", `${base}/${id}`, change);
  (s.env as Record<string, unknown>).LEADGEN_REDIRECT_URL_ALLOWLIST = "partner.example.com";
  return { s, quote: q.id, auction, winter, renters, long, offers, rules, one, make, elsewhere, first: { winter: one(winter), renters: N(one(renters)) },
    there: (change: Obj) => elsewhere(winter, change), close: async () => { try { await s.close(); } finally { s.db.close(); } } } as World289;
}

/* ---------- the reader ---------- */
export interface Ctl { text: string; x: number; y: number; w: number; h: number; mid: number; whole: boolean; ground: string; tag: string; blank: boolean; ink: string; frame: boolean; title: string; num: boolean }
export interface Row { field: Ctl; op: Ctl | null; custom: Ctl | null; kind: Ctl | null; values: Ctl[]; entry: Ctl | null; other: Ctl[]; switches: { text: string; on: boolean; inBox: boolean }[]; scrolls: boolean; marks: string[]; remove: Ctl | null; hint: string; ops: string[] }
export interface Box { ground: string; x: number; y: number; right: number; bottom: number; rows: Row[]; ors: number }
export interface Read { open: boolean; boxes: Box[]; /** the conditions and the words between them: "[UTM Source or Device] and [State]" */ shape: string; words: { text: string; ink: string; frame: boolean }[];
  none: number; sentences: string[]; advanced: number; line: number; /** the letters of the line `STAYS` */ quiet: null | { size: number; ink: string; rows: number }; fold: "none" | "open" | "closed"; code: null | { text: string; tag: string; editable: boolean; wide: number; h: number; scrolls: boolean; seen: boolean }; adds: number;
  between: string[]; bar: boolean; left: number; out: string[]; low: number; said: string[]; panel: [number, number, number, number] }
export const NONE = "No conditions — this rule always applies.", STAYS = "These conditions can’t be edited here. They stay as stored.";
/** Everything a step needs in ONE look into the page; it marks the parts of the first condition (data-t302-…) and every switch row. */
export const read = (p: Page) => p.evaluate(String.raw`(() => {
  const clean = t => (t || "").replace(/\s+/g, " ").trim(), rect = e => e.getBoundingClientRect(), win0 = document.querySelector(${N(WINDOW)});
  const drawn = e => { const r = rect(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")).replace(/^[▸▾▴▼▲›‹\s]+|[▸▾▴▼▲›‹*:\s]+$/g, "");
  const css = e => getComputedStyle(e), clear = c => c === "rgba(0, 0, 0, 0)" || c === "transparent", LIGHT = "rgb(247, 249, 252)", after = (a, b) => !!(a.compareDocumentPosition(b) & 4);
  const mark = (k, e, v = "") => { if (e) e.setAttribute("data-t302-" + k, v); }; for (const e of document.querySelectorAll("*")) for (const a of [...e.attributes]) if (a.name.startsWith("data-t302-")) e.removeAttribute(a.name);
  const out = { open: false, boxes: [], shape: "", words: [], none: 0, sentences: [], advanced: 0, line: 0, quiet: null, fold: "none", code: null, adds: 0, between: [], bar: false, left: 0, out: [], low: 0, said: [], panel: [0, 0, 0, 0] };
  const nameBox = document.querySelector("#lg-frr-name"); if (!win0 || !nameBox || !drawn(nameBox)) return out; out.open = true; out.left = rect(nameBox).left;
  const all = [...win0.querySelectorAll("*")].filter(e => !e.closest("script, style, option, optgroup, svg, template")), save = all.find(e => e.matches("button") && drawn(e) && clean(e.innerText) === "Save rule");
  let win = win0; for (let x = save; x && x !== document.body; x = x.parentElement) if (x.contains(nameBox) && !clear(css(x).backgroundColor)) { win = x; break; } const w = rect(win); out.panel = [w.left, w.top, w.right, w.bottom];
  const pen = document.createElement("canvas").getContext("2d");
  const ctl = e => { if (!e) return null; const r = rect(e), s = css(e), list = e.matches("select"), field = list || e.matches("input, textarea"), text = list ? clean(e.selectedOptions[0]?.text) : field ? e.value : clean(e.innerText); let whole = true;
    if (field) { pen.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const shown = e.type === "date" ? "00/00/0000" : e.type === "time" ? "00:00 AM" : text, more = /^(date|time)$/.test(e.type) ? 18 : 0;
      whole = pen.measureText(shown).width + more <= e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1 || !!text && clean(e.title).includes(clean(text)); } else whole = e.scrollWidth <= e.clientWidth + 1 || !e.clientWidth;
    let g = e; while (g && clear(css(g).backgroundColor)) g = g.parentElement; const frame = ["Top", "Right", "Bottom", "Left"].some(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" && !clear(s["border" + k + "Color"]));
    return { text, x: r.left, y: r.top, w: r.width, h: r.height, mid: (r.top + r.bottom) / 2, whole, ground: clear(s.backgroundColor) && !field ? "none" : css(g || e).backgroundColor, tag: e.tagName.toLowerCase() + (e.type ? ":" + e.type : ""), blank: list && !text, ink: s.color, frame, title: clean(e.title), num: e.type === "number" || /^(numeric|decimal)$/.test(e.inputMode || "") }; };
  const isOr = e => e.matches("button") && clean(e.innerText) === "+ or", fields = all.filter(e => e.matches("[aria-label=Field]") && drawn(e)), groups = [];
  for (const f of fields) { let box = null; for (let x = f.parentElement; x && x !== win && !box; x = x.parentElement) if (css(x).backgroundColor === LIGHT) box = x;
    for (let x = f.parentElement; x && x !== win && !box; x = x.parentElement) if ([...x.querySelectorAll("button")].some(isOr)) box = x; box = box || f.parentElement;
    const g = groups.find(g => g.box === box); if (g) g.fields.push(f); else groups.push({ box, fields: [f] }); }
  let count = 0, first = true;
  for (const g of groups) { const b = rect(g.box), mine = [...g.box.querySelectorAll("*")].filter(e => all.includes(e)), rows = []; if (first) mark("box", g.box);
    g.fields.forEach((f, i) => { const to = g.fields[i + 1], here = mine.filter(e => after(f, e) && (!to || after(e, to)) && !e.contains(f)), seen = here.filter(drawn), pick = c => seen.find(e => e.matches(c)) || null;
      const controls = seen.filter(e => e.matches("input:not([type=checkbox], [type=radio]), select, textarea") && !e.matches("[role=switch]")), custom = pick('[aria-label="Custom field name"]'), op = pick("[aria-label=Condition]"), entry = pick('[aria-label="New value"]');
      const isKind = e => e.matches("select") && [...e.options].some(o => clean(o.text) === "Text") && [...e.options].some(o => clean(o.text) === "Number"), kinds = controls.filter(isKind), kind = kinds.find(k => !/new value/i.test(k.getAttribute("aria-label") || "")) || null;
      const values = controls.filter(e => e.matches(".lg-rb-value, .lg-rb-from, .lg-rb-to, [aria-label=Value], [aria-label=From], [aria-label=To], [aria-label=Answer]") && !/to add/.test(e.getAttribute("aria-label") || "")), other = controls.filter(e => ![custom, op, entry, kind, ...values].includes(e));
      // whatever it says, the row's remove button is its button that is no switch, no Add, no "+ or" and not the × of a mark (a mark holds its own word, but no box and no list)
      const ofMark = e => { if (clean(e.innerText) !== "×") return false; let x = e; while (x.parentElement && clean(x.innerText) === "×") x = x.parentElement; return !x.contains(f) && !x.querySelector("input, select, textarea"); };
      const byPlace = e => !/^(Add|Add answer|\+ or|\+ Add condition)$/.test(clean(e.innerText)) && !ofMark(e);
      const buttons = seen.filter(e => e.matches("button") && !e.matches("[role=switch]")), remove = buttons.find(e => clean(e.innerText) === "Remove") || buttons.find(e => /^Remove condition/.test(e.getAttribute("aria-label") || "")) || buttons.find(byPlace) || null;
      const crosses = buttons.filter(e => e !== remove && clean(e.innerText) === "×"), marks = crosses.map(e => { let x = e; while (x.parentElement && clean(x.innerText) === "×") x = x.parentElement; return clean(x.innerText).replace(/\s*×$/, ""); });
      const switches = here.filter(e => e.matches("[role=switch], input[type=checkbox]") && !e.querySelector("input[type=checkbox]")).flatMap(e => { const label = e.closest("label") || e.labels?.[0] || null, face = drawn(e) ? e : label && drawn(label) ? label : null; if (!face) return []; let x = label || e; while (x.parentElement && x !== g.box && !clean(x.innerText)) x = x.parentElement;
        const text = clean(x.innerText) || clean(e.getAttribute("aria-label")), q = rect(face); mark("switch", face, String(count) + ":" + text); return [{ text, on: e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true", inBox: q.left >= b.left - 1 && q.right <= b.right + 1, e }]; });
      let scrolls = false; if (switches.length) for (let x = switches[0].e.parentElement; x && x !== g.box.parentElement; x = x.parentElement) if (/auto|scroll/.test(css(x).overflowY) && x.scrollHeight > x.clientHeight + 1) scrolls = true;
      const texts = seen.filter(e => own(e) && !e.closest("button, label, select, [role=switch]")), hint = texts.filter(e => !/^(or|and)$/.test(own(e)) && !crosses.some(c => e.contains(c) || e.parentElement.contains(c))).map(own).filter(t => !switches.some(s => s.text.includes(t))).join(" / ");
      if (first) { mark("field", f); mark("op", op); mark("value", values[0]); mark("kind", kind); mark("remove", remove); first = false; } count++;
      rows.push({ field: ctl(f), op: ctl(op), custom: ctl(custom), kind: ctl(kind), values: values.map(ctl), entry: ctl(entry), other: other.map(ctl), switches: switches.map(({ text, on, inBox }) => ({ text, on, inBox })), scrolls, marks, remove: ctl(remove), hint, ops: op ? [...op.options].map(o => clean(o.text)) : [] }); });
    out.boxes.push({ ground: css(g.box).backgroundColor, x: b.left, y: b.top, right: b.right, bottom: b.bottom, rows, ors: mine.filter(e => isOr(e) && drawn(e)).length }); }
  // the words between, in the order of the page; the "and" between two numbers stands inside a row and is no word between conditions
  const between = all.filter(e => /^(or|and)$/.test(own(e)) && drawn(e) && !(own(e) === "and" && groups.some(g => g.box.contains(e)))), order = [...fields, ...between].sort((a, b) => after(a, b) ? -1 : 1); let last = null;
  out.words = between.map(e => ({ text: own(e), ink: css(e).color, frame: !!ctl(e).frame || css(e).backgroundColor === "rgb(255, 255, 255)" }));
  for (const e of order) { const g = groups.find(g => g.box.contains(e)) || null; if (g !== last) { if (last) out.shape += "]"; out.shape += (out.shape ? " " : "") + (g ? "[" : ""); } else out.shape += " "; out.shape += fields.includes(e) ? clean(e.selectedOptions[0]?.text) : own(e); last = g; } if (last) out.shape += "]";
  out.shape = out.shape.replace(/\s+/g, " ");
  const texts = all.filter(e => own(e) && drawn(e)), whole = t => texts.filter(e => clean(e.innerText) === t).length; out.none = whole(${N(NONE)}); out.line = whole(${N(STAYS)});
  const stays = texts.find(e => clean(e.innerText) === ${N(STAYS)}); if (stays) { const g = document.createRange(), tops = []; g.selectNodeContents(stays); for (const k of g.getClientRects()) if (k.width > 1 && !tops.some(t => Math.abs(t - k.top) <= 4)) tops.push(k.top); out.quiet = { size: parseFloat(css(stays).fontSize), ink: css(stays).color, rows: tops.length }; }
  for (const e of texts) if (/Matches when|Always matches|matches? when/i.test(own(e))) { if (!out.sentences.length) mark("sentence", e); out.sentences.push(clean(e.innerText).slice(0, 120)); }
  const adv = texts.filter(e => own(e) === "Advanced"); out.advanced = adv.length; mark("advanced", adv[0] && (adv[0].closest("details") || adv[0]));
  const head = texts.find(e => own(e) === "Stored conditions"), fold = head && head.closest("summary, button, [role=button]"); if (fold) { mark("fold", fold); out.fold = (fold.matches("summary") ? fold.parentElement.open : fold.getAttribute("aria-expanded") === "true") ? "open" : "closed"; }
  const codes = all.filter(e => e.matches("pre, code, textarea, div, p") && /^\s*[\[{]/.test(e.matches("textarea") ? e.value : e.textContent) && /"(field|groups)"/.test(e.matches("textarea") ? e.value : e.textContent)), c = codes.filter(drawn).pop() || codes.pop();
  if (c) { mark("code", c); const t = c.matches("textarea") ? c.value : c.textContent; let s = c, scrolls = false; for (let x = c; x && x !== win; x = x.parentElement) if (/auto|scroll/.test(css(x).overflowY) && x.scrollHeight > x.clientHeight + 1) { scrolls = true; s = x; break; }
    out.code = { text: t, tag: c.tagName.toLowerCase(), editable: c.matches("textarea") && !c.readOnly && !c.disabled || c.isContentEditable, wide: Math.max(c.scrollWidth - c.clientWidth, 0), h: rect(s).height, scrolls, seen: drawn(c) }; }
  out.adds = all.filter(e => e.matches("button") && drawn(e) && clean(e.innerText) === "+ Add condition").length;
  const any = texts.find(e => own(e) === "Match any" && !fields.some(f => f.contains(e))), top = groups[0] ? rect(groups[0].box).top : null; out.bar = !!any && texts.some(e => own(e) === "Match all");
  if (any && top !== null) out.between = texts.filter(e => rect(e).top >= rect(any).bottom - 1 && rect(e).bottom <= top + 1).map(own);
  // what leaves the window: boxes and painted words, unless a scrolling area of their own holds them
  for (const e of all) { if (!drawn(e) || !win.contains(e) || e === win) continue; let held = false; for (let x = e.parentElement; x && x !== win; x = x.parentElement) if (css(x).overflowX !== "visible") { held = true; break; } if (held) continue;
    let q = rect(e), l = q.left, r = q.right; if (own(e)) { const g = document.createRange(); g.selectNodeContents(e); for (const k of g.getClientRects()) { l = Math.min(l, k.left); r = Math.max(r, k.right); } if (css(e).overflowX !== "visible") { l = q.left; r = q.right; } }
    if (l < w.left - .5 || r > w.right + .5) out.out.push((e.getAttribute("aria-label") || own(e).slice(0, 30) || e.tagName) + " goes from " + Math.round(l) + " to " + Math.round(r) + ", the window from " + Math.round(w.left) + " to " + Math.round(w.right)); }
  if (win.scrollWidth > win.clientWidth + 1) out.out.push("the window scrolls sideways: " + win.scrollWidth + " in " + win.clientWidth); out.out = out.out.slice(0, 6);
  out.low = Math.max(0, ...[...win.querySelectorAll("[data-t302-field], [data-t302-op], [data-t302-value], [data-t302-remove]")].map(e => rect(e).bottom));
  if (save) out.said = texts.filter(e => after(save, e) && !e.closest("button") && rect(e).top >= rect(save).bottom - 1).map(e => clean(e.innerText)); return out; })()`) as Promise<Read>;

/* ---------- what the rows say ---------- */
export type Finding302 = { rule: Rule8; says: string };
export type Rule8 = "Layout" | "One place" | "Words" | "Controls" | "Look" | "Minimal" | "Phone and computer" | "Clear";
export const ALWAYS_TEXT = /^(UTM (Source|Medium|Campaign|Content)|FB Placement|State|Device|OS)$/, FEW = /^(UTM (Source|Medium|Campaign|Content)|State|Device|OS)$/;
const R = Math.round, red = (c: string) => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return m[0]! > 150 && m[1]! < 100 && m[2]! < 100; }, pale = (c: string) => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return m[0]! >= 80; };
/** The eight rules on the conditions of a window; every sentence names the condition. */
export function conditionTold(r: Read, width: number, tall = width === 390 ? 844 : 900, inSight = true): Finding302[] {
  const out: Finding302[] = [], say = (rule: Rule8, says: string) => out.push({ rule, says }), wide = width > 900; if (!r.open) return [{ rule: "Clear", says: "no window is open" }];
  for (const s of r.sentences) say("One place", `a sentence says the conditions again: ${s}`); if (r.advanced) say("One place", `"Advanced" stands ${r.advanced} times`);
  if (r.none > (r.boxes.length || r.line ? 0 : 1)) say("One place", `the line about no conditions stands ${r.none} times beside ${r.boxes.length} boxes`);
  for (const o of r.out) say("Phone and computer", o); for (const t of r.words) if (t.frame || !pale(t.ink)) say("Look", `"${t.text}" between conditions isn't quiet text: ${t.ink}${t.frame ? ", with a frame" : ""}`);
  r.boxes.forEach((b, i) => { if (b.ground !== "rgb(247, 249, 252)") say("Look", `box ${i + 1} stands on ${b.ground}, not on #F7F9FC`); if (Math.abs(b.x - r.left) > 1.5) say("Layout", `box ${i + 1} starts at ${R(b.x)}, Rule name at ${R(r.left)}`);
    if (b.ors !== 1) say("Clear", `box ${i + 1} has ${b.ors} buttons "+ or"`);
    for (const c of b.rows) { const n = `${c.field.text || "a condition"}: `, small = [c.field, c.op, c.custom, c.kind, ...c.values].filter(Boolean) as Ctl[], text = FEW.test(c.field.text);
      for (const k of small) { if (k.ground !== "rgb(255, 255, 255)") say("Look", `${n}${k.text} stands on ${k.ground}, not on white`); if (k.h > 44) say("Controls", `${n}${k.text} is ${R(k.h)} px high`); if (k.blank) say("Clear", `${n}a list shows nothing`);
        if (!k.whole) say("Phone and computer", `${n}"${k.text}" is cut (${R(k.w)} px) and no title says it whole`); if (k.y > tall && inSight) say("Minimal", `${n}"${k.text}" isn't in sight, it stands at ${R(k.y)}`);
        if (k.x < b.x - 1 || k.x + k.w > b.right + 1 || k.y < b.y - 1 || k.y + k.h > b.bottom + 1) say("Layout", `${n}"${k.text}" stands outside its box`); }
      // a box nobody can read or type into is a fault although its title says all
      for (const [k, what, least] of [[c.field, "field", 80], [c.custom, "field", 80], [c.op, "comparison", 60], ...[...c.values, c.entry].map(v => [v, "value", v?.num ? 50 : 60])] as [Ctl | null, string, number][]) if (k && k.w < least - .5) say("Phone and computer", `${n}the box for the ${what} "${k.text}" is ${R(k.w)} px wide, not at least ${least}`);
      if (!c.op) say("Clear", n + "no comparison"); const odd = c.ops.filter(o => /\(/.test(o)); if (odd.length) say("Words", `${n}the comparison says it twice: ${odd.slice(0, 3).join(", ")}`);
      if (text && c.kind) say("Controls", `${n}a box "${c.kind.text}" for the kind of value`);
      if (!c.remove) say("Clear", n + "no Remove"); else { if (c.remove.text !== "Remove") say("Words", `${n}the button says "${c.remove.text}", not "Remove"`); if (!red(c.remove.ink) || c.remove.frame) say("Look", `${n}Remove is ${c.remove.ink}${c.remove.frame ? " in a frame" : ""}, not red text`); }
      // one line on a wide window, two on a phone
      const line = [c.field, c.op, ...c.values, c.remove].filter(Boolean) as Ctl[], off = line.filter(k => Math.abs(k.mid - c.field.mid) > 3); if (wide && !c.custom && off.length) say("Phone and computer", `${n}not on one line: ${off.map(k => `${k.text || k.tag} ${R(k.mid - c.field.mid)} px lower`).join(", ")}`);
      if (!wide && c.op && Math.abs(c.op.mid - c.field.mid) > 3 && !c.custom) say("Phone and computer", `${n}the comparison stands ${R(c.op.mid - c.field.mid)} px under the field`);
      if (!wide) { const mids: number[] = []; for (const k of [c.field, c.op, c.kind, c.custom, ...c.values, c.remove].filter(Boolean) as Ctl[]) if (!mids.some(m => Math.abs(m - k.mid) <= 8)) mids.push(k.mid); const may = c.kind || c.custom || c.values.length > 1 || /date|time/.test(c.values[0]?.tag ?? "") ? 3 : 2; if (mids.length > may) say("Phone and computer", `${n}${mids.length} lines, not ${may}`); }
      if (c.switches.length > 6 && !c.scrolls) say("Minimal", `${n}${c.switches.length} switch rows don't scroll inside`); if (c.switches.some(s => !s.inBox)) say("Layout", n + "a switch row leaves the light box"); } });
  return out;
}

/** The line `STAYS` is a quiet one: letters of 10.5 px, one row, the faint colour #8A93A3 of the line about no conditions. Whether it stands there at all is asked elsewhere. */
export function quietTold(r: Read): Finding302[] {
  const q = r.quiet, out: string[] = []; if (!q) return []; if (Math.abs(q.size - 10.5) > .3) out.push(`letters of ${q.size} px, not 10.5`); if (q.rows !== 1) out.push(`${q.rows} rows, not one`); if (q.ink !== "rgb(138, 147, 163)") out.push(`${q.ink}, not #8A93A3`);
  return out.map(says => ({ rule: "Look", says: `the line "These conditions can’t be edited here …" isn't quiet: ${says}` }));
}

/* ---------- presses ---------- */
export interface Put { field: string; op?: string; values?: string[]; custom?: string; or?: boolean; on?: string[] }
/** One more condition: + Add condition, or + or in the last box; then field, comparison, value(s), answers of a list. */
export async function put(p: Page, c: Put) {
  await inWindow(p, c.or ? "\\+ or" : "\\+ Add condition").last().click(); await p.locator("[aria-label=Field]:visible").last().selectOption(c.custom ? "__lgcustom__" : c.field);
  if (c.custom) await p.locator('[aria-label="Custom field name"]:visible').last().fill(c.custom);
  if (c.op) await p.locator("[aria-label=Condition]:visible").last().selectOption(c.op); const v = c.values ?? [];
  if (c.op === "range") { await p.locator("[aria-label=From]:visible").last().fill(v[0]!); await p.locator("[aria-label=To]:visible").last().fill(v[1]!); } else if (v.length) await p.locator(".lg-rb-value:visible").last().fill(v[0]!);
  for (const one of c.on ?? []) await answer(p, one); await settle(p);
}
/** An answer of the last list turned on: its switch row, else (the version before) the list Answer to add with Add answer, else the box for a value of one's own. */
export async function answer(p: Page, label: string) {
  if (await flip(p, label)) return; const list = p.locator('[aria-label="Answer to add"]:visible').last();
  if (await list.count() && (await list.locator("option").allTextContents()).includes(label)) { await list.selectOption({ label }); await inWindow(p, "Add answer").last().click(); return; }
  await p.locator('[aria-label="New value"]:visible').last().fill(label); await inWindow(p, "Add").last().click();
}
/** Presses the switch row with this text; false when there is none. */
export async function flip(p: Page, text: string): Promise<boolean> { await read(p); const it = p.locator("[data-t302-switch]"), at = (await it.evaluateAll((all: any[]) => all.map(e => e.getAttribute("data-t302-switch").replace(/^\d+:/, "")))).findIndex(t => t.includes(text)); if (at < 0) return false; await it.nth(at).click(); await settle(p); return true; }
export async function removeAt(p: Page, n: number) { const all = p.locator(`${WINDOW} button:visible`).filter({ hasText: /^\s*Remove\s*$/ }), old = p.locator(`${WINDOW} [aria-label="Remove condition"]:visible`); await (await all.count() ? all : old).nth(n).click(); await settle(p); }

/* ---------- the keyboard ---------- */
const LAST = `const win = document.querySelector(${N(WINDOW)}), clean = t => (t || "").replace(/\\s+/g, " ").trim(), a = document.activeElement`;
/** Where the keyboard stands: the condition (0 = the first, -1 = none) and the part of it. */
export const keyboardAt = (p: Page) => p.evaluate(`(() => { ${LAST}; if (!a || a === document.body) return { row: -1, part: "the page's body" }; const name = clean(a.getAttribute("aria-label") || a.innerText).slice(0, 40) || a.tagName.toLowerCase(); if (!win || !win.contains(a)) return { row: -1, part: name + ", outside the window" };
  const row = [...win.querySelectorAll("[aria-label=Field]")].filter(f => f.checkVisibility() && (f === a || f.compareDocumentPosition(a) & 4)).length - 1, is = c => a.matches(c), kind = is("select") && ["Text", "Number"].every(t => [...a.options].some(o => clean(o.text) === t));
  return { row, part: is('[aria-label=Field], [aria-label="Custom field name"]') ? "field" : is("[aria-label=Condition]") ? "comparison" : kind ? "kind" : is('.lg-rb-value, .lg-rb-from, .lg-rb-to, [aria-label=Value], [aria-label=From], [aria-label=To], [aria-label=Answer], [aria-label="New value"]') ? "value" : name }; })()`) as Promise<{ row: number; part: string }>;
/** Nothing when the keyboard stands in this condition: its field, comparison or value (the kind is part of the value). */
export async function keyboardLost(p: Page, row: number, after: string): Promise<string> { const at = await keyboardAt(p); return at.row === row && /^(field|comparison|kind|value)$/.test(at.part) ? "" : `after ${after} the keyboard stands on ${at.part}${at.row >= 0 ? ` of condition ${at.row + 1}` : ""}, not in condition ${row + 1}`; }
/** Tab until `a`, the element with the keyboard, is the one meant (an expression in the page); false when it isn't reached. */
export async function tabTo(p: Page, meant: string, most = 15): Promise<boolean> { for (let i = 0; i < most; i++) { await p.keyboard.press("Tab"); if (await p.evaluate(`(() => { ${LAST}; return !!a && !!(${meant}); })()`)) return true; } return false; }
/** One press on a switch row: Space after Tab from the comparison, the mouse on its words, the mouse on the switch itself. Says what is missing, else nothing. */
export async function pressRow(p: Page, text: string, how: "Space" | "words" | "switch"): Promise<string> {
  await read(p); const it = `[...document.querySelectorAll("[data-t302-switch]")].find(e => e.getAttribute("data-t302-switch").includes(${N(text)}))`; if (!await p.evaluate(`!!${it}`)) return `"${text}" is no switch row`;
  if (how === "Space") { await p.locator("[aria-label=Condition]:visible").last().focus(); if (!await tabTo(p, `(m => (m.closest("label") || m).contains(a))(${it})`)) return `Tab doesn't reach the switch row "${text}"`; await p.keyboard.press("Space"); return ""; }
  const at = await p.evaluate(`(() => { ${LAST}; const m = ${it}; m.scrollIntoView({ block: "center", behavior: "instant" }); let row = m; while (row.parentElement && !clean(row.innerText).includes(${N(text)})) row = row.parentElement; const mid = r => [r.left + r.width / 2, r.top + r.height / 2];
    const walk = document.createTreeWalker(row, 4); let t = null; while (!t && walk.nextNode()) if (clean(walk.currentNode.data).includes(${N(text)})) t = walk.currentNode; const range = document.createRange(); range.selectNodeContents(t || row); const words = range.getBoundingClientRect(); if (${N(how)} === "words") return mid(words);
    const face = [m, ...row.querySelectorAll("*")].find(e => { const r = e.getBoundingClientRect(); return !clean(e.textContent) && r.width >= 10 && r.width <= 80 && r.height >= 10; }); if (face) return mid(face.getBoundingClientRect());
    const r = m.getBoundingClientRect(); return [words.left - r.left > 20 ? r.left + 10 : r.right - 10, r.top + r.height / 2]; })()`) as [number, number];
  await p.mouse.click(at[0], at[1]); return "";
}
/** How far the box for a value of one's own, its kind (where there is one) and Add stand from one line: nothing within 3 px. */
export async function entryLine(p: Page): Promise<string> {
  const parts = { "the box": p.locator('[aria-label="New value"]:visible').last(), "its kind": p.locator('select[aria-label*="new value" i]:visible').last(), Add: inWindow(p, "Add").last() }, mids: [string, number][] = [];
  for (const [n, e] of Object.entries(parts)) { const b = await e.count() ? await e.boundingBox() : null; if (b) mids.push([n, b.y + b.height / 2]); else if (n !== "its kind") return `${n} for a value isn't there`; }
  const all = mids.map(m => m[1]); return Math.max(...all) - Math.min(...all) <= 3 ? "" : `not on one line: ${mids.map(([n, y]) => `${n} at ${R(y)}`).join(", ")}`;
}
export const conditionsOf = (w: World289, name: string) => { const all = w.rules().filter(r => r.rule_name === name); return all.length === 1 ? String(all[0]!.conditions_json) : `${name} is stored ${all.length} times`; };
export const same = (w: World289, name: string, want: string) => conditionsOf(w, name) === want ? [] : [`stored is ${conditionsOf(w, name)}, wanted ${want}`];

/* ---------- a case, its steps, its end ---------- */
export interface Case302 { h: Here; w: World289; width: number; step: (name: string, faults: (string | Finding302)[], note?: string) => Promise<void>; reads: () => Promise<Read>; ask: Awaited<ReturnType<typeof answers>> }
const about = (r: Read) => !r.open ? "window closed" : [`shape ${r.shape || "none"}`, ...r.boxes.flatMap(b => b.rows).map(c => `${c.op?.text} ${[c.custom, c.kind, ...c.values].filter(Boolean).map(k => k!.text).join("/")}${c.switches.length ? " " + c.switches.map(s => (s.on ? "+" : "-") + s.text).join(",") : ""}${c.marks.length ? " marks " + c.marks : ""}${c.hint ? " hint " + c.hint : ""}`), r.none ? `none ${r.none}` : "", r.line ? "stays line" : "", r.fold !== "none" ? "fold " + r.fold : ""].filter(Boolean).join("; ").slice(0, 700);
export function trial302(what: string, width: number, body: (c: Case302) => Promise<void>) {
  it(`${what} at ${width}`, async () => { const w = await world302(); try {
    let ask!: Case302["ask"]; const h = await here(w as unknown as World, width, async p => { ask = await answers(w.s, p, (m, path) => m !== "GET" && /\/rules(\/|$)/.test(path)); }), reds: string[] = []; await h.load(); let from = h.log.length;
    const reads = () => read(h.p), step: Case302["step"] = async (name, faults, note) => { const f = faults.filter(Boolean).map(x => typeof x === "string" ? x : `${x.rule}: ${x.says}`), sent = h.writes(from).map(e => `${e.method} ${e.status}`); from = h.log.length; reds.push(...f.map(x => `${name}: ${x}`));
      process.stdout.write(["T302", what, width, name, (note ? note + "; " : "") + about(await reads()), sent.length ? "sent " + sent.join(" + ") : "nothing sent", w.rules().filter(r => /^Autumn/.test(String(r.rule_name))).map(r => `${r.rule_name}: ${String(r.conditions_json).slice(0, 420)}`).join(" + ") || "Autumn not stored", f.length ? "WRONG: " + f.join("; ").slice(0, 900) : "ok"].join(" | ") + "\n"); };
    await withEvidence(h.p, `t302-${what}-${width}`.replace(/[ .]/g, "-"), async () => { try { await body({ h, w, width, step, reads, ask }); } catch (e) { await step("ended early", [String(e).slice(0, 500)]); } expect(reds, `${what} at ${width}`).toEqual([]); });
  } finally { await w.close(); } }, 60_000);
}
/** Save rule, the text stored, a reload, Edit: the window shows the same conditions as before. */
export async function savedAndBack(c: Case302, want: string, name = "Autumn") {
  const seen = (r: Read) => N([r.shape, r.boxes.flatMap(b => b.rows).map(x => [x.op?.text, x.custom?.text, x.kind?.text, x.values.map(v => v.text), x.switches.map(s => [s.text, s.on]), x.marks])]), before = seen(await c.reads());
  await saveRule(c.h); await c.step("Save rule", same(c.w, name, want)); await c.h.load(); await edit(c.h, name); const after = seen(await c.reads()); await c.step("reload, Edit", after === before ? [] : [`the window shows ${after}, before the Save ${before}`]);
}

/* ---------- planted faults ---------- */
const el = (k: string) => `document.querySelector("[data-t302-${k}]")`;
/** Puts right what the version before has wrong, so that each fault is a new one there too; on a right page it changes nothing. */
const RIGHT = `{ const hide = e => { if (e) style(e, "display:none"); }; for (const e of win.querySelectorAll("[data-t302-sentence], [data-t302-advanced], [data-t302-kind]")) hide(e);
  const b = ${el("box")}, r = ${el("remove")}, o = ${el("op")}; if (getComputedStyle(b).backgroundColor !== "rgb(247, 249, 252)") style(b, "background-color:#F7F9FC"); if (r.innerText.trim() !== "Remove") words(r, "Remove");
  for (const x of o.options) if (/\\(/.test(x.text)) { const t = x.text; x.text = t.replace(/ \\(.*/, ""); back.push(() => { x.text = t; }); } }`;
/** The remove button with another word, and no name for readers that would still give it away. */
const SAYS = (word: string) => `{ const r = ${el("remove")}, a = r.getAttribute("aria-label"); words(r, ${N(word)}); if (a !== null) { r.setAttribute("aria-label", ${N(word)}); back.push(() => r.setAttribute("aria-label", a)); } }`;
interface Plant { rule: Rule8; what: string; put: string; heard: RegExp }
export const EIGHT: Plant[] = [
  { rule: "Layout", what: "the light box 24 px to the right", put: `style(${el("box")}, "transition:none;position:relative;left:24px")`, heard: /box 1 starts at/ },
  { rule: "One place", what: "the sentence above the conditions back", put: `add(win.querySelector("[data-t302-box]").parentElement, '<p>Matches when UTM Source is "winter".</p>')`, heard: /a sentence says/ },
  { rule: "Words", what: "x instead of Remove", put: SAYS("×"), heard: /the button says "×"/ },
  { rule: "Controls", what: "a box Text for the kind of value", put: `{ const v = ${el("value")}, t = document.createElement("select"); t.setAttribute("aria-label", "Value type"); for (const x of ["Text", "Number", "Yes/no"]) t.add(new Option(x)); v.before(t); back.push(() => t.remove()); }`, heard: /for the kind of value/ },
  { rule: "Look", what: "the box on magenta", put: `style(${el("box")}, "transition:none;background-color:#ff00ff")`, heard: /stands on rgb\(255, 0, 255\)/ },
  { rule: "Minimal", what: "the value two windows further down", put: `style(${el("value")}, "transition:none;position:relative;top:200vh")`, heard: /isn't in sight/ },
  { rule: "Phone and computer", what: "the value box 20 px wide", put: `style(${el("value")}, "transition:none;flex:none;box-sizing:border-box;width:20px;min-width:0;max-width:20px"); { const v = ${el("value")}, t = v.getAttribute("title"); v.setAttribute("title", v.value); back.push(() => t === null ? v.removeAttribute("title") : v.setAttribute("title", t)); }`, heard: /the box for the value .* is 20 px wide/ },
  { rule: "Clear", what: "the comparison opens blank", put: `{ const o = ${el("op")}, i = o.selectedIndex; o.selectedIndex = -1; back.push(() => { o.selectedIndex = i; }); }`, heard: /a list shows nothing/ },
];
export const MORE: Plant[] = [
  { rule: "Words", what: "Drop instead of Remove", put: SAYS("Drop"), heard: /the button says "Drop"/ },
  { rule: "Words", what: "is (=) in the comparison", put: `{ const x = ${el("op")}.options[0], t = x.text; x.text = "is (=)"; back.push(() => { x.text = t; }); }`, heard: /says it twice/ },
  { rule: "One place", what: "a line about no conditions beside a condition", put: `add(win.querySelector("[data-t302-box]").parentElement, ${N(`<div>${NONE}</div>`)})`, heard: /about no conditions/ },
  { rule: "One place", what: "the fold Advanced", put: `add(win.querySelector("[data-t302-box]").parentElement, "<details><summary>Advanced</summary></details>")`, heard: /"Advanced" stands/ },
  { rule: "Phone and computer", what: "the light box out of the window", put: `style(${el("box")}, "transition:none;position:relative;left:600px")`, heard: /goes from/ },
];
export async function plantAll(p: Page, screen: string, width: number, faults: Plant[]): Promise<string[]> {
  const missed: string[] = [], tell = async () => N(conditionTold(await read(p), width)); await read(p); const page = () => p.evaluate(`document.querySelector(${N(WINDOW)}).outerHTML.replace(/ data-t302-[a-z]+="[^"]*"/g, "").replace(/ style=""/g, "")`) as Promise<string>, before = await page();
  for (const f of faults) try { await read(p); const base = new Set((JSON.parse(await planted(p, RIGHT, tell)) as Finding302[]).map(x => x.rule + x.says)); await read(p);
    const news = (JSON.parse(await planted(p, `${RIGHT} ${f.put}`, async () => { await settle(p); return tell(); })) as Finding302[]).filter(x => x.rule === f.rule && !base.has(x.rule + x.says)), hit = news.find(x => f.heard.test(x.says));
    if (hit) noteBreak(f.rule, `${screen} ${width}: ${f.what}`, hit.says.slice(0, 300)); else missed.push(`${f.rule} did not notice: ${f.what}; heard ${N(news.map(x => x.says)).slice(0, 200)}`); if (await page() !== before) missed.push("not taken out again: " + f.what);
  } catch (e) { missed.push(`could not be planted: ${f.what}: ${String(e).slice(0, 200)}`); }
  return missed;
}

/* ---------- design ---------- */
/** T289's judge for the window's older parts, this file's for the conditions. The page behind the window isn't judged. */
export async function designTold(p: Page, screen: string, address: boolean, width: number): Promise<(string | Finding302)[]> {
  await settle(p); await markOld(p); const it = address ? place(p, screen) : placeOf(p, screen as never), all = await judgeView(p, it, address ? "redirect before" : "new");
  return [...all.map(t => ({ rule: t.rule as Rule8, says: t.says })), ...conditionTold(await read(p), width)];
}
