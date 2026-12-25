// T23: two windows on one saved theme: a save on the Themes page changes only what was changed in that window; what
// somebody else saved meanwhile stays. Written from the page alone (tasks/T23-tester.md; X106 (23), X92 (1)), before any
// product code was read. Two real browser pages on /admin/leadgen/themes, both opened before the first save. What counts:
// the store, a page opened afresh, and what the window says. Every case prints one line: row, what came.
// The sentence's words are the builder's. Accepted as "somebody else changed it": a sentence of four words or more that
// names another person, window or time AND a change. As "the theme is gone": one with "theme" AND deleted, removed, gone,
// no longer, exist or found. A question of the browser counts as a sentence too (it is answered with Cancel).
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit, W = 1280;
const RED = "#AA0000", BLUE = "#0000AA", GREEN = "#00AA55", PURPLE = "#6A1B9A";

/* ---------- the saved theme ---------- */

/** The seven settings of the page, as a person reads them; "" = nothing set (Theme default). */
interface Values { brand: string; accent: string; success: string; size: string; font: string; weight: string; width: string; backdrop: string }
type Key = keyof Values;
const START: Values = { brand: "#1B3A5C", accent: "#E85D26", success: "#0E7C3A", size: "16", font: "Inter", weight: "", width: "", backdrop: "" };
/** The same with the settings that row 7 removes. */
const FILLED: Values = { ...START, weight: "Bold", width: "500", backdrop: "30" };
interface Place { theme: string; url: string; name: string }
let made = 0;

async function savedTheme(start: Values = START, used = true): Promise<Place> {
  const name = `Two windows ${++made}`;
  const theme = String((await kit.send("POST", "/themes", {
    name, roles: { brand_primary: start.brand, accent: start.accent, page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: start.success, error: "#D32F2F" },
    extra_roles: { brand_secondary: "#2A5080", surface_wash: "#E8EEF4", border: "#D2D9E5", text_muted: "#4A5568", button_primary_bg: start.brand, button_primary_text: "#FFFFFF", button_secondary_bg: "#F2F6FA" },
    typography: { headline_font: "Newsreader", body_font: start.font, base_px: Number(start.size), ...(start.weight ? { headline_weight: 700 } : {}) },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    ...(start.width ? { dyn: { popups: { width_desktop: Number(start.width), ...(start.backdrop ? { backdrop: Number(start.backdrop) } : {}) } } } : {}),
  }, { "X-Look-Version": "1" })).item.id);
  if (!used) return { theme, name, url: `${EDITOR}/admin/leadgen/themes?theme=${theme}` };
  const q = await kit.quote(name, [{ headline: "Screen", parts: [
    { type: "ButtonAnswerGroup", question_id: "q_k", question_key: "k", internal_field: "k", answer_type: "enum", required: true, props: { label: "Question", auto_advance: false },
      choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `k_${l.toLowerCase()}` })) },
    { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }] }]);
  await kit.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: theme } });
  return { theme, name, url: `${EDITOR}/admin/leadgen/themes?theme=${theme}&funnel=${q.funnel}` };
}
const themes = async (): Promise<Obj[]> => (await kit.send("GET", "/themes")).items;
const WEIGHTS: Obj = { 400: "Regular", 500: "Medium", 600: "Semi-bold", 700: "Bold", 800: "Extra bold" };
const record = async (at: Place): Promise<Obj> => { const got = await kit.send("GET", `/themes/${at.theme}`); return got.item ?? got.theme ?? got; };
/** What the store holds. */
async function stored(at: Place): Promise<Values> {
  const t = await record(at);
  const s = (v: unknown) => v === null || v === undefined ? "" : String(v), pop = t.dyn?.popups ?? {}, w = t.typography.headline_weight;
  return { brand: s(t.roles.brand_primary).toUpperCase(), accent: s(t.roles.accent).toUpperCase(), success: s(t.roles.success).toUpperCase(), size: s(t.typography.base_px),
    font: s(t.typography.body_font), weight: w ? WEIGHTS[w] ?? s(w) : "", width: s(pop.width_desktop), backdrop: s(pop.backdrop) };
}

/* ---------- a window ---------- */

interface Sent { method: string; status: number; body: string }
/** `before`: held before the server gets it. Otherwise the server has done it and only its answer waits. */
interface Held { before: boolean; writes: boolean; came: Promise<void>; arrive(): void; gate: Promise<void>; release(): void }
interface Win { page: Page; at: Place; sent: Sent[]; open: number; held: Held[]; asked: string[]; yes: boolean }

async function openWindow(at: Place): Promise<Win> {
  const page = await kit.open(W, W === 390 ? 844 : 900);
  const w: Win = { page, at, sent: [], open: 0, held: [], asked: [], yes: false };
  page.setDefaultTimeout(15_000);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { w.asked.push(d.message()); (w.yes ? d.accept() : d.dismiss()).catch(() => {}); });
  await page.route(u => u.pathname.startsWith(`${API}/themes/${at.theme}`), async (route: Route) => {
    const r = route.request(), u = new URL(r.url()), method = r.method(), writes = method !== "GET";
    if (/preview/.test(u.pathname)) return route.fallback();
    const s: Sent = { method, status: 0, body: r.postData() ?? "" };
    w.sent.push(s); w.open++;
    const i = w.held.findIndex(h => !h.writes || writes), h = i >= 0 ? w.held.splice(i, 1)[0]! : null;
    if (h?.before) { h.arrive(); await h.gate; }
    const res = await kit.ask(u.pathname + u.search, { method, headers: r.headers(), body: r.postData() });
    s.status = res.status;
    const body = Buffer.from(await res.arrayBuffer());
    if (h && !h.before) { h.arrive(); await h.gate; }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    w.open--;
  });
  await page.goto(at.url);
  await until(page, box(page, "brand"), () => screen(page, "theme-colours"));
  for (let i = 0; i < 50 && !await box(page, "brand").inputValue(); i++) await page.waitForTimeout(100);
  return w;
}
function hold(w: Win, o: { before: boolean; writes: boolean }): Held {
  let arrive!: () => void, release!: () => void;
  const h: Held = { ...o, came: new Promise(r => { arrive = r; }), arrive: () => arrive(), gate: new Promise(r => { release = r; }), release: () => release() };
  w.held.push(h);
  return h;
}
async function came(h: Held) {
  let clock!: ReturnType<typeof setTimeout>;
  await Promise.race([h.came, new Promise<never>((_, no) => { clock = setTimeout(() => no(new Error("set-up: B's request never came")), 15_000); })]);
  clearTimeout(clock);
}
/** Both windows stand open before anything is saved. */
async function two(at: Place, c: Case, start: Values = START): Promise<[Win, Win]> {
  const a = await openWindow(at), b = await openWindow(at);
  c.is("set-up: both windows show the theme as it was", [await box(a.page, "brand").inputValue(), await box(b.page, "brand").inputValue()].map(v => v.toUpperCase()), [start.brand, start.brand]);
  return [a, b];
}

/* ---------- the settings on the page ---------- */

type Loc = ReturnType<Page["locator"]>;
const FIELD: Record<Key, { control: string; screen: string; tab?: string; box: string }> = {
  brand: { control: "theme-colours/main/brand-and-buttons", screen: "theme-colours", tab: "Main", box: "[data-colour-code]" },
  success: { control: "theme-colours/main/success", screen: "theme-colours", tab: "Main", box: "[data-colour-code]" },
  accent: { control: "theme-colours/main/more-colours-8/accent", screen: "theme-colours", tab: "Main", box: "[data-colour-code]" },
  size: { control: "theme-fonts/sizes/body-text-size-exact", screen: "theme-fonts", tab: "Sizes", box: "input" },
  font: { control: "theme-fonts/fonts/body-font", screen: "theme-fonts", tab: "Fonts", box: "select" },
  weight: { control: "theme-fonts/fonts/heading-weight", screen: "theme-fonts", tab: "Fonts", box: '[data-insp-option="Theme default"]' },
  width: { control: "theme-popups/pop-up-frame/width-on-desktop", screen: "theme-popups", box: "input" },
  backdrop: { control: "theme-popups/pop-up-frame/backdrop-darkness", screen: "theme-popups", box: "input" },
};
const box = (p: Page, k: Key): Loc => p.locator(`[data-insp-control="${FIELD[k].control}"] ${FIELD[k].box}`).first();
const screen = (p: Page, name: string) => p.locator(`[data-insp-screen="${name}"]:visible`).first().click({ timeout: 2000 });
/** Presses until the field stands there: a press can come before the page listens. */
async function until(p: Page, field: Loc, press: () => Promise<unknown>) {
  for (let i = 0; i < 25 && !await field.isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(200); }
  await field.waitFor();
}
const show = (p: Page, k: Key) => until(p, box(p, k), async () => {
  const f = FIELD[k];
  await screen(p, f.screen);
  const tab = p.locator(`[data-insp-tab-btn="${f.tab}"]:visible`).first();
  if (f.tab && await tab.count()) await tab.click({ timeout: 2000 });
  if (k === "accent" && !await box(p, k).isVisible()) await p.locator("summary:visible").filter({ hasText: /^\s*More colours/ }).first().click({ timeout: 2000 });
});
async function read(p: Page, k: Key): Promise<string> {
  await show(p, k);
  if (k === "weight") {
    const on = await p.locator(`[data-insp-control="${FIELD.weight.control}"] [data-insp-option][aria-pressed="true"]`).getAttribute("data-insp-option");
    return on === "Theme default" ? "" : on ?? "(none)";
  }
  const v = await box(p, k).inputValue();
  return FIELD[k].screen === "theme-colours" ? v.toUpperCase() : v;
}
async function change(w: Win, values: Partial<Values>) {
  const p = w.page;
  for (const [key, v] of Object.entries(values)) {
    const k = key as Key;
    await show(p, k);
    if (k === "font") await box(p, k).selectOption(v);
    else if (k === "weight") await p.locator(`[data-insp-control="${FIELD.weight.control}"] [data-insp-option="${v || "Theme default"}"]`).click();
    else {
      await box(p, k).click();
      await p.keyboard.press("ControlOrMeta+a");
      if (v) await p.keyboard.type(v, { delay: 15 }); else await p.keyboard.press("Backspace");
      await p.keyboard.press("Tab");
    }
    await p.waitForTimeout(150);
    if (await read(p, k) !== v) throw new Error(`set-up: ${k} doesn't show ${JSON.stringify(v)} after typing it`);
  }
}
const save = (w: Win) => w.page.locator("[data-insp-host-save]:visible");
const unsaved = (w: Win) => save(w).isEnabled();

/* ---------- what the window says ---------- */

const READ = `[...document.querySelectorAll('body *')].filter(e => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
  && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
  .map(e => e.textContent.replace(/\\s+/g, ' ').trim())`;
const words = (w: Win) => w.page.evaluate(READ) as Promise<string[]>;
const long = (s: string) => s.length < 400 && s.split(" ").length >= 4;
const changedElsewhere = (s: string) => long(s) && /some(body|one)|\belse\b|\banother\b|\bother\b|meanwhile|in the meantime|\bsince\b/i.test(s) && /chang|edit|updat|saved|newer|overw/i.test(s);
const gone = (s: string) => long(s) && /theme/i.test(s) && /delet|remov|\bgone\b|no longer|exist|found/i.test(s);
interface Said { saved: boolean; elsewhere: string[]; gone: string[]; fresh: string[] }
const outer = (all: string[]) => [...new Set(all)].filter((s, _, l) => !l.some(o => o !== s && o.includes(s)));

/** One press on Save (or what `how` does instead); then waits until nothing runs and nothing changes on the page any more. */
async function press(w: Win, how: () => Promise<unknown> = async () => { if (W === 390) { await save(w).focus(); await w.page.keyboard.press("Enter"); } else await save(w).click({ timeout: 5000 }); }): Promise<Said> {
  const before = new Set(await words(w)), asked = w.asked.length;
  await how();
  const from = Date.now(), end = from + 20_000;
  let now = await words(w);
  for (let was = "", since = from; Date.now() < end && (Date.now() - from < 1500 || Date.now() - since < 1000 || w.open > 0);) {
    await w.page.waitForTimeout(100);
    now = await words(w);
    const key = `${w.open}|${w.sent.length}|${now.join("|")}`;
    if (key !== was) { was = key; since = Date.now(); }
  }
  const all = [...now, ...w.asked.slice(asked)];
  return { saved: all.some(s => /^saved\W*$/i.test(s)), elsewhere: outer(all.filter(changedElsewhere)), gone: outer(all.filter(gone)), fresh: outer(all.filter(s => !before.has(s))) };
}

/* ---------- a case and its line ---------- */

interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void }
const row = (name: string, body: (c: Case) => Promise<void>) => it(`row ${name}`, async () => {
  const bad: string[] = [], notes: string[] = [];
  const c: Case = { note: s => { notes.push(s); },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, got) { if (!right) bad.push(`${what}${got === undefined ? "" : ` (${JSON.stringify(got)})`}`); } };
  try { await body(c); } catch (e) { bad.push(`stopped: ${String((e as Error).message).split("\n")[0]}`); }
  console.log(`T23 hand ${name} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  expect(bad).toEqual([]);
}, 150_000);
/** Only the settings that differ, so that a line says what is wrong and not everything. */
function same(c: Case, what: string, got: Values, want: Values) {
  const off = (Object.keys(want) as Key[]).filter(k => got[k] !== want[k]);
  c.ok(what, off.length === 0, off.map(k => `${k} ${got[k] || "not set"}, not ${want[k] || "not set"}`));
}
/** The store. The page's "One colour (button follows brand)" stands in every case: Brand is stored with the button's colour. */
async function inStore(c: Case, when: string, at: Place, want: Values) {
  same(c, `${when}, in the store`, await stored(at), want);
  c.is(`${when}, the button's colour in the store`, String((await record(at)).extra_roles?.button_primary_bg).toUpperCase(), want.brand);
}
/** In the store, and on a page opened afresh. */
async function stands(c: Case, when: string, at: Place, want: Values) {
  await inStore(c, when, at, want);
  const w = await openWindow(at), got = {} as Values;
  for (const k of Object.keys(want) as Key[]) got[k] = await read(w.page, k);
  same(c, `${when}, after a reload`, got, want);
  await w.page.context().close();
}
const sent = (w: Win, from = 0) => w.sent.slice(from).map(s => `${s.method} ${s.status}`).join(", ") || "nothing";
function took(c: Case, who: string, s: Said) {
  c.ok(`${who} doesn't say 'Saved.'`, s.saved, s.fresh);
  c.ok(`${who} is refused`, s.elsewhere.length === 0, s.elsewhere);
}
/** Refused as in row 3: one sentence, nothing says "Saved.", the typed values stand there and wait for Save. */
async function refused(c: Case, w: Win, s: Said, typed: Partial<Values>) {
  c.note(`B sent [${sent(w, 1)}], B says ${JSON.stringify(s.fresh)}`);
  c.is("sentences that somebody else changed it", s.elsewhere.length, 1);
  c.ok("B says 'Saved.'", !s.saved);
  c.ok("Save is off: B's values don't stand as unsaved", await unsaved(w));
  for (const [k, v] of Object.entries(typed)) c.is(`B's ${k} on B's page`, await read(w.page, k as Key), v);
}
/** The press after the sentence. */
async function again(c: Case, b: Win, want: Values) {
  if (!await unsaved(b)) { c.ok("B can't press Save again: it is off", false); return; }
  took(c, "B, pressed again,", await press(b));
  await stands(c, "after B's press again", b.at, want);
}
const close = async (...all: Win[]) => { for (const w of all) await w.page.context().close(); };

/** What the preview draws: the Continue button's colour, and the brand and accent colours that the drawing uses. */
interface Drawn { button: string; brand: string; accent: string }
async function drawn(at: Place, want: Drawn) {
  const w = await openWindow(at);
  let got: Drawn = { button: "", brand: "", accent: "" };
  for (let i = 0; i < 50 && JSON.stringify(got) !== JSON.stringify(want); i++) {
    await w.page.waitForTimeout(100);
    for (const f of w.page.frames().slice(1)) {
      if (!await f.frameElement().then(e => e.isVisible()).catch(() => false)) continue;
      got = await f.evaluate(`(() => { const all = [...document.querySelectorAll('body, body *')], b = all.find(e => /^(BUTTON|A)$/.test(e.tagName) && e.textContent.trim() === 'Continue' && e.checkVisibility());
        const hex = c => '#' + (c.match(/\\d+/g) || []).slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
        const used = name => all.map(e => getComputedStyle(e).getPropertyValue(name).trim()).find(Boolean)?.toUpperCase() || 'none';
        return { button: b ? hex(getComputedStyle(b).backgroundColor) : 'no button', brand: used('--lg-primary'), accent: used('--lg-accent') }; })()`).catch(() => got) as Drawn;
    }
  }
  await close(w);
  return got;
}

/** A changes and saves, then B changes other settings and saves: all of it is stored. */
async function bothStay(c: Case, a: Win, b: Win, was: Values, ofA: Partial<Values>, ofB: Partial<Values>): Promise<Values> {
  await change(a, ofA);
  took(c, "A", await press(a));
  await inStore(c, "after A's save", a.at, { ...was, ...ofA });
  await change(b, ofB);
  const from = b.sent.length, s = await press(b), want = { ...was, ...ofA, ...ofB };
  c.note(`B sent [${sent(b, from)}], B says ${JSON.stringify(s.fresh)}`);
  took(c, "B", s);
  await stands(c, "after B's save", a.at, want);
  return want;
}

/** B's window as it stands, and whether the sentence can be read whole. */
async function look(c: Case, w: Win, name: string, find: RegExp) {
  await w.page.screenshot({ path: `${process.env.HAND_PICTURES}/${W}-${name}.png` });
  const seen = await w.page.evaluate(`(() => { const re = ${find}, all = [...document.querySelectorAll('body *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && re.test(n.data)) && e.checkVisibility());
    return { overflowX: document.documentElement.scrollWidth - innerWidth, at: all.map(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(), n = [0.02, 0.5, 0.98].flatMap(x => [0.2, 0.8].map(y => document.elementFromPoint(b.left + b.width * x, b.top + b.height * y)));
      return { text: e.textContent.trim(), box: [b.left, b.top, b.right, b.bottom].map(Math.round), inView: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, onTop: n.every(x => x && (x === e || e.contains(x) || x.contains(e))), cut: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible', position: getComputedStyle(e).position }; }) }; })()`);
  c.note(`${name}: ${JSON.stringify(seen)}, Save ${await unsaved(w) ? "on" : "off"}`);
}
const ELSE = /Someone else/, GONE = /theme is gone/, SAVED = /^\s*Saved/;
describe.skipIf(!hasSqlite)("T23 by hand", () => {
  beforeAll(async () => { kit = await openKit(); }, 120_000);
  afterAll(async () => { await kit?.close(); });
  const both = (name: string, body: (c: Case) => Promise<void>) => { for (const width of [390, 1280]) row(`${name} at ${width}`, async c => { W = width; await body(c); }); };
  both("1", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    await change(a, { brand: RED }); took(c, "A", await press(a));
    await change(b, { accent: GREEN }); took(c, "B", await press(b));
    await look(c, b, "row1-B-saved", SAVED);
    const f = await openWindow(at); await f.page.waitForTimeout(1500);
    c.is("after a reload", [await read(f.page, "brand"), await read(f.page, "accent")], [RED, GREEN]);
    await f.page.screenshot({ path: `${process.env.HAND_PICTURES}/${W}-row1-reloaded.png` });
    await close(a, b, f);
  });
  both("3", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(a, { brand: RED }); took(c, "A", await press(a));
    await change(b, typed);
    const s = await press(b);
    await look(c, b, "row3-B-refused", ELSE);
    await refused(c, b, s, typed);
    await stands(c, "after the refusal", at, { ...START, brand: RED });
    await again(c, b, { ...START, ...typed });
    await look(c, b, "row3-B-pressed-again", SAVED);
    await close(a, b);
  });
  both("7", async c => {
    const start: Values = { ...START, width: "500" }, at = await savedTheme(start), [a, b] = await two(at, c, start);
    await change(b, { backdrop: "40" }); took(c, "B", await press(b));
    await change(a, { width: "" }); took(c, "A", await press(a));
    await look(c, a, "row7-A-emptied", SAVED);
    await stands(c, "after A's save", at, { ...START, backdrop: "40" });
    await close(a, b);
  });
  both("9", async c => {
    const at = await savedTheme(START, false), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(b, typed);
    await kit.send("DELETE", `/themes/${at.theme}`);
    const s = await press(b);
    await look(c, b, "row9-B-gone", GONE);
    c.is("sentences that the theme is gone", s.gone.length, 1);
    for (const [k, v] of Object.entries(typed)) c.is(`B's ${k} on B's page`, await read(b.page, k as Key), v);
    await close(a, b);
  });
});
