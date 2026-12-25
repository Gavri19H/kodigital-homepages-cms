// T16: one press on Save in the section editor stores in every record exactly what stood there at the press; what is
// typed later waits for the next press. Written from the page alone (tasks/T16-tester.md, X125, X120), before any
// product code was read. A real browser on the real editor of a section that one live funnel uses. The server stores the
// section at once, its ANSWER is held back until the person has typed. Every case prints one line: row, what came.
// Three records: the section (a text), the funnel's screens ("Counter number", Screen settings, Look) and the funnel's
// theme ("Stays for" in the group "Message after an answer" of an answers part, seconds 2-10).
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
const NEW_TEXT = "Words and more";

/* ---------- a funnel of its own for every case, live, the message after an answer switched on ---------- */

interface Place { url: string; section: string; funnel: string }
let made = 0;
async function liveFunnel(): Promise<Place> {
  const n = ++made;
  const screen = (i: number) => ({ headline: `Screen ${i}`, continue_mode: "auto_advance", parts: [
    { type: "TextBlock", question_id: `t${i}`, props: { role: "body", text: "Words" } },
    { type: "ButtonAnswerGroup", question_id: `q_k${i}`, question_key: `k${i}`, internal_field: `k${i}`, answer_type: "enum", required: true,
      props: { label: `Question ${i}`, auto_advance: false, dyn: { after_answer: { then: "message_move", delay_ms: 1700, messages: { Yes: { text: "Nice" } } } } },
      choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `k${i}_${l.toLowerCase()}` })) },
    { type: "ContinueButton", question_id: `b${i}`, props: { label: "Continue" } }] as Obj[] });
  const q = await kit.quote(`Press ${n}`, [1, 2, 3].map(screen));
  // The funnel's frame shows Back: a press on it in the drawing opens Screen settings.
  await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  kit.live(q);
  const section = q.sections[1]!; // the first screen has no Back
  return { section, funnel: q.funnel, url: `${EDITOR}/admin/leadgen/sections/${section}/edit?quote_id=${q.id}&funnel=${q.funnel}` };
}

/* ---------- the browser page: what it sends, what it shows, at every moment ---------- */

interface Sent { method: string; path: string; body: string; status: number }
interface Seen { at: number; dot: boolean; saved: string; question: boolean; notes: string[] }
interface Held { method: string; path: RegExp; came: Promise<void>; arrive(): void; gate: Promise<void>; release(): void }
interface Tab { page: Page; at: Place; sent: Sent[]; seen: Seen[]; loads: number; held: Held[]; refuse: { path: RegExp } | null; dialogs: string[] }

/** A request that stores something. Drawing, planning and checking don't count. */
const stores = (method: string, path: string) => method !== "GET" && !/preview|check-save|double-count|\/plan\b|\/ai\//.test(path);

/** Runs in the page: tells the test every change of what a person can read there. */
const SAMPLER = `if (window === top) setInterval(() => {
  const see = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), d = document;
  if (!d.body) return;
  const words = [...d.querySelectorAll('body *')].filter(e => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
    && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && see(e)).map(e => e.textContent.replace(/\\s+/g, ' ').trim());
  const dot = d.querySelector('[data-studio-dirty-indicator]');
  const now = { dot: !!dot && see(dot) && dot.dataset.dirty !== 'false', saved: words.find(w => /^(all )?(changes )?saved\\W*$/i.test(w)) || '', question: words.some(w => /^save for all$/i.test(w)),
    notes: [...new Set(words.filter(w => w.length < 260 && /not (be )?(saved|stored)|n.t (be )?(saved|stored)|could ?n.t|could not|failed|error|went wrong|try again|choose a screen/i.test(w)))] };
  const key = JSON.stringify(now);
  if (key !== window.__last) { window.__last = key; window.__saw && window.__saw(now); }
}, 50)`;

async function openTab(at: Place): Promise<Tab> {
  const page = await kit.open(1280, 1000);
  const t: Tab = { page, at, sent: [], seen: [], loads: 0, held: [], refuse: null, dialogs: [] };
  page.setDefaultTimeout(15_000);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { t.dialogs.push(d.type()); d.accept().catch(() => {}); });
  page.on("framenavigated", f => { if (f === page.mainFrame()) t.loads++; });
  await page.exposeFunction("__saw", (s: Omit<Seen, "at">) => { t.seen.push({ at: Date.now(), ...s }); });
  await page.addInitScript(SAMPLER);
  await page.route("**/*", async (route: Route) => {
    const r = route.request(), u = new URL(r.url()), method = r.method();
    if (!u.pathname.startsWith(API) || !stores(method, u.pathname)) return route.fallback();
    const s: Sent = { method, path: u.pathname, body: r.postData() ?? "", status: 0 };
    t.sent.push(s);
    let res: Response;
    if (t.refuse?.path.test(u.pathname)) { t.refuse = null; res = Response.json({ error: "Internal Server Error" }, { status: 500 }); } // as the worker answers when it breaks
    else res = await kit.ask(u.pathname + u.search, { method, headers: r.headers(), body: r.postData() });
    s.status = res.status;
    const body = Buffer.from(await res.arrayBuffer()), i = t.held.findIndex(h => h.method === method && h.path.test(u.pathname));
    if (i >= 0) { const [h] = t.held.splice(i, 1); h!.arrive(); await h!.gate; }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
  });
  await page.goto(at.url);
  await page.locator("[data-outline-row=part]").first().waitFor();
  return t;
}
/** Holds the answer of the section's own request. */
function holdSection(t: Tab): Held {
  let arrive!: () => void, release!: () => void;
  const h: Held = { method: "PATCH", path: new RegExp(`/sections/${t.at.section}$`), came: new Promise(r => { arrive = r; }), arrive: () => arrive(), gate: new Promise(r => { release = r; }), release: () => release() };
  t.held.push(h);
  return h;
}

/* ---------- the three records ---------- */

type Loc = ReturnType<Page["locator"]>;
interface Setting { name: string; show(p: Page): Promise<void>; box(p: Page): Loc; path: RegExp; value(at: Place, body: string): unknown }

/** Presses until the field stands there: a press can come before the editor listens. */
async function until(p: Page, box: Loc, press: () => Promise<unknown>) {
  for (let i = 0; i < 25 && !await box.isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(200); }
  await box.waitFor();
}
const tabButton = async (p: Page, name: string) => { const b = p.locator(`[data-insp-tab-btn="${name}"]:visible`).first(); if (await b.count()) await b.click({ timeout: 2000 }); };
const row = (p: Page, words: RegExp) => p.locator("[data-outline-row=part]").filter({ hasText: words }).first().click({ timeout: 2000 });
const screenSettings = (p: Page) => p.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-back]").first().click({ timeout: 2000 });

const TEXT: Setting = {
  name: "text", path: /\/sections\/[^/]+$/,
  box: p => p.locator('[data-insp-entry="part-text"] textarea:visible').first(),
  show: p => until(p, TEXT.box(p), async () => { await row(p, /^\W*Text/); await tabButton(p, "Content"); }),
  value: (_, body) => JSON.parse(JSON.parse(body).content_json).components[0].props.text,
};
const COUNTER: Setting = {
  name: "Counter number", path: /\/dyn\/l12\/flow$/,
  box: p => p.locator('[data-insp-entry="screen-settings"] [aria-label="Counter number"]'),
  show: p => until(p, COUNTER.box(p), async () => { await screenSettings(p); await tabButton(p, "Look"); }),
  value: (at, body) => (JSON.parse(body).screens ?? []).find((s: Obj) => s.section === at.section)?.counter_number,
};
const STAYS: Setting = {
  name: "Stays for", path: /\/funnels\/[^/]+\/theme$/,
  box: p => p.locator('[data-insp-control="part-choice/action/message-after-an-answer/stays-for"] input'),
  show: p => until(p, STAYS.box(p), async () => {
    await row(p, /^\W*Choice/); await tabButton(p, "Content");
    if (!await STAYS.box(p).isVisible()) await p.locator("[data-insp-entry=part-choice] summary:visible").filter({ hasText: /^Message after an answer$/ }).first().click({ timeout: 2000 });
  }),
  value: (_, body) => JSON.parse(body).dyn?.popups?.toast_seconds,
};

/* ---------- what a person does ---------- */

async function typeOver(p: Page, box: Loc, words: string) {
  await box.click();
  await p.keyboard.press("ControlOrMeta+a");
  await p.keyboard.type(words, { delay: 20 });
}
async function change(t: Tab, s: Setting, words: string) { await s.show(t.page); await typeOver(t.page, s.box(t.page), words); await t.page.waitForTimeout(300); }
const yes = (p: Page) => p.locator("[data-insp-save-all]:visible");
/** Presses Save and says yes; false when no live question came. */
async function press(t: Tab): Promise<boolean> {
  try { await t.page.locator("#lg-section-save").click({ timeout: 5000 }); } catch { return false; } // Save is off: nothing to save
  try { await yes(t.page).waitFor({ timeout: 6000 }); } catch { return false; }
  await yes(t.page).click();
  return true;
}
async function came(h: Held) {
  let clock!: ReturnType<typeof setTimeout>;
  await Promise.race([h.came, new Promise<never>((_, no) => { clock = setTimeout(() => no(new Error("set-up: the section's request never came")), 15_000); })]);
  clearTimeout(clock);
}
/** Waits until nothing was sent, loaded or shown for a while. */
async function quiet(t: Tab, ms = 2500) {
  const state = () => `${t.sent.map(s => s.status)}|${t.loads}|${t.seen.length}`;
  const end = Date.now() + 20_000;
  for (let was = state(), since = Date.now(); Date.now() < end && Date.now() - since < ms;) {
    await t.page.waitForTimeout(100);
    const now = state();
    if (now !== was) { was = now; since = Date.now(); }
  }
}
const standing = (t: Tab, s: Setting) => s.box(t.page).inputValue({ timeout: 1000 }).catch(() => "(field gone)");
/** What stands in the field where the person left it; when the page has put it away, it is opened again to read it. */
async function stood(t: Tab, s: Setting, c: Case): Promise<string> {
  if (!await s.box(t.page).isVisible()) { c.note(`the page had put '${s.name}' away`); await s.show(t.page); }
  return standing(t, s);
}
/** What stands in the field on a page loaded afresh, as anybody opening the editor sees it. */
async function afterReload(at: Place, ...all: Setting[]): Promise<string[]> {
  const t = await openTab(at), got: string[] = [];
  for (const s of all) { await s.show(t.page); got.push(await standing(t, s)); }
  await t.page.context().close();
  return got;
}

/* ---------- a case and its line ---------- */

interface Case { bad: string[]; is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void }
async function run(rowName: string, body: (c: Case) => Promise<void>) {
  const bad: string[] = [], notes: string[] = [];
  const c: Case = { bad, note: s => { notes.push(s); },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, got) { if (!right) bad.push(got === undefined ? what : `${what} (${JSON.stringify(got)})`); } };
  try { await body(c); } catch (e) { bad.push(`stopped: ${String((e as Error).message).split("\n")[0]}`); }
  console.log(`T16 row ${rowName} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  expect(bad).toEqual([]);
}
const names = [TEXT, COUNTER, STAYS];
/** The requests from here on, in order, with the value each carried. */
const list = (t: Tab, from: number) => t.sent.slice(from).map(s => {
  const which = names.find(n => n.path.test(s.path));
  return which ? `${which.name}=${which.value(t.at, s.body)}${s.status === 200 ? "" : ` (${s.status})`}` : `${s.method} ${s.path.slice(API.length)}`;
});
const last = (t: Tab) => t.seen.at(-1)!;
/** Between `from` and now: was "Saved" to be read at any moment? */
const savedShown = (t: Tab, from: number) => t.seen.slice(from).some(s => s.saved);

/** Rows 1 and 2, for "Counter number" and for "Stays for". `first` is null when the setting isn't touched before Save. */
const typedMeanwhile = (rowName: string, s: Setting, first: string | null, half: string, rest: string) => run(rowName, async c => {
  const t = await openTab(await liveFunnel()), p = t.page, done = half + rest;
  await change(t, TEXT, NEW_TEXT);
  if (first === null) { await s.show(p); await s.box(p).click(); } else await change(t, s, first);
  const h = holdSection(t);
  c.ok("the live question did not come at the first press", await press(t));
  await came(h);
  const seen = t.seen.length, loads = t.loads;
  await s.show(p);
  await typeOver(p, s.box(p), half);
  c.is("set-up: what the person typed", await standing(t, s), half);
  h.release();
  await quiet(t);
  const got = list(t, 0), dot = last(t).dot, saved = savedShown(t, seen), stands = await stood(t, s, c), there = await afterReload(t.at, TEXT, s);
  c.note(`first press sent [${got.join(", ")}], then the field shows ${JSON.stringify(stands)}, dot ${dot}, 'Saved' ${saved}, page loaded again ${t.loads > loads}, a fresh page shows ${JSON.stringify(there)}`);
  c.is("sent for the first press", got, first === null ? [`text=${NEW_TEXT}`] : [`text=${NEW_TEXT}`, `${s.name}=${first}`]);
  c.is("the field after the save", stands, half);
  c.is("on a fresh page after the first press", there, [NEW_TEXT, first ?? ""]);
  c.ok("no orange dot although the field is unsaved", dot);
  c.ok("'Saved' was shown", !saved);
  // The person types the rest and presses Save again.
  const from = t.sent.length, seen2 = t.seen.length;
  await s.show(p);
  if (!await s.box(p).evaluate((e: any) => e.ownerDocument.activeElement === e)) { c.note("the field had lost the cursor"); await s.box(p).click(); await p.keyboard.press("End"); }
  await p.keyboard.type(rest, { delay: 20 });
  await p.waitForTimeout(300);
  c.is("sent before the second press", list(t, from), []);
  c.ok("the live question did not come at the second press", await press(t));
  await quiet(t);
  c.note(`second press sent [${list(t, from).join(", ")}], 'Saved' ${savedShown(t, seen2)}`);
  c.is("sent for the second press", list(t, from).filter(x => x.startsWith(s.name)), [`${s.name}=${done}`]);
  c.ok("no 'Saved' after the second press", savedShown(t, seen2));
  c.is("after a reload", await afterReload(t.at, TEXT, s), [NEW_TEXT, done]);
  await p.context().close();
});

describe.skipIf(!hasSqlite)("T16 one press on Save stores what stood there at the press", () => {
  beforeAll(async () => { kit = await openKit(); }, 120_000);
  afterAll(async () => { await kit?.close(); });
  const T = 150_000;

  it("row 1: Counter number 12, '1' of '16' typed over it while the section is stored", () => typedMeanwhile("1", COUNTER, "12", "1", "6"), T);
  it("row 2: Counter number not changed before Save, '1' of '16' typed while the section is stored", () => typedMeanwhile("2", COUNTER, null, "1", "6"), T);
  it("row 3 like row 1: Stays for 5, '1' of '10' typed over it", () => typedMeanwhile("3 (like 1)", STAYS, "5", "1", "0"), T);
  // The 1 of 10 is under the lowest number the server takes (2-10); the 2 of 2.5 would be stored without a word.
  it("row 3 like row 1, a half number the server accepts: Stays for 5, '2' of '2.5' typed over it", () => typedMeanwhile("3 (accepted half)", STAYS, "5", "2", ".5"), T);
  it("row 3 like row 2: Stays for not changed before Save, '1' of '10' typed", () => typedMeanwhile("3 (like 2)", STAYS, null, "1", "0"), T);

  it("row 4: Counter number stored as 10, set to 12, Save, 10 typed back while the section is stored", () => run("4", async c => {
    const t = await openTab(await liveFunnel()), p = t.page;
    await change(t, COUNTER, "10");
    c.ok("set-up: no question for the stored 10", await press(t));
    await quiet(t);
    c.is("set-up: stored first", list(t, 0), ["Counter number=10"]);
    await change(t, TEXT, NEW_TEXT);
    await change(t, COUNTER, "12");
    const from = t.sent.length, h = holdSection(t);
    c.ok("the live question did not come at the first press", await press(t));
    await came(h);
    const seen = t.seen.length;
    await COUNTER.show(p);
    await typeOver(p, COUNTER.box(p), "10");
    h.release();
    await quiet(t);
    const got = list(t, from), dot = last(t).dot, saved = savedShown(t, seen), stands = await stood(t, COUNTER, c), there = await afterReload(t.at, TEXT, COUNTER);
    c.note(`first press sent [${got.join(", ")}], field ${JSON.stringify(stands)}, dot ${dot}, 'Saved' ${saved}, a fresh page shows ${JSON.stringify(there)}`);
    c.is("sent for the first press", got, [`text=${NEW_TEXT}`, "Counter number=12"]);
    c.is("on a fresh page after the first press", there, [NEW_TEXT, "12"]);
    c.is("the field after the save", stands, "10");
    c.ok("no orange dot although 12 is stored and 10 stands there", dot);
    c.ok("'Saved' was shown", !saved);
    const again = t.sent.length;
    c.ok("the live question did not come at the second press", await press(t));
    await quiet(t);
    c.note(`second press sent [${list(t, again).join(", ")}]`);
    c.is("sent for the second press", list(t, again).filter(x => x.startsWith("Counter")), ["Counter number=10"]);
    c.is("after a reload", await afterReload(t.at, TEXT, COUNTER), [NEW_TEXT, "10"]);
    await p.context().close();
  }), T);

  it("row 5: 'Back' set to a chosen screen, none picked, while the text is stored", () => run("5", async c => {
    const t = await openTab(await liveFunnel()), p = t.page;
    const back = p.locator('[data-insp-control="screen-settings/flow/back"] [data-insp-option="Back to a chosen screen"]');
    await change(t, TEXT, NEW_TEXT);
    await until(p, back, async () => { await screenSettings(p); await tabButton(p, "Flow"); });
    const h = holdSection(t);
    c.ok("the live question did not come", await press(t));
    await came(h);
    const seen = t.seen.length, loads = t.loads;
    await until(p, back, async () => { await screenSettings(p); await tabButton(p, "Flow"); });
    await back.click();
    await p.waitForTimeout(300);
    c.is("set-up: 'Back to a chosen screen' is on", await back.getAttribute("aria-pressed"), "true");
    h.release();
    await quiet(t);
    const on = await back.getAttribute("aria-pressed", { timeout: 1000 }).catch(() => "(gone)");
    c.note(`sent [${list(t, 0).join(", ")}], page loaded again ${t.loads > loads}, 'Saved' ${savedShown(t, seen)}, dot ${last(t).dot}, the choice stands ${on}, to read: ${JSON.stringify(last(t).notes)}`);
    c.is("sent", list(t, 0), [`text=${NEW_TEXT}`]);
    c.ok("'Saved' was shown", !savedShown(t, seen));
    c.is("the page loaded itself again", t.loads - loads, 0);
    c.is("the choice of the person", on, "true");
    c.ok("nothing says what is missing", last(t).notes.some(n => /choose a screen/i.test(n)), last(t).notes);
    c.ok("no orange dot although the choice is unsaved", last(t).dot);
    c.is("after a reload", await afterReload(t.at, TEXT), [NEW_TEXT]);
    await p.context().close();
  }), T);

  it("row 6: the second request is refused with error 500", () => run("6", async c => {
    const t = await openTab(await liveFunnel()), p = t.page;
    await change(t, TEXT, NEW_TEXT);
    await change(t, COUNTER, "12");
    t.refuse = { path: COUNTER.path };
    const seen = t.seen.length;
    c.ok("the live question did not come at the first press", await press(t));
    await quiet(t);
    const said = [...new Set(t.seen.slice(seen).flatMap(s => s.notes))];
    const counter = await standing(t, COUNTER);
    await TEXT.show(p);
    const words = await standing(t, TEXT);
    c.note(`first press sent [${list(t, 0).join(", ")}], to read: ${JSON.stringify(said)}, fields ${JSON.stringify([words, counter])}, dot ${last(t).dot}, 'Saved' ${savedShown(t, seen)}`);
    c.is("sent for the first press", list(t, 0), [`text=${NEW_TEXT}`, "Counter number=12 (500)"]);
    c.ok("the page does not say that something isn't stored", said.length > 0);
    // The page calls this record "Flow settings".
    c.ok("the message does not name what is not stored", said.some(n => /could not save|not saved|n.t (be )?(saved|stored)/i.test(n) && /flow|screen|counter/i.test(n)), said);
    c.is("on a fresh page after the first press", await afterReload(t.at, TEXT, COUNTER), [NEW_TEXT, ""]);
    c.is("typed and still there", [words, counter], [NEW_TEXT, "12"]);
    c.ok("no orange dot although the number is unsaved", last(t).dot);
    c.ok("'Saved' was shown", !savedShown(t, seen));
    const again = t.sent.length, seen2 = t.seen.length;
    c.ok("the live question did not come at the second press", await press(t));
    await quiet(t);
    c.note(`second press sent [${list(t, again).join(", ")}], 'Saved' ${savedShown(t, seen2)}`);
    c.is("sent for the second press", list(t, again).filter(x => x.startsWith("Counter")), ["Counter number=12"]);
    c.ok("no 'Saved' after the second press", savedShown(t, seen2));
    c.is("after a reload", await afterReload(t.at, TEXT, COUNTER), [NEW_TEXT, "12"]);
    await p.context().close();
  }), T);

  it("row 7: all three changed, nothing typed meanwhile: one press stores all", () => run("7", async c => {
    const t = await openTab(await liveFunnel()), p = t.page;
    await change(t, TEXT, NEW_TEXT);
    await change(t, STAYS, "5");
    await change(t, COUNTER, "12");
    const seen = t.seen.length;
    c.ok("the live question did not come", await press(t));
    await quiet(t);
    c.note(`sent [${list(t, 0).join(", ")}], 'Saved' ${JSON.stringify(t.seen.slice(seen).find(s => s.saved)?.saved ?? "")}, dot ${last(t).dot}`);
    c.is("sent", list(t, 0).sort(), ["Counter number=12", "Stays for=5", `text=${NEW_TEXT}`]);
    c.is("what the page says", t.seen.slice(seen).find(s => s.saved)?.saved, "Saved.");
    c.ok("the orange dot stands after 'Saved.'", !last(t).dot);
    c.is("after a reload", await afterReload(t.at, TEXT, COUNTER, STAYS), [NEW_TEXT, "12", "5"]);
    await p.context().close();
  }), T);
});
