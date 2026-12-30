// T19: one press on the funnel page's Save or 'Save settings' stores exactly what stood there at the press; what is typed
// later waits for the next press. Written from the page alone (tasks/T19-tester.md, X125, X126), before any product code
// was read. A real browser on the real funnel page of an invented live funnel. The server stores a request at once, only
// its ANSWER is held back while the person types on. Every case prints one line: row, what came.
// Readings: "Label" is the one in Templates, Layout, Back button (Page frame has a second one); "Frame" is Page frame,
// Background, Style; the pop-up setting is 'Backdrop darkness' (Templates, Settings, Pop-up frame), which 'Save settings'
// stores. The rule table of the Pop-ups tab has a Save of its own: case 5b, an extra.
// 'Named unsaved': a text a person can read, holding the setting's name or its place AND a word such as "unsaved",
// "not saved", "changed" (seen: "Name changed", "Unsaved changes in Templates layout"; while the person still types also
// "Unsaved changes in the field you are typing in"); or a mark beside the setting's name. Looked for first where the person stands, then on the setting's own tab.
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openPlace, tabOver } from "./helpers/quote-tabs";

type Loc = ReturnType<Page["locator"]>;
let kit: Awaited<ReturnType<typeof openKit>>;
const T = 150_000;

/* ---------- a live funnel of its own for every case ---------- */

interface Place { url: string; funnel: string; variant: string; name: string }
let made = 0;
async function liveFunnel(o: { rule?: boolean; versionB?: boolean } = {}): Promise<Place> {
  const n = ++made, name = `Press ${n}`;
  const answers = (key: string) => ({ type: "ButtonAnswerGroup", question_id: `q_${key}`, question_key: key, internal_field: key, answer_type: "enum", required: true,
    props: { label: `Question ${key}`, auto_advance: false }, choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `${key}_${l.toLowerCase()}` })) }) as Obj;
  const q = await kit.quote(name, [1, 2].map(i => ({ headline: `Screen ${i}`, parts: [answers(`k${i}`), { type: "ContinueButton", question_id: `b${i}`, props: { label: "Continue" } }] })));
  await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  if (o.rule) {
    const popup = String((await kit.send("POST", "/sections", { section_name: `Pop-up ${n}`, activity: "quote_funnel", vertical: "life", headline_text: "Wait", status: "active",
      display_mode: "popup", continue_mode: "auto_advance", content_json: { components: [answers("kp")] } })).public_id);
    await kit.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: [{ id: "exit", popup, trigger: { kind: "back_press" }, where: [q.sections[1]], once: true }] });
  }
  kit.live(q);
  let variant = q.variant;
  if (o.versionB) {
    const test = await kit.send("POST", `/funnels/${q.funnel}/experiments`, { name: "t" });
    await kit.send("POST", `/experiments/${test.public_id}/start`);
    variant = String((await kit.send("POST", `/variants/${q.variant}/fork`)).public_id);
  }
  return { funnel: q.funnel, variant, name, url: `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}${o.versionB ? `&variant=${variant}` : ""}` };
}

/* ---------- the page: what it sends, what it says at every moment ---------- */

interface Sent { method: string; path: string; body: string; status: number }
interface Says { saved: string; notes: string[]; all: string[] }
interface Tab { page: Page; at: Place; sent: Sent[]; says: Array<Says & { sent: number }>; loads: number; holds: Array<{ came(): void; gate: Promise<void> } | null>; refuse: number }

/** A request that stores something. Drawing, planning and checking don't count. */
const stores = (method: string, path: string) => method !== "GET" && !/preview|check-save|double-count|\/plan\b|\/compare\b|\/ai\//.test(path);
const SAMPLER = `if (window === top) setInterval(() => {
  if (!document.body) return;
  const see = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), clean = e => e.textContent.replace(/\\s+/g, ' ').trim(), all = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT|BUTTON)$/.test(e.tagName)) continue;
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ');
    if (!/saved|stored|\\bchanged\\b|failed|error|went wrong|try again|n.t (be )?(save|store)|waiting/i.test(own) || !see(e)) continue;
    // "Name" and "changed" may be two pieces of one line: the line counts, not the whole box.
    const line = clean(e).split(' ').length < 3 && e.parentElement && clean(e.parentElement).length < 90 ? clean(e.parentElement) : clean(e);
    if (line.length < 400) all.add(line);
  }
  const now = { saved: [...all].find(w => /^(all )?(changes )?saved\\W*$/i.test(w)) || '', all: [...all] }, key = JSON.stringify(now);
  if (key !== window.__last) { window.__last = key; window.__says && window.__says(now); }
}, 50)`;

async function openTab(at: Place): Promise<Tab> {
  const page = await kit.open(1280, 1000);
  const t: Tab = { page, at, sent: [], says: [], loads: 0, holds: [], refuse: 0 };
  page.setDefaultTimeout(12_000);
  page.on("framenavigated", f => { if (f === page.mainFrame()) t.loads++; });
  await page.exposeFunction("__says", (s: Says) => { t.says.push({ ...s, sent: t.sent.filter(x => x.status).length }); });
  await page.addInitScript(SAMPLER);
  await page.route("**/*", async (route: Route) => {
    const r = route.request(), u = new URL(r.url()), method = r.method();
    if (!u.pathname.startsWith(API) || !stores(method, u.pathname)) return route.fallback();
    const s: Sent = { method, path: u.pathname, body: r.postData() ?? "", status: 0 }, hold = t.holds.shift();
    t.sent.push(s);
    const res = t.refuse && --t.refuse === 0 ? Response.json({ error: "Internal Server Error" }, { status: 500 }) // as the worker answers when it breaks
      : await kit.ask(u.pathname + u.search, { method, headers: r.headers(), body: r.postData() });
    s.status = res.status;
    const body = Buffer.from(await res.arrayBuffer());
    if (hold) { hold.came(); await hold.gate; }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
  });
  await page.goto(at.url);
  await page.locator(tabOver("templates")).waitFor();
  await page.waitForTimeout(800);
  return t;
}
/** Holds the answer of the next request that stores something; with `pass` = 1 the one after it. */
function holdNext(t: Tab, pass = 0) {
  let came!: () => void, release!: () => void, clock!: ReturnType<typeof setTimeout>;
  const arrived = new Promise<void>((yes, no) => { came = () => { clearTimeout(clock); yes(); }; clock = setTimeout(() => no(new Error("set-up: no request came after the press")), 12_000); });
  arrived.catch(() => {});
  for (let i = 0; i < pass; i++) t.holds.push(null);
  t.holds.push({ came: () => came(), gate: new Promise(r => { release = r; }) });
  return { arrived, release: () => release() };
}

/* ---------- the settings ---------- */

interface Setting { name: string; words: RegExp; show(p: Page): Promise<void>; put(p: Page, v: string): Promise<void>; read(p: Page): Promise<string>; near(p: Page): Loc }
/** Presses until the field stands there: a press can come before the page listens. */
async function until(p: Page, box: Loc, press: () => Promise<unknown>) {
  for (let i = 0; i < 25 && !await box.isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(150); }
  await box.waitFor();
}
const go = (p: Page, sel: string) => p.locator(`${sel}:visible`).first().click({ timeout: 2000 });
async function typeOver(p: Page, box: Loc, words: string) { await box.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(words, { delay: 15 }); }
const leave = (p: Page) => p.keyboard.press("Tab");
const control = (path: string) => `[data-insp-control="${path}"]`;
const settings = async (p: Page, screen: string) => { await openPlace(p, "templates", { timeout: 2000 }); await go(p, "[data-template-view=settings]"); await go(p, `[data-insp-screen=${screen}]`); };
const field = (name: string, words: RegExp, sel: string, open: (p: Page) => Promise<unknown>): Setting => ({ name, words, near: p => p.locator(sel).locator("xpath=.."),
  show: p => until(p, p.locator(sel), () => open(p)), put: async (p, v) => { await typeOver(p, p.locator(sel), v); await leave(p); }, read: p => p.locator(sel).inputValue({ timeout: 2000 }) });

const NAME = field("Name", /\bname\b/i, `${control("fn-board/name/name")} input`,
  async p => { await openPlace(p, "builder", { timeout: 2000 }); await go(p, '[data-insp-tab-btn="Name"]'); });
// T325 names the Templates tab for both back.label and background.style.
const LABEL = field("Label", /\bTemplates\b/i, '[data-frame-key="back.label"]',
  async p => { await openPlace(p, "templates", { timeout: 2000 }); await go(p, "[data-template-view=layout]"); await go(p, "[data-tplbox-pick=back]"); });
const POPUP = field("Backdrop darkness", /backdrop|pop-?up/i, `${control("theme-popups/pop-up-frame/backdrop-darkness")} input`, p => settings(p, "theme-popups"));
/** T127: the page frame's Background stands in Templates, Layout. */
const STYLE = '[data-tplbox-panel="background"] [role=radiogroup][aria-label="Style"]';
const FRAME: Setting = { name: "Frame", words: /\bTemplates\b/i, near: p => p.locator(STYLE),
  show: p => until(p, p.locator(STYLE), async () => { await openPlace(p, "templates", { timeout: 2000 }); await go(p, "[data-template-view=layout]"); await go(p, "[data-tplbox-pick=background]"); }),
  put: async (p, v) => { await p.locator(STYLE).getByText(v, { exact: true }).click(); },
  read: p => p.locator(STYLE).evaluate(e => [...e.querySelectorAll("label")].find(l => l.querySelector("input:checked"))?.textContent?.trim() ?? "") };
const OFTEN = `${control("fn-popups/opens/pop-ups-in-this-funnel")} select[aria-label="How often"]`;
const RULE: Setting = { name: "How often", words: /how often|pop-?up|\brule/i, near: p => p.locator(OFTEN).locator("xpath=.."), show: p => until(p, p.locator(OFTEN), () => openPlace(p, "dyn-popups", { timeout: 2000 })),
  put: async (p, v) => { await p.locator(OFTEN).selectOption(v); }, read: p => p.locator(OFTEN).inputValue({ timeout: 2000 }) };
/** A colour of the Themes tab: "darker" is the step of that name; read is the colour the row shows. */
const colour = (name: string, role: string): Setting => {
  const row = `[data-theme-role=${role}]`;
  return { name, words: new RegExp(`\\b${name}\\b|colou?r|\\btheme|\\bvariant\\b`, "i"), near: p => p.locator(row), show: p => until(p, p.locator(row), () => openPlace(p, "themes", { timeout: 2000 })),
    put: async (p, step) => { const b = p.locator(`${row} [data-harmony-step=${step}]`); await until(p, b, () => p.locator(`${row} summary`).click({ timeout: 2000 })); await b.click(); },
    read: p => p.locator(`${row} [data-role-swatch]`).evaluate(e => (e as unknown as { style: { background: string } }).style.background) };
};
const SUCCESS = colour("Success", "success"), ACCENT = colour("Accent", "accent");

async function change(t: Tab, s: Setting, v: string) { await s.show(t.page); await s.put(t.page, v); await t.page.waitForTimeout(200); }
async function reading(t: Tab, s: Setting) { await s.show(t.page); await t.page.waitForTimeout(150); return s.read(t.page); }
/** What stands there on a page loaded afresh. */
async function afterReload(at: Place, ...all: Setting[]): Promise<string[]> {
  const t = await openTab(at), got: string[] = [];
  for (const s of all) got.push(await reading(t, s));
  await t.page.context().close();
  return got;
}
/** Waits until nothing was sent, loaded or said for a while. */
async function quiet(t: Tab, ms = 2000) {
  const state = () => `statuses [${t.sent.map(s => s.status)}], loads ${t.loads}, observations ${t.says.length}`;
  const end = Date.now() + 20_000;
  let was = state(), since = Date.now(), change = was;
  while (Date.now() < end) {
    await t.page.waitForTimeout(100);
    const now = state();
    if (now !== was) { change = `${was} -> ${now}`; was = now; since = Date.now(); }
    else if (Date.now() - since >= ms) return;
  }
  throw new Error(`T19 still changing after 20 s: ${change}, last said ${lastSaid(t)}`);
}

/* ---------- the two buttons ---------- */

const SAVE = "#lg-variant-save", SETTINGS = "[data-insp-host-save]:visible", RULES = "[data-l7-save]:visible";
/** A press like a person's; false when the button is not there or off. */
async function press(t: Tab, button: string): Promise<boolean> {
  try { await t.page.locator(button).first().click({ timeout: 2500 }); return true; } catch { return false; }
}
const off = (t: Tab, button: string) => t.page.locator(button).first().isDisabled({ timeout: 1000 }).catch(() => true);

/* ---------- a case and its line ---------- */

interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void }
async function run(rowName: string, body: (c: Case) => Promise<void>) {
  const bad: string[] = [], notes: string[] = [];
  const c: Case = { note: s => { notes.push(s); },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, got) { if (!right) bad.push(got === undefined ? what : `${what} (${JSON.stringify(got)})`); } };
  try { await body(c); } catch (e) { bad.push(`stopped: ${String((e as Error).message).split("\n").slice(0, 3).join(" ")}`); }
  console.log(`T19 row ${rowName} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  expect(bad).toEqual([]);
}
/** A request as a person would name it: what it carries of the settings of this test. */
function told(s: Sent): string {
  let b: Obj = {};
  try { b = JSON.parse(s.body || "{}") as Obj; } catch { /* not JSON */ }
  const f = b.frame_config_json as Obj | undefined, bits: string[] = [];
  if (b.changes?.quote_name !== undefined) bits.push(`Name=${b.changes.quote_name}`);
  if (f) bits.push(`Label=${f.back?.label}`, `Frame=${f.background?.style ?? "-"}`);
  if (b.dyn?.popups) bits.push(`Backdrop=${b.dyn.popups.backdrop}`);
  if (b.rules) bits.push(`How often=${b.rules[0]?.once}`);
  const p = b.frame_overrides_json?.theme?.palette as Obj | undefined;
  if (p) bits.push(`Success=${p.success ?? "-"}`, `Accent=${p.accent ?? "-"}`);
  return `${bits.join("+") || `${s.method} ${s.path.slice(API.length)}`}${s.status < 300 ? "" : ` (${s.status})`}`;
}
const list = (t: Tab, from = 0) => t.sent.slice(from).map(told);
const UNSAVED = /unsaved|not (yet )?(been )?(saved|stored)|not (saved|stored) yet|n.t (been )?(saved|stored)|n.t (be )?(save|store)|\bchanged\b|waiting|could not|failed/i;
/** Named unsaved, where the person stands or on the setting's own tab: the words, or "" . */
async function named(t: Tab, s: Setting): Promise<string> {
  const find = () => (t.says.at(-1)?.all ?? []).find(w => UNSAVED.test(w) && s.words.test(w));
  const here = find();
  if (here) return `"${here}"`;
  await s.show(t.page);
  await t.page.waitForTimeout(300);
  const there = find();
  if (there) return `"${there}" (only on its own tab)`;
  const mark = await s.near(t.page).evaluate(e => {
    const box = e.closest("[data-insp-control], .form-group, [data-theme-role]") ?? e;
    const m = [box, ...box.querySelectorAll("*")].find(x => /unsaved|dirty/i.test([...x.attributes].filter(a => a.name !== "value").map(a => `${a.name}=${a.value}`).join(" ")) && !/(dirty|unsaved)="?false/.test(x.outerHTML.slice(0, 300)) && x.checkVisibility());
    return m ? m.outerHTML.slice(0, 80) : "";
  });
  return mark ? `mark ${mark}` : "";
}
const lastSaid = (t: Tab) => `${JSON.stringify(t.says.at(-1)?.all.filter(w => !/^saved (templates|themes)$|^stored frame settings$|validation errors$|^no presets saved/i.test(w)) ?? [])}`;
async function waitForFunnelSaved(t: Tab) {
  try {
    await t.page.locator("#lg-quote-ok").filter({ hasText: /^Saved\.$/ }).waitFor({ timeout: 15_000 });
  } catch (cause) {
    const words = await t.page.locator("#lg-quote-ok:visible, #lg-quote-error:visible").allInnerTexts().catch(() => []);
    throw new Error(`Expected "Saved." in #lg-quote-ok, saw ${words.length ? JSON.stringify(words) : lastSaid(t)}`, { cause });
  }
}

/**
 * Rows 1, 2, 3 and 6: `before` is changed, `button` pressed; while the first request's answer is held, `during` is changed.
 * `half`: the last of `during` is still being typed when the answer comes, the rest follows after it.
 */
interface Move { s: Setting; v: string }
async function meanwhile(c: Case, t: Tab, before: Move[], during: Move[], half = "", pass = 0) {
  const p = t.page, all = [...new Set([...before, ...during].map(m => m.s))], start = new Map<Setting, string>(), clicked = new Map<Setting, string>(), later = new Map<Setting, string>();
  for (const s of all) start.set(s, await reading(t, s));
  for (const m of before) { await change(t, m.s, m.v); clicked.set(m.s, await m.s.read(p)); }
  const from = t.sent.length, h = holdNext(t, pass);
  c.ok("set-up: Save could not be pressed", await press(t, SAVE));
  await h.arrived;
  for (const [i, m] of during.entries()) {
    if (half && i === during.length - 1) { await m.s.show(p); await typeOver(p, p.locator('[data-frame-key="back.label"]'), m.v); await p.waitForTimeout(300); } else await change(t, m.s, m.v);
    later.set(m.s, await m.s.read(p));
  }
  const answered = t.sent.length - from;
  h.release();
  await quiet(t);
  c.note(`sent after the press [${list(t, from).join(", ")}] (${answered} before the held answer); the page says at the end ${lastSaid(t)}`);
  if (half) { // what counts is what the page says when the save has ended and the person still types
    const m = during.at(-1)!, how = (t.says.at(-1)?.all ?? []).find(w => UNSAVED.test(w) && (/field you are typing in/i.test(w) || m.s.words.test(w)));
    c.note(`${m.s.name} unsaved: ${how ?? "not named"}`);
    c.ok(`${m.s.name} is not named unsaved`, !!how);
    c.is("the half-typed word after the save", await m.s.read(p), m.v);
    await p.keyboard.type(half, { delay: 15 });
    await leave(p);
    await quiet(t, 1000);
    later.set(m.s, m.v + half);
    c.is("the word typed to its end across the save", await m.s.read(p), m.v + half);
    c.note(`typed to its end and left, the page says ${lastSaid(t)}`);
  } else for (const s of later.keys()) { const how = await named(t, s); c.note(`${s.name} unsaved: ${how || "not named"}`); c.ok(`${s.name} is not named unsaved`, !!how); }
  for (const [s, v] of later) c.is(`${s.name} in the field after the save`, await reading(t, s), v);
  const stored = await afterReload(t.at, ...all);
  all.forEach((s, i) => c.is(`${s.name} stored by the press`, stored[i], clicked.get(s) ?? start.get(s)));
  c.is("sent before the next Save", t.sent.slice(from).filter(s => [...later].some(([k, v]) => carries(k, v, s))).map(told), []);
  // Nothing of the layout was changed at the press: it isn't sent at all, not with its old value either.
  if (!before.some(m => m.s === LABEL || m.s === FRAME)) c.is("layout sent though nothing of it was changed at the press", list(t, from).filter(x => x.startsWith("Label=")), []);
  const next = t.sent.length;
  c.ok("the next Save could not be pressed", await press(t, SAVE));
  await quiet(t);
  c.note(`the next Save sent [${list(t, next).join(", ")}], says ${lastSaid(t)}`);
  const end = await afterReload(t.at, ...all);
  all.forEach((s, i) => c.is(`${s.name} stored by the next Save`, end[i], later.get(s) ?? clicked.get(s)));
  await p.context().close();
}
const hex = (rgb: string) => "#" + (rgb.match(/\d+/g) ?? []).slice(0, 3).map(n => Number(n).toString(16).padStart(2, "0")).join("");
/** Does this request carry the later value of the setting? */
function carries(s: Setting, v: string, r: Sent): boolean {
  const want = s === FRAME ? `Frame=${v === "Brand gradient" ? "gradient" : v.toLowerCase()}` : s === ACCENT || s === SUCCESS ? `${s.name}=${hex(v)}` : `${s.name}=${v}`;
  return told(r).toLowerCase().replace(/ \(\d+\)$/, "").split("+").some(b => s === FRAME ? b.startsWith("frame=") && b.includes(want.slice(6)) : b === want.toLowerCase());
}

describe.skipIf(!hasSqlite)("T19: one press on the funnel page stores what stood there at the press", () => {
  beforeAll(async () => { kit = await openKit(); }, 120_000);
  afterAll(async () => { await kit?.close(); });
  const m = (s: Setting, v: string): Move => ({ s, v });

  it("row 1: Name and Label, Save, both changed again while the first request runs", () => run("1", async c =>
    meanwhile(c, await openTab(await liveFunnel()), [m(NAME, "Name one"), m(LABEL, "Label one")], [m(NAME, "Name two"), m(LABEL, "Label two")])), T);
  it("row 2: only the Name, Save, the Label changed and left while it runs", () => run("2 (changed and left)", async c =>
    meanwhile(c, await openTab(await liveFunnel()), [m(NAME, "Name one")], [m(LABEL, "Label two")])), T);
  it("row 2: only the Name, Save, the Label still being typed when the answer comes", () => run("2 (still being typed)", async c =>
    meanwhile(c, await openTab(await liveFunnel()), [m(NAME, "Name one")], [m(LABEL, "Label")], " two")), T);
  it("row 3: Label and Frame, Save, both changed again while a request runs", () => run("3", async c =>
    meanwhile(c, await openTab(await liveFunnel()), [m(LABEL, "Label one"), m(FRAME, "Brand")], [m(LABEL, "Label two"), m(FRAME, "Brand gradient")])), T);

  it("row 4: 'Save settings' runs, the Label changed, Save, the Label changed again", () => run("4", async c => {
    const t = await openTab(await liveFunnel());
    await change(t, POPUP, "40");
    const h = holdNext(t);
    c.ok("set-up: 'Save settings' could not be pressed", await press(t, SETTINGS));
    await h.arrived;
    await change(t, LABEL, "Label one");
    c.ok("Save could not be pressed while 'Save settings' ran", await press(t, SAVE));
    await t.page.waitForTimeout(200);
    await change(t, LABEL, "Label two");
    h.release();
    await quiet(t);
    c.note(`sent [${list(t).join(", ")}]; the page says ${lastSaid(t)}`);
    c.note(`the later Label: ${await named(t, LABEL) || "not named"} (not asked by the row)`);
    c.is("the Label in the field", await reading(t, LABEL), "Label two");
    c.is("stored: Label, Backdrop darkness", await afterReload(t.at, LABEL, POPUP), ["Label one", "40"]);
    c.ok("the next Save could not be pressed", await press(t, SAVE));
    await quiet(t);
    c.is("stored by the next Save", await afterReload(t.at, LABEL), ["Label two"]);
    await t.page.context().close();
  }), T);

  /** Save runs for the Name; `s` changed to `one`, its button pressed, changed to `two`. */
  const waitingPress = (rowName: string, s: Setting, button: string, one: string, two: string, rule = false) => run(rowName, async c => {
    const t = await openTab(await liveFunnel({ rule }));
    await change(t, NAME, "Name one");
    const h = holdNext(t);
    c.ok("set-up: Save could not be pressed", await press(t, SAVE));
    await h.arrived;
    await change(t, s, one);
    c.ok(`the button of '${s.name}' could not be pressed while Save ran`, await press(t, button));
    await t.page.waitForTimeout(200);
    await change(t, s, two);
    h.release();
    await quiet(t);
    c.note(`sent [${list(t).join(", ")}]; the page says ${lastSaid(t)}`);
    const how = await named(t, s), open = !await off(t, button);
    c.note(`the later value: ${how || "not named"}, its button ${open ? "on" : "off"}`);
    // The rule table's own Save is always on, so there the button tells nothing; the row asks only that the value stays unsaved.
    if (!rule) c.ok("nothing shows that the later value is unsaved", !!how || open);
    c.is(`${s.name} in the field`, await reading(t, s), two);
    c.is(`stored: Name, ${s.name}`, await afterReload(t.at, NAME, s), ["Name one", one]);
    await s.show(t.page);
    c.ok("the next press was not possible", await press(t, button));
    await quiet(t);
    c.is("stored by the next press", await afterReload(t.at, s), [two]);
    await t.page.context().close();
  });
  it("row 5: Save runs for the Name, a pop-up setting changed, 'Save settings', changed again", () => waitingPress("5", POPUP, SETTINGS, "40", "60"), T);
  it("extra 5b: as row 5 with the rule table of the Pop-ups tab and its own Save", () => waitingPress("5b (extra)", RULE, RULES, "always", "screen_visit", true), T);

  it("extra 1b: as row 1, the second request's answer is the held one", () => run("1b (extra)", async c =>
    meanwhile(c, await openTab(await liveFunnel()), [m(NAME, "Name one"), m(LABEL, "Label one")], [m(NAME, "Name two"), m(LABEL, "Label two")], "", 1)), T);
  it("extra 9: Save, 'Save settings', Save, each while the one before runs, the value changed between", () => run("9 (extra)", async c => {
    const t = await openTab(await liveFunnel());
    await change(t, POPUP, "40");
    const first = holdNext(t), second = holdNext(t);
    c.ok("set-up: Save could not be pressed", await press(t, SAVE));
    await first.arrived;
    await change(t, POPUP, "50");
    c.ok("'Save settings' could not be pressed while Save ran", await press(t, SETTINGS));
    first.release();
    await second.arrived;
    await change(t, POPUP, "60");
    c.ok("Save could not be pressed while 'Save settings' ran", await press(t, SAVE));
    await t.page.waitForTimeout(200);
    second.release();
    await quiet(t);
    c.note(`sent [${list(t).join(", ")}]; the page says ${lastSaid(t)}`);
    c.is("the field", await reading(t, POPUP), "60");
    c.is("stored", await afterReload(t.at, POPUP), ["60"]);
    await t.page.context().close();
  }), T);

  it("row 6: version B on 'Override for this variant', Name and a colour, Save, another colour while the first request runs", () => run("6", async c => {
    const t = await openTab(await liveFunnel({ versionB: true })), p = t.page;
    await SUCCESS.show(p);
    // 18ae8ce04 shortened the variant radio caption.
    await p.getByRole("radio", { name: "Override", exact: true }).first().check();
    await p.waitForTimeout(300);
    const was = await ACCENT.read(p);
    await meanwhile(c, t, [m(NAME, "Name one"), m(SUCCESS, "darker")], [m(ACCENT, "darker")]);
    c.ok("set-up: 'darker' changed nothing", was !== "" && t.sent.some(s => s.path.endsWith(t.at.variant)));
  }), T);

  it("row 7: Name and Label, Save, the second request is refused with error 500", () => run("7", async c => {
    const t = await openTab(await liveFunnel());
    await change(t, NAME, "Name one");
    await change(t, LABEL, "Label one");
    t.refuse = 2;
    c.ok("set-up: Save could not be pressed", await press(t, SAVE));
    await quiet(t);
    const refused = t.sent.find(s => s.status === 500), s = refused && /quote_name/.test(refused.body) ? NAME : LABEL;
    c.ok("set-up: no second request was refused", !!refused);
    // T325 uses a single unqualified warning for 5xx. Identify the refused
    // setting by its request and check both stored values before retrying.
    const warning = t.page.locator("#lg-quote-error");
    c.note(`sent [${list(t).join(", ")}]; refused was the ${s.name}; the page says ${lastSaid(t)}`);
    c.ok(`the refused ${s.name} was not reported`, await warning.isVisible());
    c.is("500 warning", await warning.innerText(), "Unsaved changes in Templates. Save not confirmed. Try again.");
    c.ok("refused request carries the edit", !!refused && carries(s, s === NAME ? "Name one" : "Label one", refused));
    c.is("stored before retry", await afterReload(t.at, NAME, LABEL),
      s === NAME ? [t.at.name, "Label one"] : ["Name one", "Back"]);
    c.is("the fields", [await reading(t, NAME), await reading(t, LABEL)], ["Name one", "Label one"]);
    const next = t.sent.length;
    c.ok("the next Save could not be pressed", await press(t, SAVE));
    await quiet(t);
    c.note(`the next Save sent [${list(t, next).join(", ")}], says ${lastSaid(t)}`);
    c.is("after a reload", await afterReload(t.at, NAME, LABEL), ["Name one", "Label one"]);
    await t.page.context().close();
  }), T);

  it("row 8: Name, Label and Frame, Save, nothing typed meanwhile", () => run("8", async c => {
    const t = await openTab(await liveFunnel());
    await change(t, NAME, "Name one");
    await change(t, LABEL, "Label one");
    await change(t, FRAME, "Brand");
    const says = t.says.length;
    const [, pressed] = await Promise.all([waitForFunnelSaved(t), press(t, SAVE)]);
    c.ok("set-up: Save could not be pressed", pressed);
    await quiet(t);
    c.note(`sent [${list(t).join(", ")}]; the page says ${lastSaid(t)}`);
    c.is("what the page says", t.says.at(-1)?.saved, "Saved.");
    c.is("requests answered when 'Saved.' first stood there", t.says.slice(says).find(s => s.saved)?.sent, t.sent.length);
    c.is("after a reload", await afterReload(t.at, NAME, LABEL, FRAME), ["Name one", "Label one", "Brand"]);
    for (const s of [NAME, LABEL, FRAME]) { const how = await named(t, s); c.ok(`${s.name} is still named unsaved`, !how, how); }
    await t.page.context().close();
  }), T);
});
