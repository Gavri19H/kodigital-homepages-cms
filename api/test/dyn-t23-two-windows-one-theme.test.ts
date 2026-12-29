// T23: two windows on one saved theme: a save on the Themes page changes only what was changed in that window; what
// somebody else saved meanwhile stays. Written from the page alone (tasks/T23-tester.md; X106 (23), X92 (1)), before any
// product code was read. Two real browser pages on /admin/leadgen/themes, both opened before the first save. What counts:
// the store, a page opened afresh, and what the window says. Every case prints one line: row, what came.
// The sentence's words are the builder's. Accepted as "somebody else changed it": a sentence of four words or more that
// names another person, window or time AND a change. As "the theme is gone": one with "theme" AND deleted, removed, gone,
// no longer, exist or found. A question of the browser counts as a sentence too (it is answered with Cancel).
import { exactWait } from "./helpers/page-ready";
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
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
  const page = await kit.open(1280, 1000);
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
async function press(w: Win, how: () => Promise<unknown> = () => save(w).click({ timeout: 5000 })): Promise<Said> {
  const before = new Set(await words(w)), asked = w.asked.length;
  await how();
  const from = Date.now(), end = from + 20_000;
  let now = await words(w);
  for (let was = "", since = from; Date.now() < end && (Date.now() - from < 1500 * (process.env.GITHUB_ACTIONS === "true" ? 3 : 1) || Date.now() - since < 1000 * (process.env.GITHUB_ACTIONS === "true" ? 3 : 1) || w.open > 0);) {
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
  console.log(`T23 row ${name} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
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

describe.skipIf(!hasSqlite)("T23: two windows on one saved theme", () => {
  beforeAll(async () => { kit = await openKit(); }, 120_000);
  afterAll(async () => { await kit?.close(); });

  row("1: Brand in A, then Accent in B", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    await bothStay(c, a, b, START, { brand: RED }, { accent: GREEN });
    const want: Drawn = { button: RED, brand: RED, accent: GREEN };
    c.is("the preview after a reload", await drawn(at, want), want);
    await close(a, b);
  });

  const halves = (n: string, start: Values, one: [Partial<Values>, Partial<Values>], two_: [Partial<Values>, Partial<Values>], names: [string, string]) => {
    row(`${n}, first half: ${names[0]}`, async c => { const [a, b] = await two(await savedTheme(start), c, start); await bothStay(c, a, b, start, ...one); await close(a, b); });
    row(`${n}, second half: ${names[1]}`, async c => { const [a, b] = await two(await savedTheme(start), c, start); await bothStay(c, a, b, start, ...two_); await close(a, b); });
    row(`${n}, one half after the other in the same two windows`, async c => {
      const [a, b] = await two(await savedTheme(start), c, start);
      await bothStay(c, a, b, await bothStay(c, a, b, start, ...one), ...two_);
      await close(a, b);
    });
  };
  halves("2", START, [{ size: "18" }, { font: "Roboto" }], [{ width: "600" }, { backdrop: "40" }], ["Text size in A, Body font in B", "Width in A, Backdrop in B"]);

  row("3: Brand red in A; Brand blue and Accent in B", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(a, { brand: RED });
    took(c, "A", await press(a));
    await change(b, typed);
    await refused(c, b, await press(b), typed);
    await stands(c, "after the refusal", at, { ...START, brand: RED });
    await again(c, b, { ...START, ...typed });
    await close(a, b);
  });
  row("3, A saved Success too: B's press again takes only B's own two", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(a, { brand: RED, success: PURPLE });
    took(c, "A", await press(a));
    await change(b, typed);
    await refused(c, b, await press(b), typed);
    await again(c, b, { ...START, success: PURPLE, ...typed });
    await close(a, b);
  });

  row("4: as 3, B presses Save twice within 300 ms", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(a, { brand: RED });
    took(c, "A", await press(a));
    await change(b, typed);
    // The answer to B's first request after the press, whatever it is, waits: the second press falls before the sentence.
    const h = hold(b, { before: false, writes: false }), at_ = (await save(b).boundingBox())!, x = at_.x + at_.width / 2, y = at_.y + at_.height / 2;
    let apart = 0, early: string[] = [];
    const s = await press(b, async () => {
      const first = Date.now();
      await b.page.mouse.click(x, y);
      await exactWait(b.page, 120);
      await b.page.mouse.click(x, y);
      apart = Date.now() - first;
      await came(h);
      await b.page.waitForTimeout(500);
      early = (await words(b)).filter(changedElsewhere);
      h.release();
    });
    c.note(`the presses were ${apart} ms apart`);
    c.ok("set-up: the second press came later than 300 ms", apart < 300, apart);
    c.is("set-up: the sentence before the second press", early, []);
    await refused(c, b, s, typed);
    await stands(c, "after both presses", at, { ...START, brand: RED });
    await again(c, b, { ...START, ...typed });
    await close(a, b);
  });

  row("4, a fast server: nothing held back, the presses 100 to 250 ms apart", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await change(a, { brand: RED });
    took(c, "A", await press(a));
    await change(b, typed);
    const at_ = (await save(b).boundingBox())!, x = at_.x + at_.width / 2, y = at_.y + at_.height / 2;
    let apart = 0;
    const s = await press(b, async () => {
      const first = Date.now();
      await b.page.mouse.click(x, y);
      await exactWait(b.page, 150);
      await b.page.mouse.click(x, y);
      apart = Date.now() - first;
    });
    c.note(`the presses were ${apart} ms apart`);
    c.ok("set-up: the presses were not 100 to 250 ms apart", apart >= 100 && apart <= 250, apart);
    await refused(c, b, s, typed);
    await stands(c, "after both presses", at, { ...START, brand: RED });
    await again(c, b, { ...START, ...typed });
    await close(a, b);
  });

  row("5: row 1, then Brand blue in B without a reload", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    await change(a, { brand: RED });
    took(c, "A", await press(a));
    await change(b, { accent: GREEN });
    took(c, "B, with Accent,", await press(b));
    await inStore(c, "after row 1", at, { ...START, brand: RED, accent: GREEN });
    c.note(`B's page shows Brand ${await read(b.page, "brand")} before it is typed`);
    await change(b, { brand: BLUE });
    await refused(c, b, await press(b), { brand: BLUE });
    await stands(c, "after the refusal", at, { ...START, brand: RED, accent: GREEN });
    await again(c, b, { ...START, brand: BLUE, accent: GREEN });
    await close(a, b);
  });

  row("5, after a refusal: a setting of A's that the refusal didn't name is refused too", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    await change(a, { brand: RED, success: PURPLE });
    took(c, "A", await press(a));
    await change(b, { brand: BLUE });
    await refused(c, b, await press(b), { brand: BLUE });
    took(c, "B, pressed again,", await press(b));
    await inStore(c, "after B's press again", at, { ...START, brand: BLUE, success: PURPLE });
    const seen = await read(b.page, "success");
    c.note(`B's page shows Success ${seen}`);
    if (seen !== START.success) throw new Error("set-up: B has seen A's Success by now, so this case says nothing");
    await change(b, { success: GREEN });
    await refused(c, b, await press(b), { success: GREEN });
    await stands(c, "after the second refusal", at, { ...START, brand: BLUE, success: PURPLE });
    await again(c, b, { ...START, brand: BLUE, success: GREEN });
    await close(a, b);
  });

  row("6: both save the same value", async c => {
    const [a, b] = await two(await savedTheme(), c);
    await bothStay(c, a, b, START, { brand: RED }, { brand: RED });
    await close(a, b);
  });
  row("6, B with Accent besides", async c => {
    const [a, b] = await two(await savedTheme(), c);
    await bothStay(c, a, b, START, { brand: RED }, { brand: RED, accent: GREEN });
    await close(a, b);
  });

  halves("7", FILLED, [{ weight: "" }, { font: "Roboto" }], [{ width: "" }, { backdrop: "40" }], ["Heading weight 'Theme default' in A, Body font in B", "Width emptied in A, Backdrop in B"]);

  // Row 7 the other way round: Width is the only one of the newer settings that the theme holds, and A empties it last.
  const LONE: Values = { ...START, width: "500" };
  /** A saves last; its own change is stored, B's stays, nothing is refused. */
  async function last(c: Case, a: Win, want: Values) {
    const from = a.sent.length, s = await press(a);
    c.note(`A sent [${sent(a, from)}], A says ${JSON.stringify(s.fresh)}`);
    took(c, "A", s);
    await stands(c, "after A's save", a.at, want);
    // Emptied means gone: no empty group stays behind in the theme.
    const empty = (o: Obj, path: string): string[] => Object.entries(o).flatMap(([k, v]) => v === null || typeof v !== "object" || Array.isArray(v) ? [] : Object.keys(v).length ? empty(v, `${path}${k}.`) : [path + k]);
    c.is("empty groups in the store", empty(await record(a.at), ""), []);
  }
  row("7, the other way round: B saves Backdrop, then A empties Width, the theme's only pop-up value", async c => {
    const [a, b] = await two(await savedTheme(LONE), c, LONE);
    await change(b, { backdrop: "40" });
    took(c, "B", await press(b));
    await change(a, { width: "" });
    await last(c, a, { ...START, backdrop: "40" });
    await close(a, b);
  });
  row("7, the other way round: B saves Motion, Speed, then A empties Width", async c => {
    const at = await savedTheme(LONE), [a, b] = await two(at, c, LONE), SPEED = '[data-insp-control="part-defaults/motion/speed"] [data-insp-option]';
    const showSpeed = (p: Page) => until(p, p.locator(SPEED).first(), async () => { await screen(p, "part-defaults"); await p.locator('[data-insp-tab-btn="Motion"]:visible').first().click({ timeout: 2000 }); });
    await showSpeed(b.page);
    const other = b.page.locator(`${SPEED}[aria-pressed="false"]`).last(), name = await other.getAttribute("data-insp-option");
    await other.click();
    took(c, "B", await press(b));
    await change(a, { width: "" });
    await last(c, a, START);
    const w = await openWindow(at);
    await showSpeed(w.page);
    c.is("B's Speed after a reload", await w.page.locator(`${SPEED}[aria-pressed="true"]`).getAttribute("data-insp-option"), name);
    await close(a, b, w);
  });
  row("7, the other way round: A empties Width, opens another panel, comes back and types a new Width", async c => {
    const [a, b] = await two(await savedTheme(LONE), c, LONE);
    await change(b, { backdrop: "40" });
    took(c, "B", await press(b));
    await change(a, { width: "" });
    await show(a.page, "font");
    c.is("Width when A comes back", await read(a.page, "width"), "");
    await change(a, { width: "600" });
    await last(c, a, { ...START, width: "600", backdrop: "40" });
    await close(a, b);
  });
  row("7, alone: Width, the theme's only pop-up value, is emptied and saved", async c => {
    const at = await savedTheme(LONE), a = await openWindow(at);
    await change(a, { width: "" });
    await last(c, a, START);
    await close(a);
  });

  /** B presses; B's storing request waits in B's browser, after anything B's page reads first; A saves; then B's goes on. */
  async function between(c: Case, a: Win, b: Win, ofA: Partial<Values>, ofB: Partial<Values>): Promise<Said> {
    await change(a, ofA);
    await change(b, ofB);
    const from = b.sent.length, h = hold(b, { before: true, writes: true });
    const s = await press(b, async () => {
      await save(b).click();
      await came(h);
      c.note(`before its request B read the theme ${b.sent.slice(from).filter(x => x.method === "GET").length} times`);
      took(c, "A", await press(a));
      same(c, "set-up: A's save stands before B's request goes on", await stored(a.at), { ...START, ...ofA });
      h.release();
    });
    return s;
  }
  row("8, another setting: A's Brand is stored while B's Accent is on its way", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    const s = await between(c, a, b, { brand: RED }, { accent: GREEN });
    c.note(`B sent [${sent(b, 1)}], B says ${JSON.stringify(s.fresh)}`);
    took(c, "B", s);
    await stands(c, "after B's save", at, { ...START, brand: RED, accent: GREEN });
    await close(a, b);
  });
  row("8, the same setting: A's Brand red is stored while B's blue and Accent are on their way", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await refused(c, b, await between(c, a, b, { brand: RED }, typed), typed);
    await stands(c, "after the refusal", at, { ...START, brand: RED });
    await again(c, b, { ...START, ...typed });
    await close(a, b);
  });

  /** A saves twice, each time while a storing request of B is on its way. B may send one, two or more. */
  async function twice(c: Case, a: Win, b: Win, one: Partial<Values>, other: Partial<Values>, ofB: Partial<Values>): Promise<Said> {
    await change(b, ofB);
    const from = b.sent.length, first = hold(b, { before: true, writes: true }), second = hold(b, { before: true, writes: true });
    const s = await press(b, async () => {
      await save(b).click();
      await came(first);
      await change(a, one);
      took(c, "A, first save,", await press(a));
      first.release();
      const more = await Promise.race([second.came.then(() => true), new Promise<false>(r => { setTimeout(() => r(false), 5000); })]);
      c.note(more ? "B sent a second request" : "B sent no second request, A's second save came after B's answer");
      if (!more) b.held.length = 0;
      await change(a, other);
      took(c, "A, second save,", await press(a));
      second.release();
    });
    c.note(`B sent [${sent(b, from)}], B says ${JSON.stringify(s.fresh)}`);
    return s;
  }
  row("8, A saves twice in between, other settings than B's: B is stored or told, A's both stay", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c);
    const s = await twice(c, a, b, { brand: RED }, { success: PURPLE }, { accent: GREEN });
    const ofA = { ...START, brand: RED, success: PURPLE };
    if (s.saved) { await stands(c, "after B's save", at, { ...ofA, accent: GREEN }); }
    else {
      c.ok("B says nothing", s.fresh.length > 0);
      c.ok("Save is off: B's Accent doesn't stand as unsaved", await unsaved(b));
      c.is("B's accent on B's page", await read(b.page, "accent"), GREEN);
      await stands(c, "after the refusal", at, ofA);
      await again(c, b, { ...ofA, accent: GREEN });
    }
    await close(a, b);
  });
  row("8, A saves twice in between, the second time the same setting: B is refused", async c => {
    const at = await savedTheme(), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN };
    await refused(c, b, await twice(c, a, b, { success: PURPLE }, { brand: RED }, typed), typed);
    await stands(c, "after the refusal", at, { ...START, success: PURPLE, brand: RED });
    await again(c, b, { ...START, success: PURPLE, ...typed });
    await close(a, b);
  });

  row("9: a theme that no funnel uses: A deletes it, B saves", async c => {
    const at = await savedTheme(START, false), [a, b] = await two(at, c), typed = { brand: BLUE, accent: GREEN }, p = a.page;
    await change(b, typed);
    a.yes = true;
    const mine = p.locator('[data-insp-control="theme-library/library/saved-themes"] button').filter({ hasText: new RegExp(`^\\s*${at.name}\\s*$`) });
    await until(p, mine, async () => { await screen(p, "theme-library"); await p.locator('[data-insp-tab-btn="Library"]:visible').first().click({ timeout: 2000 }); });
    await mine.click();
    await p.waitForTimeout(300);
    await p.locator('[data-insp-control^="theme-library/library/"] button:visible').filter({ hasText: /^\s*Delete\s*$/ }).click();
    for (let i = 0; i < 50 && (await themes()).some(t => t.id === at.theme); i++) await p.waitForTimeout(100);
    c.ok("set-up: A's Delete didn't delete the theme", !(await themes()).some(t => t.id === at.theme), a.asked);
    const s = await press(b);
    c.note(`B sent [${sent(b, 1)}], B says ${JSON.stringify(s.fresh)}, Save ${await unsaved(b) ? "on" : "off"}`);
    c.is("sentences that the theme is gone", s.gone.length, 1);
    c.ok("B says 'Saved.'", !s.saved);
    for (const [k, v] of Object.entries(typed)) c.is(`B's ${k} on B's page`, await read(b.page, k as Key), v);
    c.ok("the deleted theme is back", !(await themes()).some(t => t.id === at.theme || t.name === at.name));
    await close(a, b);
  });

  row("10: one window, three saves in turn, the last back to the first value", async c => {
    const at = await savedTheme(), w = await openWindow(at);
    for (const brand of [RED, BLUE, START.brand]) {
      await change(w, { brand });
      took(c, `the save of ${brand}`, await press(w));
      await inStore(c, `after the save of ${brand}`, at, { ...START, brand });
    }
    await stands(c, "after three saves", at, START);
    c.note(`sent [${sent(w, 1)}]`);
    await close(w);
  });
});
