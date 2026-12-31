// T301: an offer rule's address with its switch off. Written from the page of the order and its rulings alone.
// The set-up is T289's, the window's pieces are T249's and T289's; own here: one reader of the whole window with its red line, and the steps.
import { exactWait } from "./page-ready";
import type { Page } from "playwright";
import { noteBreak } from "./cms-design";
import { WINDOW, inWindow, notWhole, planted, settle, until, type Here } from "./dyn-t249";
import { LONG_OFFER, newRule, pick, pickOffer, pickType, shows, type, wanted, world, type World289 } from "./dyn-t289";
import { measure, fresh, type Place, type Rule, type Screen } from "./dyn-t275-design";
import { mark, placeOf, rowFindings, type Told } from "./dyn-t289d";

export const LINE = "Allowed URL: switch on “On approved list” or empty the box.";
export const ADDRESS = "https://partner.example.com/land", NAME = "Autumn";
const N = JSON.stringify;

/** T289's world with the host approved from the start. */
export async function approvedWorld() { const w = await world(); (w.s.env as Record<string, unknown>).LEADGEN_REDIRECT_URL_ALLOWLIST = "partner.example.com"; return w; }

/* ---------- the one reader ---------- */
interface Box { left: number; top: number; right: number; bottom: number }
export interface State { open: boolean; panel: Box | null; save: Box | null; low: number; under: string; fold: "open" | "closed" | "none"; address: string; addressSeen: boolean; switch: "on" | "off" | "none";
  lines: { text: string; times: number }[]; line: null | { box: Box; words: Box; rows: number; colour: string; size: number; weight: string; grounds: string[]; inside: boolean } }
/** Everything a step needs, read in ONE look; it marks the line (data-t249-line, as `planted` wants it), the fold, the box and the switch. */
export const state = (p: Page) => p.evaluate(`(() => { const LINE = ${N(LINE)};
  const clean = t => (t || "").replace(/\\s+/g, " ").trim(), own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")).replace(/^[▸▾▴▼▲›‹+\\s]+|[▸▾▴▼▲›‹*:\\s]+$/g, "");
  const drawn = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const box = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  for (const a of ["data-t249-line", "data-t301-fold", "data-t301-box", "data-t301-switch"]) for (const e of document.querySelectorAll("[" + a + "]")) e.removeAttribute(a);
  const root = document.querySelector(${N(WINDOW)}), name = document.querySelector("#lg-frr-name"), open = !!root && !!name && drawn(name);
  const out = { open, panel: null, save: null, low: NaN, under: "", fold: "none", address: "", addressSeen: false, switch: "none", lines: [], line: null };
  // the line, wherever it is drawn: the deepest elements that hold its words
  const holds = [...document.body.querySelectorAll("*")].filter(e => !e.matches("script, style, template, option") && clean(e.textContent).includes(LINE)), hits = holds.filter(e => ![...e.children].some(c => holds.includes(c)) && drawn(e) && clean(e.innerText).includes(LINE));
  out.lines = hits.map(e => ({ text: clean(e.innerText), times: clean(e.innerText).split(LINE).length - 1 }));
  let panel = null;
  if (open) {
    const buttons = [...root.querySelectorAll("button")].filter(b => drawn(b) && /^(Save rule|Cancel|Delete)$/.test(clean(b.innerText))), save = buttons.find(b => clean(b.innerText) === "Save rule");
    for (let x = save; x && x !== document.body && !panel; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (x.contains(name) && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") panel = x; }
    if (panel) out.panel = box(panel); if (save) out.save = box(save); if (buttons.length === (document.getElementById("lg-frr-modal-title").textContent.trim() === "New rule" ? 2 : 3)) out.low = Math.max(...buttons.map(b => b.getBoundingClientRect().bottom));
    if (save) out.under = [...root.querySelectorAll("*")].filter(e => !e.closest("button, script, style, option") && own(e) && drawn(e) && e.getBoundingClientRect().top >= save.getBoundingClientRect().bottom - 1).map(e => clean(e.innerText)).join(" / ").slice(0, 200);
    const all = [...root.querySelectorAll("*")].filter(e => !e.closest("script, style, option, svg"));
    const head = all.find(e => own(e) === "Allowed URL" && drawn(e) && e.closest("summary, button, [role=button]")), fold = head && head.closest("summary, button, [role=button]");
    if (fold) { fold.setAttribute("data-t301-fold", ""); out.fold = (fold.matches("summary") ? fold.parentElement.open : fold.getAttribute("aria-expanded") === "true") ? "open" : "closed"; }
    const spoken = e => clean(e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") || "").split(/\\s+/).filter(Boolean).map(i => document.getElementById(i)?.textContent || "").join(" ") || e.labels?.[0]?.textContent || "").replace(/\\s*[:*]$/, "");
    const boxes = all.filter(e => e.matches("input:not([type=checkbox], [type=radio], [type=hidden]), textarea") && spoken(e) === "Allowed URL"), b = boxes.find(drawn) || boxes[0];
    if (b) { b.setAttribute("data-t301-box", ""); out.address = b.value; out.addressSeen = drawn(b); }
    const said = all.filter(e => own(e) === "On approved list"), word = said.find(drawn) || said[0], KIND = "[role=switch], input[type=checkbox], button[aria-checked], button[aria-pressed]";
    if (word) { let c = word.closest(KIND) || word.closest("label")?.control || null; for (let x = word; !c && x && x !== root; x = x.parentElement) { const inside = x.querySelectorAll(KIND); if (inside.length > 1) break; c = inside[0] || null; }
      if (c) { out.switch = (c.matches("input") ? c.checked : (c.getAttribute("aria-checked") ?? c.getAttribute("aria-pressed")) === "true") ? "on" : "off"; ([c.closest("label"), c, word].find(e => e && drawn(e)) || c).setAttribute("data-t301-switch", ""); } }
  }
  const e = hits[0];
  if (e) { e.setAttribute("data-t249-line", ""); const range = document.createRange(); range.selectNodeContents(e); const mids = [];
    for (const r of range.getClientRects()) { if (r.width < 1 || r.height < 1) continue; const m = (r.top + r.bottom) / 2; if (!mids.some(x => Math.abs(x - m) < 5)) mids.push(m); }
    const s = getComputedStyle(e), grounds = []; for (let x = e; x && x !== panel && x !== document.body; x = x.parentElement) { const g = getComputedStyle(x); if (x.contains(name)) break; if (g.backgroundColor !== "rgba(0, 0, 0, 0)" && g.backgroundColor !== "rgb(255, 255, 255)" || g.backgroundImage !== "none") grounds.push(g.backgroundColor + " " + g.backgroundImage.slice(0, 40)); }
    out.line = { box: box(e), words: box(range), rows: mids.length, colour: s.color, size: parseFloat(s.fontSize), weight: s.fontWeight, grounds, inside: !!panel && panel.contains(e) }; }
  return out; })()`) as Promise<State>;

const R = (n: number) => Math.round(n * 10) / 10;
/** THE LINE as it must stand; nothing told = right. Each fault under the design rule it belongs to. */
export async function lineTold(p: Page, s: State): Promise<Told[]> {
  const out: Told[] = [], say = (rule: Rule, says: string) => { out.push({ rule, says }); };
  if (!s.line) { say("Clear", `the line isn't drawn anywhere; ${s.open ? `under the buttons stands ${N(s.under)}` : "the window is closed"}`); return out; }
  const { line } = s, times = s.lines.reduce((n, l) => n + l.times, 0);
  if (times !== 1) say("One place", `the line stands ${times} times`); if (s.lines[0]!.text !== LINE) say("Clear", `the line reads ${N(s.lines[0]!.text)}`);
  if (line.rows !== 1) say("Phone and computer", `the line takes ${line.rows} rows, not 1`);
  if (!line.inside || !s.panel) say("Layout", "the line isn't part of the open window");
  else if (line.words.left < s.panel.left || line.words.right > s.panel.right || line.box.top < s.panel.top || line.box.bottom > s.panel.bottom + 1) say("Phone and computer", `the line ${N(line.box)} reaches out of the window ${N(s.panel)}`);
  if (!(line.words.top >= s.low - 1)) say("Layout", `the line isn't under Save rule, Cancel and Delete: it starts at ${R(line.words.top)}, they end at ${R(s.low)}`);
  if (!s.save || Math.abs(line.words.left - s.save.left) > 2) say("Layout", `the line starts at ${R(line.words.left)}, Save rule at ${s.save ? R(s.save.left) : "nowhere"}`);
  if (line.colour !== "rgb(192, 57, 43)" || Math.abs(line.size - 11.5) > 0.1 || line.weight !== "600") say("Look", `the line is ${line.colour} ${line.size}px/${line.weight}, not #C0392B 11.5px/600`);
  if (line.grounds.length) say("Look", `the line has a ground: ${line.grounds.join(", ")}`);
  const cut = await notWhole(p.locator("[data-t249-line]")); if (cut) say("Phone and computer", "the line isn't whole in sight: " + cut);
  return out;
}
/** The writer's measures of the refused window without a condition, give 2 px. */
export function measured(s: State, width: number): Told[] {
  if (!s.panel || !s.save || !s.line) return [{ rule: "Layout", says: "window, Save rule and line can't be measured: one isn't there" }];
  const want: [string, number, number][] = [["the window's top", s.panel.top, 32], ["the window's end", s.panel.bottom, 661], ["Save rule's top", s.save.top, 601], ["the line's top", s.line.box.top, 635], ["the line's width", s.line.box.right - s.line.box.left, width === 390 ? 346 : 536],
    ["the line's left", s.line.words.left, width === 390 ? 22 : 372], ["Save rule's left", s.save.left, width === 390 ? 22 : 372], ...(width === 390 ? [["the window's left", s.panel.left, 10], ["the window's right", s.panel.right, 380]] as [string, number, number][] : [])];
  return want.filter(([, got, should]) => Math.abs(got - should) > 2).map(([what, got, should]) => ({ rule: "Layout" as Rule, says: `${what} is at ${R(got)}, measured was ${should}` }));
}
export const isGone = (s: State) => s.lines.length ? `the line still stands: ${N(s.lines.map(l => l.text))}` : "";

/* ---------- pressing and typing ---------- */
export async function setFold(p: Page, open: boolean) {
  const want = open ? "open" : "closed", now = await state(p); if (now.fold === want) return; if (now.fold === "none") throw new Error("no fold Allowed URL in the window; under the buttons: " + now.under);
  await p.locator("[data-t301-fold]").click(); const after = await until(p, () => state(p), s => s.fold === want, 2000); if (after.fold !== want) throw new Error(`the fold Allowed URL is ${after.fold} after its press, not ${want}`); await settle(p);
}
export async function setSwitch(p: Page, on: boolean) {
  const want = on ? "on" : "off", now = await state(p); if (now.switch === want) return; if (now.switch === "none") throw new Error("no switch On approved list in the window");
  await p.locator("[data-t301-switch]").click(); const after = await until(p, () => state(p), s => s.switch === want, 2000); if (after.switch !== want) throw new Error(`the switch is ${after.switch} after its press, not ${want}`);
}
/** Keys pressed at the end of the box Allowed URL; `all`: over everything in it. */
export async function keys(p: Page, press: string[], all = false) {
  await state(p); const b = p.locator("[data-t301-box]"); await b.click(); await b.evaluate((e: any, whole: boolean) => e.setSelectionRange(whole ? 0 : e.value.length, e.value.length), all); for (const k of press) await p.keyboard.press(k);
}
export async function form(h: Here, w: World289) { const s = await state(h.p); return { ...await shows(h, w), fold: s.fold, address: s.addressSeen || !s.address ? s.address : s.address + " (not in sight)", switch: s.switch }; }
export type Form = Awaited<ReturnType<typeof form>>;
export const differ = (got: Form, want: Partial<Form>) => (Object.keys(want) as (keyof Form)[]).filter(k => got[k] !== want[k]).map(k => `${k} shows ${N(got[k])}, not ${N(want[k])}`);
export const TYPED: Partial<Form> = { name: NAME, type: "Redirect to offer", when: "Before the auction", offer: LONG_OFFER, percent: "50", fold: "open", address: ADDRESS, switch: "off" };
export async function fillNew(h: Here, w: World289) {
  const { p } = h; await newRule(p); await type(p, "Rule name", NAME); await pickType(p, "Redirect to offer"); await pick(p, "When to redirect", "Before the auction"); await pickOffer(p, w.offers.long); await type(p, "Redirect %", 50);
  await setFold(p, true); await setSwitch(p, false); await p.locator("[data-t301-box]").fill(ADDRESS); await settle(p);
}
/** Of what was sent only the name and the address, for the log. */
const about = (body: string | null) => ((body ?? "").match(/"(rule_name|redirect_url|redirect_url_allowlisted)":("[^"]*"|[^,}]*)/g) ?? [(body ?? "").slice(0, 80)]).join(", ");
/** Save rule pressed; what it sent until 600 ms after the page has shown its answer. */
export async function pressSave(h: Here) {
  const from = h.log.length; await inWindow(h.p, "Save rule").click(); await until(h.p, () => state(h.p), s => !!s.line || !s.open, 2500); await exactWait(h.p, 600); return h.writes(from).map(e => `${e.method} ${e.status} ${about(e.body)}`);
}

/* ---------- what is stored ---------- */
export const REDIRECT = (w: World289) => ({ target_offer_id: w.offers.long, redirect_pct: 50 });
export const withAddress = (address = ADDRESS) => ({ redirect_url: address, redirect_url_allowlisted: true });
export const makeStored = (w: World289, name = NAME, more: Record<string, unknown> = {}) => w.make(name, "redirect_direct_offer", 5, "active", { ...REDIRECT(w), ...withAddress(), ...more });
export const mustBe = (w: World289, priority: number, address: boolean) => wanted(w, NAME, "redirect_direct_offer", priority, { conditions_json: { groups: [] }, ...REDIRECT(w), ...(address ? withAddress() : {}) });
export const forget = (w: World289) => { w.s.db.prepare("DELETE FROM leadgen_funnel_rules WHERE rule_name = ?").run(NAME); };
const storedNow = (w: World289) => w.rules().filter(r => String(r.rule_name).startsWith(NAME)).map(r => `${r.rule_name} ${N(r.redirect_url)} approved ${N(r.redirect_url_allowlisted)}`).join(" + ") || `no ${NAME}`;

/* ---------- a case and its steps ---------- */
export type Step = (name: string, faults: string[], note?: string) => Promise<void>;
/** Prints one line a step and collects its faults. */
export function stepper(what: string, width: number, h: Here, w: World289, reds: string[]): Step {
  let from = h.log.length;
  return async (name, faults, note) => {
    const s = await state(h.p), sent = h.writes(from).map(e => `${e.method} ${e.status} ${about(e.body)}`); from = h.log.length; reds.push(...faults.map(f => `${name}: ${f}`));
    const seen = s.open ? `line ${s.lines.length ? N(s.lines.map(l => l.text)) : "none"}, fold ${s.fold}, box ${N(s.address)}, switch ${s.switch}` : "window closed";
    process.stdout.write(["T301", what, width, name, (note ? note + "; " : "") + seen, sent.length ? "sent " + sent.join(" + ") : "nothing sent", storedNow(w), faults.length ? "WRONG: " + faults.join("; ").slice(0, 900) : "ok"].join(" | ") + "\n");
  };
}

/* ---------- design ---------- */
/** Only where a version shows no line: the test's own line in the page's own error element, so that the measures can be tried. */
export const standIn = (p: Page) => p.evaluate(`(() => { const win = document.querySelector(${N(WINDOW)}), save = [...win.querySelectorAll("button")].find(b => b.checkVisibility() && b.innerText.trim() === "Save rule");
  let e = [...win.querySelectorAll("[role=alert], [aria-live], [id*=err], [class*=err]")].filter(e => !e.children.length && save.compareDocumentPosition(e) & 4).pop(), own = !e;
  if (own) { e = document.createElement("div"); e.setAttribute("role", "alert"); save.parentElement.after(e); }
  e.textContent = ${N(LINE)}; for (let x = e; x && x !== win; x = x.parentElement) { x.hidden = false; if (getComputedStyle(x).display === "none") x.style.setProperty("display", "block", "important"); }
  return own ? "a new element, the page has none" : "the page's own " + e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className ? "." + e.className : ""); })()`) as Promise<string>;
export const rest = async (p: Page) => { await p.mouse.move(2, 2); await settle(p); await mark(p); return state(p); };
export function place(p: Page, screen: string): Place {
  const it = placeOf(p, "offer-rule-redirect", ["bar-when", "box-offer", "box-percent"]), common = [...it.common]; common.splice(-1, 0, p.locator("[data-t301-box]")); return { ...it, screen: screen as Screen, said: LINE, common };
}

interface Fault { rule: Rule | "T301.1"; what: string; put: string; heard: RegExp }
const at = (k: string) => `document.querySelector("[data-t289d-${k}]")`;
/** One for each rule that speaks here, put into the page's own elements. */
export const EIGHT_HERE: Fault[] = [
  { rule: "Layout", what: "Save rule 24 px to the right", put: `style(${at("btn-save")}, "transition:none;position:relative;left:24px")`, heard: /Save rule/ },
  { rule: "One place", what: "a second box Priority", put: `add(${at("window")}, "<label>Priority<input></label>")`, heard: /Priority/ },
  { rule: "Words", what: "a paragraph at the window's end", put: `add(${at("window")}, "<p>This rule is checked before every auction and it stops the visitor when one of the conditions matches the answers that were given in the funnel, so please read all of this text with care before you press the button at the end of this window and save the rule with it.</p>")`, heard: /paragraph|This rule is checked/ },
  { rule: "Controls", what: "Priority as a slider", put: `const b = ${at("box-priority")}, v = b.value, t = b.getAttribute("type"); b.type = "range"; back.push(() => { t === null ? b.removeAttribute("type") : b.setAttribute("type", t); b.value = v; })`, heard: /range|slid|Priority/ },
  { rule: "Look", what: "the red line in magenta", put: `style(line, "transition:none;color:#ff00ff")`, heard: /255, 0, 255/ },
  { rule: "Minimal", what: "Save rule two windows further down", put: `style(${at("btn-save")}, "transition:none;position:relative;top:200vh")`, heard: /Save rule|scroll/ },
  { rule: "Phone and computer", what: "the red line in a column of 60 px", put: `style(line, "display:block;flex:none;width:60px;max-width:60px;min-width:0;white-space:normal")`, heard: /the line takes \d+ rows/ },
  { rule: "Clear", what: "the red line says only Not saved", put: `words(line, "Not saved")`, heard: /Not saved/ },
];
export const MORE_HERE: Fault[] = [
  { rule: "Clear", what: "other words in the red line", put: `words(line, "Allowed URL: turn the switch on or clear the box.")`, heard: /turn the switch on/ },
  { rule: "Clear", what: "straight marks in the red line", put: `words(line, ${N(LINE.replace(/[“”]/g, '"'))})`, heard: /switch on \\"On approved list\\"/ },
  { rule: "One place", what: "the red line twice", put: `add(${at("window")}, ${N(`<div>${LINE}</div>`)})`, heard: /the line stands 2 times/ },
  { rule: "Layout", what: "the red line above the buttons", put: `style(line, "transition:none;position:relative;top:-70px")`, heard: /the line isn't under Save rule/ },
  { rule: "T301.1", what: "the fold Allowed URL closed", put: `const f = document.querySelector("[data-t301-fold]"), d = f.matches("summary") ? f.parentElement : null; if (d) { d.open = false; back.push(() => { d.open = true; }); } else { f.setAttribute("aria-expanded", "false"); back.push(() => f.setAttribute("aria-expanded", "true")); }`, heard: /fold shows "closed"/ },
  { rule: "T301.1", what: "the address gone from the box", put: `const b = document.querySelector("[data-t301-box]"), v = b.value; b.value = ""; back.push(() => { b.value = v; })`, heard: /address shows ""/ },
];
/** What the refused window must keep, by the same reader. */
export const keptTold = (s: State): string[] => [s.fold === "open" ? "" : `fold shows ${N(s.fold)}, not "open"`, s.address === ADDRESS ? "" : `address shows ${N(s.address)}, not ${N(ADDRESS)}`, s.switch === "off" ? "" : `switch shows ${N(s.switch)}, not "off"`].filter(Boolean);
/** Each fault put in, heard under its own rule by the same measures, taken out again. Told are the misses. */
export async function plantHere(p: Page, screen: string, width: number, faults: Fault[]): Promise<string[]> {
  const it = place(p, screen), missed: string[] = [];
  const read = async (): Promise<{ rule: string; says: string }[]> => { const s = await state(p); return [...await measure(p, it, false), ...await rowFindings(p, "redirect before"), ...await lineTold(p, s), ...keptTold(s).map(says => ({ rule: "T301.1", says }))]; };
  const picture = () => p.evaluate(`(() => { const w = document.querySelector(${N(WINDOW)}); return w.outerHTML + [...w.querySelectorAll("input, select, textarea")].map(e => e.type + e.value + e.checked).join("|"); })()`) as Promise<string>;
  const base = await read(), before = await picture();
  for (const f of faults) try {
    const now = await planted(p, f.put, async () => { await settle(p); return JSON.stringify(await read()); }), all = JSON.parse(now) as typeof base;
    const news = (fresh(all as never, base as never) as unknown as typeof base).filter(x => x.rule === f.rule), red = news.find(x => f.heard.test(x.says));
    if (red) noteBreak(f.rule, `${screen} ${width}: ${f.what}`, red.says.replace(/\s+/g, " ").slice(0, 300)); else missed.push(`${f.rule} did not notice: ${f.what}; heard ${N(news.map(x => x.says)).slice(0, 300)}`);
    await settle(p); await state(p); if (await picture() !== before) missed.push(`not taken out again: ${f.what}`);
  } catch (e) { missed.push(`could not be planted: ${f.what}: ${String(e).slice(0, 200)}`); }
  return missed;
}
