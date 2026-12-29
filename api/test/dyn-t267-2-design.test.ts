// T267, the design at 390 and 1280 while a version is stored and after a reading was stored. The same rules are measured before the
// first press and after it: red is only what is new after it. What was wrong before is printed "OLD <rule> | <what> | <measure>".
import { exactWait } from "./helpers/page-ready";
import type { Page } from "playwright";
import { afterEach, describe, it, vi } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { click, run, until } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { check, inWorld, notWhole, OFFER, PRESS, settle, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { hold } from "./helpers/dyn-t267";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const N = JSON.stringify, SAVE = "Save a new version", ROW = [SAVE, "Copy as code", "Open the Test tab"], READ = "#lg-parse-save", KEY = '[data-parse-field="provider_id"] [data-parse-input]';
const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number];

/* ---------- the rules, read from the top of the page ---------- */
/** What the shared reader doesn't know: the order of the top bar, where Save stands, the CMS's five lists on top (T253's). */
const more = (p: Page) => p.evaluate(`(() => {
  const out = [], root = document.querySelector("[data-builder]"); if (!root) return [{ rule: "SET-UP", says: "no [data-builder]" }];
  const seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const all = [...root.querySelectorAll("*")].filter(seen), at = e => e.getBoundingClientRect(), px = n => Math.round(n);
  const name = all.find(e => own(e).includes(${N(OFFER)}) && !e.matches("option,td") && !e.closest("table,select")), back = all.find(e => e.matches("a,button") && /^[‹←]/.test(e.innerText.trim())), save = all.find(e => e.matches("[data-insp-host-save]"));
  if (!name) out.push({ rule: "Layout", says: "the offer's name isn't on the page" }); if (!back) out.push({ rule: "Layout", says: "no ‹ on the page" });
  if (name && back && at(back).left > at(name).left) out.push({ rule: "Layout", says: "‹ starts at " + px(at(back).left) + " px, behind the name at " + px(at(name).left) + " px" });
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (name && Math.abs(at(save).top - at(name).top) > 60) out.push({ rule: "Layout", says: "Save stands " + px(at(save).top - at(name).top) + " px from the name, not in the same bar" });
  if (save && scrollY === 0 && at(save).top > innerHeight) out.push({ rule: "Clear", says: "Save starts at " + px(at(save).top) + " px in a window of " + innerHeight + ": it must be searched" });
  const tabs = all.filter(e => e.matches("a") && ["Offers", "Sections", "Funnels", "Auction", "Product offers"].includes(e.innerText.trim())), rows = new Set(tabs.map(e => px(at(e).top))).size;
  if (rows > 1) out.push({ rule: "Phone and computer", says: "the CMS's lists on top stand in " + rows + " rows" });
  return out; })()`) as Promise<Finding[]>;
const flat = (f: Finding) => ({ rule: f.rule, says: f.says.replace(/\s+/g, " ") });
/** The rules on the page as it is scrolled now. */
async function read(p: Page): Promise<Finding[]> { await settle(p);
  return [...await more(p), ...twice(await labels(p, "[data-builder]")), ...await judge(p, { root: "[data-builder]", tables: true, panelSpacing: true, fits: true })].map(flat); }
const toMiddle = async (p: Page, css: string) => { await p.locator(css).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" })); await settle(p); };
async function readTop(p: Page) { await p.evaluate(`scrollTo({ top: 0, left: 0, behavior: "instant" })`); return read(p); }

const lineOf = (f: Finding) => `${f.rule} | ${f.says}`, NUMBER = /#[0-9a-f]{3,8}\b|-?\d+(?:\.\d+)?/gi;
const shape = (f: Finding) => lineOf(f).replace(NUMBER, m => m[0] === "#" ? m : "~"), numbers = (f: Finding) => (f.says.match(NUMBER) ?? []).filter(m => m[0] !== "#").map(Number);
/** What is new: words not said before, said more often than before, or with a measure that moved by more than 2. */
function fresh(before: Finding[], now: Finding[]): string[] {
  const out = now.filter(f => { const same = before.filter(b => shape(b) === shape(f)), n = numbers(f);
    return !same.some(b => numbers(b).every((v, i) => Math.abs(v - n[i]!) <= 2)) || now.filter(x => shape(x) === shape(f)).length > same.length; });
  return [...new Set(out.map(lineOf))];
}
function old(say: string[], what: string, found: Finding[]) {
  for (const rule of [...new Set(found.map(f => f.rule))]) { const all = [...new Set(found.filter(f => f.rule === rule).map(f => f.says))];
    for (const s of all.slice(0, 6)) say.push(`OLD ${rule} | ${what} | ${s.slice(0, 150)}`); if (all.length > 6) say.push(`OLD ${rule} | ${what} | and ${all.length - 6} more`); }
}

/* ---------- each rule broken once ---------- */
const PUT = (html: string) => `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", ${N(html)})`, P = `data-t267d="__t267d-plant"`;
const TOP = (css: string) => `(() => { const e = [...document.querySelectorAll("[data-insp-host-save]")].find(e => e.checkVisibility()); e.style.cssText += ";" + ${N(css)}; })()`;
const PLANT: Record<Rule, string> = {
  "Layout": `document.querySelectorAll("[data-insp-host-save]").forEach(e => e.style.setProperty("display", "none", "important"))`,
  "Minimal": PUT(`<div ${P} style="height:1800px">.</div>`),
  "One place": PUT(`<label ${P}>__t267d twice</label><label ${P}>__t267d twice</label>`),
  "Words": PUT(`<p ${P}>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>`),
  "Controls": PUT(`<input ${P} type="file">`),
  "Look": TOP("background:#ff69b4!important;font-size:17px!important"),
  "Clear": TOP("position:relative!important;top:3000px!important"),
  "Phone and computer": PUT(`<div ${P} style="width:2000px">wide</div>`),
};
const REMEMBER = `window.__t267dSaves = [...document.querySelectorAll("[data-insp-host-save]")].map(e => [e, e.getAttribute("style")])`;
const UNDO = `(() => { document.querySelectorAll("[data-t267d]").forEach(e => e.remove()); for (const [e, s] of window.__t267dSaves) s === null ? e.removeAttribute("style") : e.setAttribute("style", s); })()`;
type Case = Parameters<Parameters<typeof run>[1]>[0];
/** Breaks the rules that are left, one by one, until `on` says stop. The rules broken here are taken off the list. */
async function breakRules(c: Case, p: Page, what: string, left: Rule[], on: () => boolean, say: string[]) {
  const before = await readTop(p); await p.evaluate(REMEMBER);
  do { const rule = left.shift()!; let red: string | undefined;
    await p.evaluate(PLANT[rule]);
    try { red = fresh(before, await readTop(p)).find(s => s.startsWith(`${rule} | `)); } finally { await p.evaluate(UNDO); }
    say.push(`PLANT ${rule} | ${what} | ${red ?? "NOT HEARD"}`); c.ok(`${what}: ${rule} broken isn't heard`, !!red); if (red) noteBreak(rule, `PLANTED on ${what}`, red.slice(rule.length + 3));
    const after = await readTop(p); c.is(`${what}: ${rule} taken out, the page as before`, [fresh(before, after), fresh(after, before)], [[], []]);
  } while (left.length && on());
}

/* ---------- the row under What it sends ---------- */
interface Btn { words: string; off: boolean; left: number; top: number; width: number; height: number; y: number; look: Record<string, string> }
const LOOKS = ["color", "backgroundColor", "backgroundImage", "opacity", "borderTopColor", "borderTopWidth", "borderTopStyle", "borderTopLeftRadius", "fontFamily", "fontSize", "fontWeight", "paddingTop", "paddingLeft", "cursor", "boxShadow", "filter", "textDecorationLine"];
const BUTTON = `(e, r) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return { words: e.innerText.trim(), off: e.matches(":disabled, [aria-disabled=true]"), left: b.left - r.left, top: b.top - r.top, width: b.width, height: b.height, y: b.top, look: Object.fromEntries(${N(LOOKS)}.map(k => [k, s[k]])) }; }`;
const FIND = `(() => [...document.querySelectorAll("[data-builder] :is(button, a)")].filter(e => e.checkVisibility() && !e.dataset.t267d && ${N(ROW)}.includes(e.innerText.trim())))()`;
/** The three buttons, each measured from the corner of the box that holds them all; nothing is scrolled. */
async function shot(p: Page): Promise<Btn[]> { await settle(p);
  return p.evaluate(`(() => { const all = ${FIND}; if (!all.length) return []; let row = window.__t267dRow?.isConnected ? window.__t267dRow : all[0].parentElement; while (!all.every(b => row.contains(b))) row = row.parentElement;
    window.__t267dRow = row; const r = row.getBoundingClientRect(); return all.map(e => (${BUTTON})(e, r)); })()`) as Promise<Btn[]>; }
/** The common look of a button that is off: a plain one of the same class, without SAVE's own names, put beside it, measured, taken away. */
async function commonOff(p: Page): Promise<{ look: Record<string, string>; says: Finding[]; others: string }> {
  await p.evaluate(`(() => { const s = ${FIND}.find(e => e.innerText.trim() === ${N(SAVE)}), e = document.createElement("button"); e.type = "button"; e.className = s.className; if (s.getAttribute("style")) e.setAttribute("style", s.getAttribute("style")); e.textContent = s.innerText.trim(); e.disabled = true; e.dataset.t267d = "__t267d-off"; s.after(e); })()`);
  try { await settle(p);
    const got = await p.evaluate(`(() => { const e = document.querySelector('[data-t267d="__t267d-off"]'), one = ${BUTTON}; return { look: one(e, e.getBoundingClientRect()).look, others: [...document.querySelectorAll("button:disabled")].filter(b => b !== e && b.checkVisibility()).map(b => b.innerText.trim().slice(0, 30) + " " + getComputedStyle(b).color + " on " + getComputedStyle(b).backgroundColor + " opacity " + getComputedStyle(b).opacity).join(", ") }; })()`) as { look: Record<string, string>; others: string };
    return { ...got, says: (await read(p)).filter(f => f.rule === "Look" && f.says.includes(SAVE)) };
  } finally { await p.evaluate(`document.querySelectorAll("[data-t267d]").forEach(e => e.remove())`); await settle(p); }
}
const differs = (a: Record<string, string>, b: Record<string, string>) => LOOKS.filter(k => a[k] !== b[k]).map(k => `${k} ${a[k]}, not ${b[k]}`);
/** What is wrong with the row while SAVE is off; [] is right. */
function rowSays(before: Btn[], now: Btn[], off: Record<string, string>): string[] {
  const out: string[] = [];
  for (const words of ROW) { const was = before.find(b => b.words === words)!, is = now.filter(b => b.words === words);
    if (is.length !== 1) { out.push(`${words}: stands there ${is.length} times`); continue; }
    const b = is[0]!, moved = [b.left - was.left, b.top - was.top], grown = [b.width - was.width, b.height - was.height];
    if (moved.some(n => Math.abs(n) > 0.5)) out.push(`${words}: place moved by ${moved.map(n => n.toFixed(1)).join(", ")} px`);
    if (grown.some(n => Math.abs(n) > 0.5)) out.push(`${words}: size changed by ${grown.map(n => n.toFixed(1)).join(", ")} px`);
    if (words === SAVE) { if (!b.off) out.push(`${words}: is on`); }
    else if (b.off !== was.off) out.push(`${words}: is ${b.off ? "off" : "on"} now`);
    for (const d of differs(b.look, words === SAVE ? off : was.look)) out.push(`${words}: look ${d}`);
  }
  return out;
}
const rowsOf = (all: Btn[]) => all.map(b => b.y).sort((a, b) => a - b).filter((y, i, ys) => !i || y - ys[i - 1]! > 4).length;

/* ---------- HELD ---------- */
interface Held { before: Btn[]; found: Finding[]; off: Awaited<ReturnType<typeof commonOff>>; since: () => number }
/** Here typed, everything measured, SAVE pressed with the mouse at its middle, its request held; then `body`, then the request goes. */
async function held(width: typeof WIDTHS[number], measure: boolean, body: (h: Here, s: Held) => Promise<void>) {
  await inWorld(width, async (_w, h) => {
    const p = h.p; await h.type("Here"); await toMiddle(p, PRESS.b);
    const before = await shot(p); check(before.map(b => b.words).sort().join() === [...ROW].sort().join(), "set-up: the row's three buttons", before.map(b => b.words)); check(!before.some(b => b.off), "set-up: all three are on before the press", before.map(b => b.off));
    const off = measure ? await commonOff(p) : { look: {}, says: [], others: "" }, found = measure ? [...await read(p), ...await readTop(p)] : [];
    const wait = await hold(p); await toMiddle(p, PRESS.b);
    try {
      const at = (await p.locator(PRESS.b).filter({ visible: true }).first().boundingBox())!; await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      for (const end = Date.now() + 8000; Date.now() < end && !wait.held();) await exactWait(p, 20); const came = Date.now(); check(wait.held(), "set-up: the version's request came and waits", wait.story);
      await p.mouse.move(2, 2); await settle(p);
      const s: Held = { before, found, off, since: () => Date.now() - came }; await body(h, s);
      const last = (await shot(p)).find(b => b.words === SAVE); check(!wait.late() && last?.off, "SAVE stays off, its request waits as long as it is measured", [s.since(), wait.late(), last?.off]);
    } finally { wait.release(); await p.waitForTimeout(500).catch(() => {}); }
  });
}

/* ---------- Reading the reply ---------- */
async function reading(p: Page) {
  const key = p.locator(KEY).first(), tab = await key.locator("xpath=ancestor::*[@data-insp-tab][1]").getAttribute("data-insp-tab").catch(() => null);
  if (tab) await until(p, p.locator(`[data-insp-tab="${tab}"]`).first(), () => click(p, `[data-insp-tab-btn="${tab}"]`));
  for (const d of await key.locator("xpath=ancestor::details").all()) if (await d.getAttribute("open") === null) await d.locator(":scope > summary").click();
  await key.waitFor(); return key;
}
/** The tab's button and box as they are drawn, and every text of the tab. */
const replyShot = async (p: Page) => { await settle(p); return p.evaluate(`(() => { const e = document.querySelector(${N(READ)}), key = document.querySelector(${N(KEY)}), root = key.closest("[data-insp-tab]") ?? document.querySelector("[data-builder]"), r = root.getBoundingClientRect(), one = ${BUTTON};
  return { save: one(e, r), key: one(key, r), texts: [...root.querySelectorAll("*")].filter(x => x.checkVisibility() && !x.matches("option, script, style")).map(x => [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim()).filter(Boolean) }; })()`) as Promise<{ save: Btn; key: Btn; texts: string[] }>; };
const same = (what: string, a: Btn, b: Btn) => [...(a.words === b.words ? [] : [`${what}: says ${a.words}, not ${b.words}`]), ...(a.off === b.off ? [] : [`${what}: is ${a.off ? "off" : "on"}`]),
  ...(["left", "top", "width", "height"] as const).filter(k => Math.abs(a[k] - b[k]) > 0.5).map(k => `${what}: ${k} ${a[k].toFixed(1)}, not ${b[k].toFixed(1)}`), ...differs(a.look, b.look).map(d => `${what}: ${d}`)];
const storedKey = (w: World) => String((w.kit.database.prepare("SELECT s.carrier_parse_json AS j FROM leadgen_offer_payload_schemas s JOIN leadgen_offers o ON o.id = s.offer_id WHERE o.public_id = ? ORDER BY s.version DESC LIMIT 1").all(w.id) as { j: string }[])[0]?.j);
const inSight = (p: Page, css: string) => notWhole(p.locator(css).filter({ visible: true }).first());

/** What is wrong with SAVE and its row, planted while SAVE is off: [what, code on e = SAVE and o = Copy as code, what must be heard]. */
const OWN: [string, string, RegExp][] = [
  ["another ground", `e.style.setProperty("background", "#ff69b4", "important")`, /new version: look backgroundColor/], ["another colour", `e.style.setProperty("color", "#ff69b4", "important")`, /new version: look color/],
  ["on again", `e.disabled = false; e.removeAttribute("aria-disabled")`, /new version: is on/], ["other words", `e.replaceChildren("Saving __t267d")`, /new version: stands there 0/],
  ["40 px wider", `e.style.setProperty("width", e.getBoundingClientRect().width + 40 + "px", "important"); e.style.setProperty("max-width", "none", "important"); e.style.setProperty("flex", "none", "important")`, /new version: size/],
  ["8 px lower", `e.style.setProperty("position", "relative", "important"); e.style.setProperty("top", "8px", "important")`, /new version: place/], ["Copy as code greyed", `o.style.setProperty("opacity", "0.3", "important")`, /Copy as code: look opacity/],
  ["covered", `(() => { const r = e.getBoundingClientRect(); document.body.insertAdjacentHTML("beforeend", '<div data-t267d="__t267d-cover" style="position:fixed;z-index:99999;background:#fff;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px"></div>'); })()`, /whole.*covered/]];

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  /** One case; its lines are printed after the page has closed, also when it stops. */
  const design = (name: string, body: (c: Case, say: string[]) => Promise<void>) => it(`T267 design ${name} ${width}`, async () => {
    const say: string[] = []; try { await run(`T267 design ${name} ${width}`, c => body(c, say)); } finally { if (say.length) console.log(say.map(s => `T267 ${s}`).join("\n")); } }, T);

  design("opening", async c => { await inWorld(width, async (_w, h) => {
    await toMiddle(h.p, '[data-pb-field="label"]'); c.is("What it sends: zip's Field label in the window", await notWhole(h.label), ""); await picture(h.p, "sends-untouched");
    await reading(h.p); await toMiddle(h.p, KEY); c.is("Reading the reply: Partner key in the window", await inSight(h.p, KEY), ""); await picture(h.p, "reply-untouched");
  }); });

  design("lead-offer-sends", (c, say) => held(width, true, async (h, s) => {
    const p = h.p, says = async () => { const all = rowSays(s.before, await shot(p), s.off.look), whole = await p.locator(PRESS.b).filter({ visible: true }).count() === 1 ? await inSight(p, PRESS.b) : ""; return whole ? [...all, `whole: ${whole}`] : all; };
    const now = await shot(p), was = s.before.find(b => b.words === SAVE)!, is = now.find(b => b.words === SAVE);
    c.is("SAVE and its row", await says(), []); c.ok("SAVE off looks as SAVE on", !!is && differs(is.look, was.look).length > 0, is?.look);
    c.note(`SAVE off: ${is?.look.color} on ${is?.look.backgroundColor}, opacity ${is?.look.opacity}, ${is?.look.cursor}; on: ${was.look.color} on ${was.look.backgroundColor}, opacity ${was.look.opacity}; ${is?.width}x${is?.height}; in the window ${is ? (is.y - was.y).toFixed(1) : "?"} px from where it stood; other buttons off on the page: ${s.off.others || "none"}`);
    const found = await read(p); await picture(p, "lead-offer-sends"); found.push(...await readTop(p));
    old(say, `lead-offer-sends ${width}`, s.found); old(say, `the common look of a button that is off, ${width}`, s.off.says.filter(f => !s.found.some(b => lineOf(b) === lineOf(f))));
    c.is("new after the press", fresh([...s.found, ...s.off.says], found), []); c.note(`read ${s.since()} ms after the request came`);
    await toMiddle(p, PRESS.b); const quiet: string[] = [];
    for (const [what, put, hear] of OWN) {
      await p.evaluate(`(() => { const all = ${FIND}, e = all.find(b => b.innerText.trim() === ${N(SAVE)}), o = all.find(b => b.innerText.trim() === "Copy as code"); window.__t267dWas = [e, o].map(b => [b, b.getAttribute("style"), b.disabled, b.getAttribute("aria-disabled"), [...b.childNodes]]); ${put}; })()`);
      const got = (await says()).find(t => hear.test(t)); if (!got) quiet.push(what); say.push(`PLANT row, ${what} | lead-offer-sends ${width} | ${(got ?? "NOT HEARD").slice(0, 150)}`);
      await p.evaluate(`(() => { document.querySelectorAll("[data-t267d]").forEach(x => x.remove()); for (const [b, style, off, aria, kids] of window.__t267dWas) { style === null ? b.removeAttribute("style") : b.setAttribute("style", style); if (b.disabled !== off) b.disabled = off; if (aria !== null) b.setAttribute("aria-disabled", aria); if (b.childNodes.length !== kids.length || kids.some((k, i) => b.childNodes[i] !== k)) b.replaceChildren(...kids); } })()`);
      c.is(`${what} taken out, the row as before`, await says(), []);
    }
    c.is("plants not heard", quiet, []); c.note(`plants done ${s.since()} ms after`);
  }));

  design("fullest", c => held(width, false, async (h, s) => {
    const p = h.p, all = await shot(p); c.note(`rows of buttons: ${rowsOf(s.before)} before, ${rowsOf(all)} while it is stored`); c.is("rows of buttons", rowsOf(all), width === 390 ? 2 : rowsOf(s.before)); c.ok("SAVE is on", !!all.find(b => b.words === SAVE)?.off);
    await p.evaluate(`(() => { const low = ${FIND}.map(e => [e.getBoundingClientRect().bottom, e]).sort((a, b) => b[0] - a[0])[0][1]; low.style.scrollMarginBottom = "24px"; low.scrollIntoView({ block: "end", behavior: "instant" }); low.style.scrollMarginBottom = ""; })()`); await settle(p);
    for (const words of ROW) c.is(`${words} in the window`, await notWhole(p.locator(`[data-builder] :is(button, a):text-is(${N(words)})`).filter({ visible: true }).first()), "");
    c.is("the box holds", await h.kept(), "Here"); await picture(p, "fullest");
    const here = await notWhole(h.label); c.note(here ? "Here doesn't fit into one window with the three buttons: picture fullest-here" : "Here stands in the same window");
    if (here) { await toMiddle(p, '[data-pb-field="label"]'); c.is("Here in the window", await notWhole(h.label), ""); await picture(p, "fullest-here"); }
  }));

  design("lead-offer-reply", async (c, say) => { await inWorld(width, async (w, h) => {
    const p = h.p, key = await reading(p); await key.fill("result.b"); await key.blur(); await toMiddle(p, KEY);
    const was = await replyShot(p), found = [...await read(p), ...await readTop(p)], first = w.stored().count; await toMiddle(p, READ);
    const got = await h.press(READ); await exactWait(p, 1000); await p.waitForLoadState("load");
    c.note(got.says); c.is("set-up: one new version, in use, with result.b", [w.stored().count - first, w.stored().inUse === w.stored().newest, storedKey(w).includes("result.b")], [1, true, true]);
    const again = await reading(p); await toMiddle(p, KEY);
    // The green message of a stored reading stands over the page for some seconds: measured and pictured by itself, printed, not red. It must go.
    const green = p.getByText(/saved with schema/i).filter({ visible: true }).first();
    if (await green.count()) { await picture(p, "lead-offer-reply-message"); const says = (await green.innerText()).replace(/\s+/g, " "), over = [...await read(p), ...await readTop(p)];
      say.push(`MESSAGE | lead-offer-reply ${width} | "${says}" | new while it stands: ${N(fresh(found, over))}`); await green.waitFor({ state: "hidden", timeout: 10_000 }).catch(() => c.ok(`the message still stands after 10 seconds: ${says}`, false)); await toMiddle(p, KEY); }
    else say.push(`MESSAGE | lead-offer-reply ${width} | none seen`);
    const is = await replyShot(p);
    c.is("Partner key", await again.inputValue(), "result.b"); c.is("Save the reading and Partner key as before", [...same("Save the reading", is.save, was.save), ...same("Partner key", is.key, was.key)], []);
    c.note(`words new in the tab: ${N(is.texts.filter(t => !was.texts.includes(t))).slice(0, 300)}, gone: ${N(was.texts.filter(t => !is.texts.includes(t))).slice(0, 300)}`);
    const now = await read(p); c.is("Partner key in the window", await inSight(p, KEY), ""); await picture(p, "lead-offer-reply");
    if (await inSight(p, READ)) { await toMiddle(p, READ); c.is("Save the reading in the window", await inSight(p, READ), ""); await picture(p, "lead-offer-reply-save"); }
    now.push(...await readTop(p)); old(say, `lead-offer-reply ${width}`, found); c.is("new after the press", fresh(found, now), []);
    await breakRules(c, p, `lead-offer-reply ${width}`, [...RULES], () => true, say);
  }); });

  // A request is held for less than 20 seconds: a new page as soon as 11 are over.
  design("planted lead-offer-sends", async (c, say) => { const left = [...RULES] as Rule[]; let pages = 0;
    while (left.length) { pages++; await held(width, false, (h, s) => breakRules(c, h.p, `lead-offer-sends ${width}`, left, () => s.since() < 11_000, say)); }
    c.note(`${pages} pages`);
  });
});
