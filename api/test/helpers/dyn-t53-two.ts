// T53: two windows change the same message. Written from the page alone (tasks/T53-tester.md) and from what stands on the
// screens; no product code was read. Two browser windows over the real admin and visitor routes. What counts: what a window
// shows and says, what the store holds, a page opened afresh, a fresh private visit, and the list of requests with their times.
// The refusal's words are the builder's. Accepted: a sentence of four words or more that names another person, window or
// time AND a change, and that wasn't there before the press. "Stays unsaved": the choice still stands picked, the window
// doesn't say "Saved." and its Save can be pressed (funnel page: 'Save settings' stands there, as for every unsaved setting).
// First order: two windows of one browser. Second order: two browsers, as two people have them.
import type { Page, Route } from "playwright";
import { expect, it } from "vitest";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./t02-nothing-lost";
import { openPlace } from "./quote-tabs";

export type Kit = Awaited<ReturnType<typeof openKit>>;
export type Where = "section" | "funnel";
export interface Look { style: string; corners: string }
export const START: Look = { style: "Soft", corners: "Rounded" };
export interface Place { n: number; id: string; funnel: string; theme: string; section: string }
let made = 0;

export async function start(): Promise<Kit> {
  const kit = await openKit();
  kit.database.exec("PRAGMA foreign_keys = ON"); // as the real database has them
  return kit;
}

/** A live dynamic funnel with a saved theme it alone uses: Welcome on the shared first page, Question on its own next page. */
/** `stays` = Stays for on the saved theme, in seconds; `bare` = a saved theme without any part or motion setting;
 *  `own` = the look the theme has and message settings of the funnel's own. */
export async function place(kit: Kit, stays?: number, more: { bare?: boolean; style?: string; own?: Obj; values?: Obj } = {}): Promise<Place> {
  const n = ++made, name = `Message ${n}`;
  const theme = String((await kit.send("POST", "/themes", { name, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, { "X-Look-Version": "1" })).item.id);
  // What the Themes page sends for Style Soft and Corners Rounded.
  if (!more.bare) await kit.send("PATCH", `/themes/${theme}`, { dyn: { toast: { style: more.style ?? "soft", corner: "rounded" }, ...(stays && { popups: { toast_seconds: stays } }) } }, { "X-Look-Version": "1" });
  const line = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const screen = (what: string, components: Obj[]) => kit.send("POST", "/sections", { section_name: `${what} ${n}`, headline_text: `${what} ${n}`, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components } });
  const welcome = await screen("Welcome", [line("t_w", `Hello number ${n}.`), go("b_w")]);
  const question = await screen("Question", [line("t_q", `Question number ${n}.`), { type: "TwoButtonYesNo", question_id: "q_ok", question_key: "ok", internal_field: "ok", answer_type: "boolean", required: true,
    props: { label: "Is that right?", auto_advance: false, dyn: { after_answer: { then: "message_stay", messages: { true: { text: "Thanks" }, false: { text: "Thanks" } } } } } }, go("b_q")]);
  const q = await kit.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const f = q.funnels[0], id = String(q.public_id), funnel = String(f.public_id);
  const there = await kit.send("GET", `/quotes/${id}/shared-page`);
  await kit.send(there.shared_page ? "PUT" : "POST", `/quotes/${id}/shared-page`, { sections: [{ section_id: welcome.id }] });
  await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [{ name: "Question", slots: [{ kind: "fixed", section_id: question.public_id }] }] });
  const { token } = await kit.send("GET", `/dyn/looks-move/${funnel}/compare`);
  await kit.send("POST", `/dyn/looks-move/${funnel}`, { token });
  await kit.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: theme, ...(more.own && { dyn: { toast: more.own } }), ...more.values } });
  kit.live({ id });
  return { n, id, funnel, theme, section: String(question.public_id) };
}

/* ---------- what is stored ---------- */

const NAMES: Obj = { soft: "Soft", solid: "Solid", outline: "Outline", rounded: "Rounded", pill: "Pill", square: "Square" };
const look = (t: Obj | undefined): Partial<Look> => ({ ...(t?.style && { style: NAMES[t.style] ?? t.style }), ...(t?.corner && { corners: NAMES[t.corner] ?? t.corner }) });
export const themeLook = async (kit: Kit, at: Place) => look((await kit.send("GET", `/themes/${at.theme}`)).item?.dyn?.toast);
export const themeStays = async (kit: Kit, at: Place) => (await kit.send("GET", `/themes/${at.theme}`)).item?.dyn?.popups?.toast_seconds ?? null;
export const funnelOwn = async (kit: Kit, at: Place): Promise<Obj> => (await kit.send("GET", `/funnels/${at.funnel}/theme`)).own ?? {};
export const funnelLook = async (kit: Kit, at: Place) => look((await kit.send("GET", `/funnels/${at.funnel}/theme`)).own?.dyn?.toast);

/* ---------- a window ---------- */

/** Times from one clock: when the window sent it, when the server had stored it. */
interface Sent { method: string; path: string; body: string; status: number; left: number; stored: number }
interface Gate { came: Promise<void>; arrive(): void; open: Promise<void>; release(): void }
export interface Win { name: string; page: Page; at: Place; where: Where; sent: Sent[]; running: number; gates: Gate[]; slow: number; asked: string[] }
const stores = (method: string, path: string) => method !== "GET" && !/preview|check-save|double-count|\/plan\b|\/compare\b|\/ai\//.test(path);

const BOX = { section: { style: "message-after-an-answer/message-look", corners: "message-after-an-answer/corners" },
  funnel: { style: "short-messages/style", corners: "short-messages/corners" } } as const;
const control = (w: Win, k: keyof Look) => w.page.locator(`[data-insp-control$="${BOX[w.where][k]}"]:visible`).first(); // other parts keep hidden ones
const option = (w: Win, k: keyof Look, v: string) => control(w, k).locator(`[data-insp-option="${v}"]`);
const tap = (p: Page, sel: string, text?: RegExp) => p.locator(`${sel}:visible`).filter(text ? { hasText: text } : {}).first().click({ timeout: 2000 });

export async function openWindow(kit: Kit, at: Place, where: Where, name: string, beside?: Win, width = 1280): Promise<Win> {
  const page = beside ? await beside.page.context().newPage() : await kit.open(width, 1000);
  const w: Win = { name, page, at, where, sent: [], running: 0, gates: [], slow: 0, asked: [] };
  page.setDefaultTimeout(12_000);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { w.asked.push(d.message()); d.accept().catch(() => {}); });
  await page.route(u => u.pathname.startsWith(API), async (route: Route) => {
    const r = route.request(), u = new URL(r.url()), method = r.method();
    if (!stores(method, u.pathname)) {
      if (!w.slow || /preview/.test(u.pathname)) return route.fallback();
      w.running++; // a refusal may come from reading alone, so that answer waits as well
      await new Promise(done => setTimeout(done, w.slow));
      w.running--;
      return route.fallback();
    }
    const s: Sent = { method, path: u.pathname.slice(API.length), body: r.postData() ?? "", status: 0, left: performance.now(), stored: 0 };
    w.sent.push(s); w.running++;
    const g = w.gates.shift();
    if (g) { g.arrive(); await g.open; }
    const res = await kit.ask(u.pathname + u.search, { method, headers: await r.allHeaders(), body: r.postData() });
    s.status = res.status; s.stored = performance.now();
    const body = Buffer.from(await res.arrayBuffer());
    if (w.slow) await new Promise(done => setTimeout(done, w.slow)); // only the answer waits: the server is done
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    w.running--;
  });
  const q = `/admin/leadgen/quotes/${at.id}/edit?funnel=${at.funnel}`;
  await page.goto(EDITOR + (where === "funnel" ? q : `/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}`));
  await page.waitForTimeout(700);
  // A press can come before the page listens, so it is repeated until the setting stands there.
  for (let i = 0; i < 25 && !await control(w, "style").isVisible(); i++) {
    if (where === "funnel") {
      await openPlace(page, "templates", { timeout: 2000 }).catch(() => {});
      await tap(page, "[data-template-view=settings]").catch(() => {});
      await tap(page, "[data-insp-screen=part-defaults]").catch(() => {});
      await tap(page, '[data-insp-tab-btn="Short messages"]').catch(() => {});
    } else {
      await tap(page, '[data-outline-qid="q_ok"] [data-outline-row]').catch(() => {});
      await tap(page, '[data-insp-tab-btn="Content"]').catch(() => {});
      await page.waitForTimeout(250);
      if (!await control(w, "style").isVisible()) await tap(page, "summary", /^\s*Answer message\s*$/).catch(() => {});
    }
    await page.waitForTimeout(250);
  }
  await control(w, "style").waitFor();
  await page.waitForTimeout(500);
  return w;
}
export const close = async (...all: Win[]) => { for (const w of all) await w.page.context().close().catch(() => {}); };

/** Stays for in the section editor, a number a person can empty. */
const stays = (w: Win) => w.page.locator(`[data-insp-control$="${w.where === "section" ? "message-after-an-answer" : "short-messages"}/stays-for"]:visible input`).first();
export const staysFor = (w: Win) => stays(w).inputValue();
export async function type(w: Win, seconds: string) {
  await stays(w).click(); await w.page.keyboard.press("ControlOrMeta+a"); await w.page.keyboard.type(seconds); await w.page.keyboard.press("Tab");
  await w.page.waitForTimeout(250);
}
export async function empty(w: Win) {
  await stays(w).click(); await w.page.keyboard.press("ControlOrMeta+a"); await w.page.keyboard.press("Backspace"); await w.page.keyboard.press("Tab");
  await w.page.waitForTimeout(250);
  if (await staysFor(w)) throw new Error("set-up: Stays for isn't empty");
}
/** The choices as they stand picked in the window. */
export async function shows(w: Win): Promise<Look> {
  const one = async (k: keyof Look) => (await control(w, k).locator('[data-insp-option][aria-pressed="true"]').evaluateAll(all => all.map(e => e.getAttribute("data-insp-option")))).join("+") || "(none)";
  return { style: await one("style"), corners: await one("corners") };
}
export async function pick(w: Win, v: Partial<Look>) {
  for (const [k, name] of Object.entries(v) as Array<[keyof Look, string]>) {
    await option(w, k, name).click();
    await w.page.waitForTimeout(250);
    if ((await shows(w))[k] !== name) throw new Error(`set-up: ${w.name} doesn't show ${name} after picking it`);
  }
}

/* ---------- Save, and what the window says ---------- */

const READ = `[...document.querySelectorAll('body *')].filter(e => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
  && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
  .map(e => e.textContent.replace(/\\s+/g, ' ').trim())`;
const words = (w: Win) => (w.page.evaluate(READ) as Promise<string[]>).catch(() => [] as string[]); // the page may load anew
const elsewhere = (s: string) => s.length < 400 && s.split(" ").length >= 4 && !/save this for every funnel/i.test(s)
  && /some(body|one)|\belse\b|\banother\b|\bother\b|meanwhile|in the meantime|\bsince\b/i.test(s) && /chang|edit|updat|saved|newer|overw/i.test(s);
const outer = (all: string[]) => [...new Set(all)].filter((s, _, l) => !l.some(o => o !== s && o.includes(s)));
const top = (w: Win) => w.page.locator(w.where === "section" ? "#lg-section-save" : "#lg-variant-save");
const forAll = (w: Win) => w.page.locator("[data-insp-save-all]:visible").first();

export interface Said { saved: boolean; refused: string[]; fresh: string[] }
/** once; "spot" = a second press at once on the same spot; "again" = Save (and Save for all) pressed again while the answer is still out. */
const SLOW = process.env.GITHUB_ACTIONS === "true" ? 3 : 1; // run 52466723824: the page's answer came after 2 s there
export type How = "once" | "spot" | "again";
/** Presses Save as an operator does. `settle` waits until nothing runs and nothing changes any more. */
export async function press(w: Win, how: How = "once") {
  const before = new Set(await words(w)), asked = w.asked.length, seen = new Set<string>(), from = Date.now();
  const last = async () => {
    await top(w).click();
    if (w.where === "section") { await forAll(w).waitFor({ timeout: 6000 }); }
  };
  await last();
  let second = "";
  if (how !== "once") w.slow = 1000;
  const button = w.where === "section" ? forAll(w) : top(w);
  const box = await button.boundingBox();
  if (w.where === "section") await forAll(w).click();
  if (how === "spot") {
    await w.page.waitForTimeout(80);
    second = (await words(w)).some(s => !before.has(s) && elsewhere(s)) ? "the refusal stood there already" : "the same spot";
    await w.page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  } else if (how === "again") {
    await w.page.waitForTimeout(500);
    const early = (await words(w)).some(s => !before.has(s) && elsewhere(s));
    const b = await top(w).boundingBox();
    // By the mouse, as a hand does it: Playwright's click would wait until a switched-off Save is on again.
    if (b) await w.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    const again = w.where === "section" && await forAll(w).waitFor({ timeout: 700 }).then(() => forAll(w).click({ timeout: 1500 })).then(() => true, () => false);
    second = early ? "the refusal stood there already" : w.where === "funnel" ? "Save again" : again ? "Save and Save for all again" : "Save again, no question came";
  }
  async function settle(): Promise<Said> {
    const start = Date.now();
    let now = await words(w);
    for (let was = "", since = start; Date.now() < start + 20_000 * SLOW && (Date.now() - from < 2000 * SLOW || Date.now() - start < 800 * SLOW || Date.now() - since < 1200 * SLOW || w.running > 0);) {
      await w.page.waitForTimeout(100);
      now = await words(w);
      for (const s of now) if (!before.has(s)) seen.add(s);
      const key = `${w.running}|${w.sent.length}|${now.join("|")}`;
      if (key !== was) { was = key; since = Date.now(); }
    }
    w.slow = 0;
    const all = [...seen, ...w.asked.slice(asked)];
    return { saved: [...now, ...seen].some(s => /^saved\W*$/i.test(s)), refused: outer(all.filter(elsewhere)), fresh: outer(all).filter(s => s.length < 300 && !/save this for every funnel/i.test(s)) };
  }
  return { second, settle };
}
export const save = async (w: Win, how: How = "once") => { const p = await press(w, how); return { second: p.second, ...await p.settle() }; };

/** Holds the window's next request that stores something, before the server receives it. */
export function hold(w: Win) {
  let arrive!: () => void, release!: () => void;
  const g: Gate = { came: new Promise(r => { arrive = r; }), arrive: () => arrive(), open: new Promise(r => { release = r; }), release: () => release() };
  w.gates.push(g);
  return { release: g.release, came: () => Promise.race([g.came, new Promise<never>((_, no) => setTimeout(() => no(new Error(`set-up: ${w.name}'s save never left`)), 15_000))]) };
}
export const unsaved = async (w: Win) => w.where === "section" ? top(w).isEnabled() : await w.page.locator("[data-insp-host-save]:visible").first().isEnabled({ timeout: 800 }).catch(() => false);

/* ---------- the visitor ---------- */

/** Thanks as a fresh private visit shows it after Yes. */
export async function thanks(kit: Kit, at: Place) {
  const p = await kit.open(390, 844);
  try {
    await p.goto(`${VISITOR}/lg`);
    await p.getByText(`Hello number ${at.n}.`).waitFor();
    for (let i = 0; i < 8 && !await p.getByText(`Question number ${at.n}.`).isVisible(); i++) { await p.locator("[data-lg-continue]:visible").first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(500); }
    await p.locator("[data-lg-choice]:visible").filter({ hasText: /^\s*Yes\s*$/ }).click();
    const box = p.locator("[data-l2-toast]:visible").filter({ hasText: "Thanks" }).first();
    await box.waitFor();
    await p.waitForTimeout(600);
    return await box.evaluate((e: any) => { const s = (globalThis as Obj).getComputedStyle(e); return { fill: String(s.backgroundColor), radius: parseFloat(s.borderTopLeftRadius), line: s.borderTopStyle === "none" ? 0 : parseFloat(s.borderTopWidth) }; });
  } finally { await p.context().close(); }
}
/** The brand colour fills a solid message; a square corner is at most 4 px round, a pill at least 20. */
export function drawn(t: { fill: string; radius: number; line: number }): Look {
  return { style: t.fill === "rgb(27, 58, 92)" ? "Solid" : t.line > 0 ? "Outline" : "Soft", corners: t.radius <= 4 ? "Square" : t.radius >= 20 ? "Pill" : "Rounded" };
}

/* ---------- a case and its line ---------- */

export interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void }
export const row = (name: string, body: (c: Case) => Promise<void>) => it(`row ${name}`, async () => {
  const bad: string[] = [], notes: string[] = [];
  const c: Case = { note: s => { notes.push(s); },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, got) { if (!right) bad.push(`${what}${got === undefined ? "" : ` (${JSON.stringify(got)})`}`); } };
  try { await body(c); } catch (e) { bad.push(`stopped: ${String((e as Error).message).split("\n")[0]}`); }
  console.log(`T53 row ${name} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  expect(bad).toEqual([]);
}, 150_000);

/* ---------- the rows' common steps ---------- */

export function rows(where: Where, kit: () => Kit) {
  const target = (at: Place) => where === "section" ? `/themes/${at.theme}` : `/funnels/${at.funnel}/theme`;
  /** Both windows stand open, with the start in both fields, before anything is saved. */
  async function two(c: Case, sameBrowser: boolean, seconds?: number) {
    const at = await place(kit(), seconds), a = await openWindow(kit(), at, where, "A"), b = await openWindow(kit(), at, where, "B", sameBrowser ? a : undefined);
    c.is("set-up: A shows", await shows(a), START);
    c.is("set-up: B shows", await shows(b), START);
    c.is("set-up: the funnel's own settings", await funnelLook(kit(), at), {});
    return { at, a, b };
  }
  /** Store, saved theme, a window opened afresh, the visitor's page. */
  async function stands(c: Case, at: Place, want: Look) {
    const own = await funnelLook(kit(), at), theme = await themeLook(kit(), at);
    if (where === "section") { c.is("the saved theme holds", theme, want); c.is("the funnel's own settings hold", own, {}); }
    else { c.is("the funnel holds", { ...START, ...own }, want); c.is("the saved theme holds", theme, START); }
    const w = await openWindow(kit(), at, where, "afresh");
    c.is("after a reload the page shows", await shows(w), want);
    await close(w);
    const t = await thanks(kit(), at);
    c.is(`Thanks is drawn (${JSON.stringify(t)})`, drawn(t), want);
  }
  function requests(c: Case, at: Place, ...all: Win[]) {
    const zero = Math.min(...all.flatMap(w => w.sent.map(s => s.left)));
    for (const w of all) {
      c.note(`${w.name} sent [${w.sent.map(s => `${s.method} ${s.path.split("/")[1]} ${s.status} ${Math.round(s.left - zero)}-${Math.round(s.stored - zero)}ms`).join(", ")}]`);
      c.is(`${w.name}'s requests that store something elsewhere`, w.sent.filter(s => s.path !== target(at)).map(s => `${s.method} ${s.path}`), []);
    }
  }
  function took(c: Case, w: Win, s: Said) {
    c.ok(`${w.name} doesn't say 'Saved.'`, s.saved, s.fresh);
    c.is(`${w.name} is refused`, s.refused, []);
  }
  async function refused(c: Case, w: Win, s: Said, choice: Partial<Look>) {
    c.note(`${w.name} says ${JSON.stringify(s.fresh)}`);
    c.ok(`${w.name} doesn't say that somebody else changed it`, s.refused.length > 0, s.fresh);
    c.ok(`${w.name} says 'Saved.'`, !s.saved);
    const now = await shows(w);
    for (const [k, v] of Object.entries(choice)) c.is(`${w.name}'s own choice of ${k} in its window`, now[k as keyof Look], v);
    c.ok(`${w.name}'s choice doesn't stand as unsaved`, await unsaved(w));
  }
  /** One saves and is done, then the other: both are kept. */
  async function bothKept(c: Case, o: { first: Partial<Look>; second: Partial<Look>; sameBrowser: boolean; held?: boolean; swap?: boolean }) {
    const { at, a, b } = await two(c, o.sameBrowser), [x, y] = o.swap ? [b, a] : [a, b];
    await pick(x, o.first); await pick(y, o.second);
    if (o.held) {
      const h = hold(y), p = await press(y);
      await h.came();
      took(c, x, await save(x));
      c.ok("set-up: the held save had reached the server too early", y.sent.every(s => !s.stored) && x.sent.some(s => s.stored > 0));
      h.release();
      took(c, y, await p.settle());
    } else { took(c, x, await save(x)); took(c, y, await save(y)); }
    const after = await shows(y), all = { ...START, ...o.first, ...o.second };
    c.note(`then ${y.name} shows ${JSON.stringify(after)}${JSON.stringify(after) === JSON.stringify(all) ? "" : ", AN OLD VALUE of the first window's setting"}`);
    requests(c, at, x, y);
    await stands(c, at, { ...START, ...o.first, ...o.second });
    await close(a, b);
  }
  /** The first choice stays, the second window is refused. */
  async function firstStays(c: Case, o: { first: Partial<Look>; second: Partial<Look>; sameBrowser: boolean; held?: boolean; swap?: boolean; how?: How; again?: boolean }) {
    const { at, a, b } = await two(c, o.sameBrowser), [x, y] = o.swap ? [b, a] : [a, b];
    await pick(x, o.first); await pick(y, o.second);
    let s: Said;
    if (o.held) {
      const h = hold(y), p = await press(y);
      await h.came();
      took(c, x, await save(x));
      c.ok("set-up: the held save had reached the server too early", y.sent.every(r => !r.stored) && x.sent.some(r => r.stored > 0));
      h.release();
      s = await p.settle();
    } else {
      took(c, x, await save(x));
      const got = await save(y, o.how);
      if (got.second) { c.note(`second press: ${got.second}`); c.ok("set-up: the second press came too late", !/already/.test(got.second)); }
      s = got;
    }
    await refused(c, y, s, o.second);
    if (o.again) {
      c.is("before the new press the store holds", where === "section" ? await themeLook(kit(), at) : { ...START, ...await funnelLook(kit(), at) }, { ...START, ...o.first });
      await y.page.waitForTimeout(1500); // the time to read it
      took(c, y, await save(y));
    }
    requests(c, at, x, y);
    await stands(c, at, { ...START, ...o.first, ...(o.again && o.second) });
    await close(a, b);
  }
  return { two, stands, refused, requests, took, bothKept, firstStays };
}

/** The start as the Themes page itself shows it. */
export async function themesPage(kit: Kit, at: Place): Promise<Look> {
  const page = await kit.open(1280, 1000), w = { page, where: "funnel" } as Win;
  try {
    await page.goto(`${EDITOR}/admin/leadgen/themes?theme=${at.theme}&funnel=${at.funnel}`);
    for (let i = 0; i < 25 && !await control(w, "style").isVisible(); i++) {
      await tap(page, "[data-insp-screen=part-defaults]").catch(() => {});
      await tap(page, '[data-insp-tab-btn="Short messages"]').catch(() => {});
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(500);
    return await shows(w);
  } finally { await page.context().close(); }
}
