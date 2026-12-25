// One press on Save stores several records, one after the other. Something half typed into a LATER record while the first one
// is on its way must not go with it. Written from the coordinator's line, beside T13 (its set-up is copied); red until built.
// a: the section editor (section, then the page frame's number); b: the funnel page (the name, then the layout's text).
// c is another matter, kept here because it is no row of T13: the funnel page's second button.
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
let screens: { id: string; funnel: string; sections: string[] };
const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
const go = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const SCREENS = 13, RULE = 12 /* the screen that also asks a free text */;
let nextScreen = 1; // the first screen of a funnel has no Back

/* ---------- what a person sees ---------- */

/** Every short text on the page that a person can see now, the editor's own words only (not the canvas, not the fields). */
const words = (page: Page): Promise<string[]> => page.evaluate(() => [...(globalThis as any).document.querySelectorAll("body *")]
  .filter((e: any) => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
    && [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
  .map((e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim()));
const UNSAVED = /unsaved changes/i, SAVED = /^saved\W*$/i;

/* ---------- one browser page with its own held answers ---------- */

interface Held { when: (method: string, path: string) => boolean; status: number; came: Promise<void>; arrive(): void; gate: Promise<void>; release(): void }
interface Sent { method: string; path: string; body: string }
interface Tab { page: Page; sent: Sent[]; asked: string[]; stay: { on: boolean }; hold(when: Held["when"], status?: number): Held }

/** A request that stores something, or that a press on Save sends on its way there. Drawing and checking don't count. */
const stores = (s: Sent) => s.method !== "GET" && (/\/looks\/plan/.test(s.path) ? /customStyling/.test(s.body) : !/preview|check-save|double-count|\/plan\b/.test(s.path));

async function tab(): Promise<Tab> {
  const page = await kit.open(1280, 1000), sent: Sent[] = [], asked: string[] = [], stay = { on: false }, held: Held[] = [];
  page.setDefaultTimeout(15_000);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { asked.push(d.type()); (stay.on ? d.dismiss() : d.accept()).catch(() => {}); });
  page.on("request", r => { const u = new URL(r.url()), s = { method: r.method(), path: u.pathname, body: r.postData() ?? "" }; if (stores(s)) sent.push(s); });
  await page.route("**/*", async (route: Route) => {
    const r = route.request(), u = new URL(r.url()), i = held.findIndex(h => h.when(r.method(), u.pathname));
    if (i < 0) return route.fallback();
    const [h] = held.splice(i, 1);
    // The answer is held, not the request: the server has stored it, only the page doesn't know yet.
    const res = h!.status === 200 ? await kit.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() })
      : Response.json({ error: "Internal Server Error" }, { status: h!.status }); // as the worker answers when it breaks
    const body = Buffer.from(await res.arrayBuffer());
    h!.arrive();
    await h!.gate;
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
  });
  return { page, sent, asked, stay, hold(when, status = 200) {
    let arrive!: () => void, release!: () => void;
    const h: Held = { when, status, came: new Promise<void>(r => { arrive = r; }), arrive: () => arrive(), gate: new Promise<void>(r => { release = r; }), release: () => release() };
    held.push(h);
    return h;
  } };
}
const within = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([p, new Promise<never>((_, no) => { setTimeout(() => no(new Error(what)), ms); })]);

/* ---------- the three places ---------- */

interface Place {
  name: string;
  /** Opens the page and stands before the field; also after a reload. */
  open(t: Tab, reload?: boolean): Promise<void>;
  field(p: Page): ReturnType<Page["locator"]>;
  save(p: Page): ReturnType<Page["locator"]>;
  /** The request whose answer is held. */
  request: Held["when"];
  /** A person's yes to the live question, where the place asks it. */
  yes(t: Tab): Promise<void>;
  first: string; more: string;
  stored(): Promise<string>;
}
async function visit(t: Tab, url: string, reload?: boolean) {
  if (!reload) return void await t.page.goto(EDITOR + url);
  // The section editor loads itself again after a finished save; a person's reload that falls into it is pressed again.
  for (let i = 0; ; i++) {
    try { return void await t.page.reload(); } catch (e) { if (i === 3) throw e; await t.page.waitForTimeout(1000); }
  }
}

const question = (p: Page) => p.locator("[data-insp-save-all]:visible");
/** A section of its own, on its own screen of the live funnel. */
function section(screen = nextScreen++): Place & { id: string } {
  const id = screens.sections[screen]!;
  return {
    id, name: "section editor", first: " and more", more: " typed on",
    async open(t, reload) {
      await visit(t, `/admin/leadgen/sections/${id}/edit?quote_id=${screens.id}&funnel=${screens.funnel}`, reload);
      await pickText(t.page);
    },
    field: p => p.locator('textarea[aria-label="Text"]:visible, [data-insp-entry="part-text"] textarea:visible').first(),
    save: p => p.locator("#lg-section-save"),
    request: (m, path) => m === "PATCH" && path === `${API}/sections/${id}`,
    async yes(t) { await question(t.page).click(); },
    stored: async () => kit.stored(id)[0]!.props.text,
  };
}
async function pickText(p: Page) {
  const row = p.locator("[data-outline-row=part]").filter({ hasText: /^\W*Text/ }).first(), box = p.locator('[data-insp-entry="part-text"] textarea:visible').first();
  await row.waitFor();
  for (let i = 0; i < 20 && !await box.count(); i++) { await row.click(); await p.waitForTimeout(150); } // a press can come before the editor listens
  await box.waitFor();
}
const counter = (p: Page) => p.locator('[aria-label="Counter number"]:visible');
/** Screen settings: what is different on this one screen of the funnel's frame. Opened with a press on Back in the drawing. */
async function screenSettings(p: Page) {
  for (let i = 0; i < 10 && !await counter(p).count(); i++) { await p.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-back]").first().click(); await p.waitForTimeout(300); }
  await counter(p).waitFor();
}

let made = 0;
async function funnelPage(): Promise<Place & { id: string }> {
  const name = `Funnel page ${++made}`;
  const field = (p: Page) => p.locator('input[aria-label="Name"]:visible');
  const quote = await kit.send("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life", "auto"], status: "active" }), id = String(quote.public_id);
  return {
    id, name: "funnel page", first: " and more", more: " typed on",
    async open(t, reload) {
      await visit(t, `/admin/leadgen/quotes/${id}/edit`, reload);
      for (let i = 0; i < 20 && !await field(t.page).count(); i++) { await t.page.locator('[data-insp-tab-btn="Name and activity"]:visible').first().click(); await t.page.waitForTimeout(150); }
    },
    field,
    save: p => p.locator("#lg-variant-save"),
    request: (m, path) => m === "PATCH" && path.endsWith(`/quotes/${id}/header`),
    async yes() { /* this page asks nothing */ },
    stored: async () => (kit.database.prepare("SELECT quote_name AS n FROM leadgen_quotes WHERE public_id = ?").get(id) as Obj).n,
  };
}

/* ---------- what a person does ---------- */

async function typeOn(p: Page, field: ReturnType<Page["locator"]>, more: string) {
  await field.click();
  await p.keyboard.press("End");
  await p.keyboard.type(more, { delay: 15 });
}
/** Presses a button as it is, off or not: the mouse on its middle, then Enter on it, and Enter in a one-line field. */
async function pressAnyway(p: Page, save: ReturnType<Page["locator"]>, field: ReturnType<Page["locator"]>) {
  const at = await save.boundingBox();
  if (at) await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await p.waitForTimeout(150);
  if (await save.evaluate((e: any) => { e.focus(); return e.ownerDocument.activeElement === e; })) await p.keyboard.press("Enter");
  await field.focus();
  await p.keyboard.press("Enter");
  await p.waitForTimeout(150);
}
async function running(t: Tab, at: Place, status = 200): Promise<Held> {
  const h = t.hold(at.request, status);
  await at.save(t.page).click();
  await at.yes(t);
  await within(h.came, 15_000, `set-up: ${at.name}: the save was not sent`);
  return h;
}
/** The words that stood on the page at any moment of these milliseconds. */
async function watch(p: Page, ms: number): Promise<Set<string>> {
  const all = new Set<string>(), end = Date.now() + ms;
  while (Date.now() < end) { for (const w of await words(p).catch(() => [])) all.add(w); await p.waitForTimeout(100); }
  return all;
}

/* ---------- a case and its line ---------- */

async function row(n: string, place: string, run: (is: (claim: string, ok: boolean, came?: unknown) => void) => Promise<void>) {
  const wrong: string[] = [], came: string[] = [];
  let stop: unknown;
  try {
    await run((claim, ok, seen) => { const line = claim + (seen === undefined ? "" : ` [${typeof seen === "string" ? seen : JSON.stringify(seen)}]`); came.push((ok ? "yes: " : "NO: ") + line); if (!ok) wrong.push(line); });
  } catch (e) { stop = e; }
  console.log(`reads late ${n} | ${place} | ${stop ? "STOPPED" : wrong.length ? "WRONG" : "RIGHT"} | ${came.join("; ")}${stop ? "; stopped: " + String((stop as Error).message ?? stop).split("\n").slice(0, 3).join(" ").slice(0, 300) : ""}`);
  if (stop) throw stop;
  expect(wrong).toEqual([]);
}
type Is = Parameters<Parameters<typeof row>[2]>[0];
const brief = (s: Sent[]) => s.map(x => `${x.method} ${x.path.replace(API, "").replace(/lg._\w+|thm_[\w-]+/g, "…")}`);

describe.skipIf(!hasSqlite)("press rows", () => {
  beforeAll(async () => {
    kit = await openKit();
    const q = await kit.quote("Screens", Array.from({ length: SCREENS }, (_, i) => ({ headline: `Screen ${i}`, parts: [text(`t${i}`, `Words ${i}`), ...(i === 11 ? [{ type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick", answer_type: "enum", required: true, props: { label: "Pick", auto_advance: false }, choices: [{ label: "One", value: "one", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }] }] : []), ...(i === RULE ? [{ type: "FreeTextQuestion", question_id: "q_code", question_key: "code", internal_field: "code", answer_type: "string", required: true, props: { label: "Code" } }] : []), go(`n${i}`)] })));
    screens = q;
    await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    kit.live(q);
  }, 120_000);
  afterAll(async () => { await kit?.close(); });

  /** One press can store several records one after the other. Something half typed into a LATER record while the first one
   *  is on its way: not in this save, still there, named, Save on; finished, the next press stores it. */
  async function halfTyped(t: Tab, at: Place, is: Is, h: Held, field: ReturnType<Page["locator"]>, half: string, rest: string, later: () => Promise<string>, left = false) {
    const p = t.page, before = t.sent.length;
    await field.click();
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.type(half, { delay: 15 });
    if (left) { await p.keyboard.press("Tab"); await p.waitForTimeout(300); is("the field is left", !await field.evaluate((e: any) => e.ownerDocument.activeElement === e)); }
    is("nothing goes while the first request runs", t.sent.length === before, brief(t.sent.slice(before)));
    h.release();
    const seen = await watch(p, 3000), went = t.sent.slice(before), open = await field.count() > 0;
    is("nothing typed after the press is sent by this save", went.length === 0, went.map(s => brief([s])[0] + " " + s.body.slice(0, 160)));
    is(left ? "the finished value isn't stored" : "the half isn't stored", await later() !== half, await later());
    const value = open ? await field.inputValue() : "(the field is gone)";
    is("it still stands in its field", value === half, value);
    const now = await words(p);
    is("the page says 'Unsaved changes'", now.some(w => UNSAVED.test(w)), now.filter(w => /sav|chang/i.test(w)).join(" / "));
    is("it doesn't say 'Saved'", ![...seen, ...now].some(w => SAVED.test(w)));
    is("Save is on", await at.save(p).isEnabled());
    if (!open) return;
    await field.focus();
    await p.keyboard.press("End");
    await p.keyboard.type(rest, { delay: 15 });
    if (!await at.save(p).isEnabled()) return is("finished: Save is on", false);
    await at.save(p).click();
    await at.yes(t);
    for (let i = 0; i < 50 && await later() !== half + rest; i++) await p.waitForTimeout(100);
    is("finished, the next press stores it", await later() === half + rest, await later());
  }


  const isFlow = (m: string, path: string) => m !== "GET" && /\/flow$/.test(path);
  const n = (t: Tab, id: string) => { const l = t.sent.filter(s => /\/flow$/.test(s.path)).at(-1); return String(((l ? JSON.parse(l.body).screens : []) as Obj[]).find(x => x.section === id)?.counter_number ?? ""); };
  const put = async (p: Page, f: ReturnType<Page["locator"]>, v: string) => { await f.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(v, { delay: 15 }); };
  const seenOf = async (p: Page) => (await words(p)).filter(w => /sav|chang|choose|could/i.test(w)).join(" / ");
  const start = async (at: Place & { id: string }, t: Tab, num?: string) => { await at.open(t); await typeOn(t.page, at.field(t.page), at.first); if (num) { await screenSettings(t.page); await put(t.page, counter(t.page), num); } };
  const again = async (t: Tab, at: Place) => { await at.save(t.page).click(); await at.yes(t); await t.page.waitForTimeout(3500); };
  const after = async (at: Place & { id: string }) => { const l = await tab(); await at.open(l); await screenSettings(l.page); const v = await counter(l.page).inputValue(); await l.page.context().close(); return v; };

  for (const [num, name] of [["12", "1 half over 12"], ["", "2 not changed before"]] as const) it(name, () => row(name, "", async is => {
    const at = section(), t = await tab(); await start(at, t, num || undefined);
    const h = await running(t, at); await screenSettings(t.page); await put(t.page, counter(t.page), "1"); h.release();
    const seen = await watch(t.page, 3500), flows = t.sent.filter(s => isFlow(s.method, s.path)).length;
    is("sent", n(t, at.id) === num && flows === (num ? 1 : 0), [n(t, at.id), flows]);
    is("field", await counter(t.page).inputValue() === "1"); is("no Saved", ![...seen].some(w => SAVED.test(w)));
    is("unsaved", (await words(t.page)).some(w => UNSAVED.test(w)), await seenOf(t.page));
    is("reload before", await after(at) === num, await after(at));
    await counter(t.page).focus(); await t.page.keyboard.press("End"); await t.page.keyboard.type("6"); await again(t, at);
    is("16", n(t, at.id) === "16", n(t, at.id)); is("reload 16", await after(at) === "16"); await t.page.context().close();
  }), 90_000);
  it("4", () => row("4", "", async is => {
    const at = section(), t = await tab(); await start(at, t, "10"); await again(t, at); is("10 stored", await after(at) === "10");
    const u = await tab(); await start(at, u, "12"); const h = await running(u, at); await put(u.page, counter(u.page), "10"); h.release(); const seen = await watch(u.page, 3500);
    is("12 stored", await after(at) === "12", await after(at)); is("10 stands", await counter(u.page).inputValue() === "10"); is("no Saved", ![...seen].some(w => SAVED.test(w)));
    is("unsaved", (await words(u.page)).some(w => UNSAVED.test(w)), await seenOf(u.page));
    await again(u, at); is("10 again", await after(at) === "10", await after(at));
  }), 90_000);
  for (const num of ["", "12"]) it.only("5" + num, () => row("5" + num, "", async is => {
    const at = section(), t = await tab(); await start(at, t, num || undefined); const want = await at.field(t.page).count() ? await at.field(t.page).inputValue() : "";
    const h = await running(t, at); await screenSettings(t.page);
    await t.page.locator('[data-insp-tab-btn="Flow"]:visible').first().click(); await t.page.waitForTimeout(300);
    const chip = t.page.locator("[data-insp-control]:visible button:visible").filter({ hasText: /chosen screen/i }).first();
    is("(said) chip", await chip.count() > 0, (await words(t.page)).slice(-70).join("|").slice(0, 900)); await chip.click({ timeout: 3000 }); h.release(); const seen = await watch(t.page, 4000);
    is("text", (await at.stored()).endsWith(" and more"), [await at.stored(), want]); is("no Saved", ![...seen].some(w => SAVED.test(w)));
    is("counter", n(t, at.id) === num, n(t, at.id)); is("says", /Choose a screen/i.test(await seenOf(t.page)), await seenOf(t.page)); console.log("reads late SAVE " + await at.save(t.page).isEnabled());
    const pick = t.page.locator('[data-insp-control="screen-settings/flow/back"] select:visible').first(); await pick.selectOption({ index: 1 }); await t.page.waitForTimeout(500);
    is("picked: Save on", await at.save(t.page).isEnabled()); await again(t, at); const l = t.sent.filter(s => /\/flow$/.test(s.path)).at(-1); is("stored", /"back":/.test(l?.body ?? ""), l?.body); is("counter kept", n(t, at.id) === num, n(t, at.id));
  }), 90_000);
  for (const typed of ["", "1"]) it("6" + typed, () => row("6" + typed, "", async is => {
    const at = section(), t = await tab(); await start(at, t, "12"); const g = t.hold(isFlow, 500), h = await running(t, at); h.release(); await within(g.came, 9000, "no flow");
    if (typed) await put(t.page, counter(t.page), typed); g.release(); await watch(t.page, 2000);
    is("named", /could not save/i.test(await seenOf(t.page)), await seenOf(t.page)); is("stands", await counter(t.page).inputValue() === (typed || "12"), await counter(t.page).inputValue());
    if (typed) { await counter(t.page).focus(); await t.page.keyboard.press("End"); await t.page.keyboard.type("6"); }
    await again(t, at); is("next press", await after(at) === (typed ? "16" : "12"), await after(at));
  }), 90_000);
  it.only("3 and 7", () => row("3 and 7", "", async is => {
    const at = section(11), t = await tab(), p = t.page; await start(at, t);
    const stays = p.locator('[data-insp-control="part-choice/action/message-after-an-answer/stays-for"] input:visible').first();
    const open = async (q: Page) => {
      const rows = q.locator("[data-outline-row=part]"), act = q.locator('[data-insp-tab-btn="Action"]:visible').first(), f = q.locator('[data-insp-control="part-choice/action/message-after-an-answer/stays-for"] input:visible');
      for (let i = 0; i < 24 && !await f.count(); i++) { await rows.nth(i % await rows.count()).click(); await q.waitForTimeout(300); if (await act.count()) { await act.click(); await q.evaluate(() => (globalThis as any).document.querySelectorAll("details").forEach((d: any) => { d.open = true; })); await q.waitForTimeout(300); } }
      if (!await f.count()) console.log("reads late ROWS " + (await rows.allInnerTexts()).join("|") + " :: " + (await words(q)).slice(-90).join("|").slice(0, 1300));
    };
    await open(p); is("(said) field", await stays.count() > 0, (await words(p)).slice(-60).join("|").slice(0, 900));
    await put(p, stays, "5"); const h = await running(t, at); await put(p, stays, "1"); h.release(); const seen = await watch(p, 4000);
    const mine = () => t.sent.filter(s => /theme/.test(s.path)).map(s => s.body.slice(0, 200));
    is("5 sent", mine().length === 1 && /"toast_seconds":5/.test(mine()[0]!), mine()); is("1 stands", await stays.inputValue() === "1", await stays.inputValue());
    is("no Saved", ![...seen].some(w => SAVED.test(w))); is("unsaved", (await words(p)).some(w => UNSAVED.test(w)), await seenOf(p));
    await stays.focus(); await p.keyboard.press("End"); await p.keyboard.type("0"); await at.save(p).click(); await at.yes(t); const fin = await watch(p, 6000);
    is("10", /"toast_seconds":10/.test(mine().at(-1)!), mine()); is("7: Saved", [...fin].some(w => SAVED.test(w)), await seenOf(p));
    await open(p); is("reload", await stays.inputValue() === "10", await stays.inputValue());
  }), 90_000);
  it("7", () => row("7", "", async is => {
    const at = section(), t = await tab(); await start(at, t, "12"); await at.save(t.page).click(); await at.yes(t); const fin = await watch(t.page, 6000);
    is("Saved", [...fin].some(w => SAVED.test(w))); is("12", await after(at) === "12"); is("text", (await at.stored()).endsWith(" and more"));
  }), 90_000);
});
