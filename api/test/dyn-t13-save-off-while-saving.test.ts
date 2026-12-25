// T13: Save is off while a save runs. What is typed meanwhile stays, is named as unsaved, and is stored only when the
// person presses Save again. Written from the page alone (tasks/T13-tester.md, X121), before any product code was read.
// A real browser on the real editor; a save is stored at once and its ANSWER is held back until the person has typed,
// pressed or left. Every case prints one line: row, place, what came.
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
let screens: { id: string; funnel: string; sections: string[] };
let theme: Obj;
const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
const go = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const SCREENS = 13, RULE = 12 /* the screen that also asks a free text */, QUIET = 10_000;
let nextScreen = 1; // the first screen of a funnel has no Back

/* ---------- what a person sees ---------- */

/** Every short text on the page that a person can see now, the editor's own words only (not the canvas, not the fields). */
const words = (page: Page): Promise<string[]> => page.evaluate(() => [...(globalThis as any).document.querySelectorAll("body *")]
  .filter((e: any) => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName)
    && [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
  .map((e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim()));
const UNSAVED = /unsaved changes/i, SAVED = /^saved\W*$/i, FAILED = /not saved|n.t be saved|could ?n.t|could not|can.?not|fail|error|went wrong|try again/i;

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
const sectionName = (p: Page) => p.locator("#lg-section-name");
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

async function stylingBox(): Promise<Place> {
  const { id: _id, ...rest } = theme, item = (await kit.send("POST", "/themes", { ...rest, name: `Theme ${++made}` }, { "X-Look-Version": "1" })).item as Obj;
  return {
    name: "custom styling box", first: ".a{color:red}", more: ".b{color:blue}",
    async open(t, reload) {
      await visit(t, `/admin/leadgen/themes?theme=${item.id}`, reload);
      await openStyling(t.page);
    },
    field: p => p.locator("[data-lg-custom-styling-text]"),
    save: p => p.locator("[data-lg-custom-styling-save]"),
    request: (m, path) => m === "PATCH" && path === `${API}/themes/${item.id}`,
    async yes() { /* a theme no funnel uses asks nothing */ },
    stored: async () => { const all = JSON.parse(await kit.env.CACHE.get("lg-funnel-themes")); return all[item.id]?.looks?.custom_styling ?? ""; },
  };
}
async function openStyling(p: Page) {
  const box = p.locator("[data-lg-custom-styling-text]:visible"), title = p.getByText("Advanced · Custom styling").first();
  await p.locator("[data-insp-screen=part-defaults]").click();
  await p.locator('[data-insp-tab-btn="Answers"]:visible').click();
  await title.waitFor();
  for (let i = 0; i < 10 && !await box.count(); i++) { await title.click(); await p.waitForTimeout(150); }
  await box.waitFor();
}

/* ---------- what a person does ---------- */

async function typeOn(p: Page, field: ReturnType<Page["locator"]>, more: string) {
  await field.click();
  await p.keyboard.press("End");
  await p.keyboard.type(more, { delay: 15 });
}
/** Presses Save as it is, off or not: the mouse on its middle, then Enter on it, and Enter in a one-line field. */
async function pressAnyway(p: Page, save: ReturnType<Page["locator"]>, field?: ReturnType<Page["locator"]>) {
  const at = await save.boundingBox();
  if (at) await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await p.waitForTimeout(150);
  if (await save.evaluate((e: any) => { e.focus(); return e.ownerDocument.activeElement === e; })) await p.keyboard.press("Enter");
  if (field && await field.evaluate((e: any) => e.tagName === "INPUT")) { await field.focus(); await p.keyboard.press("Enter"); }
  await p.waitForTimeout(150);
}
/** Types, presses Save, says yes; back when the save runs and its answer is held. */
async function startSave(t: Tab, at: Place, status = 200): Promise<Held> {
  await at.open(t);
  await typeOn(t.page, at.field(t.page), at.first);
  return running(t, at, status);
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
  console.log(`T13 row ${n} | ${place} | ${stop ? "STOPPED" : wrong.length ? "WRONG" : "RIGHT"} | ${came.join("; ")}${stop ? "; stopped: " + String((stop as Error).message ?? stop).split("\n").slice(0, 3).join(" ").slice(0, 300) : ""}`);
  if (stop) throw stop;
  expect(wrong).toEqual([]);
}
type Is = Parameters<Parameters<typeof row>[2]>[0];
const brief = (s: Sent[]) => s.map(x => `${x.method} ${x.path.replace(API, "").replace(/lg._\w+|thm_[\w-]+/g, "…")}`);

/** The answer is there and something is unsaved: the text stands, the page names it, Save is on; the next press stores it, also after a reload. */
async function restOfRow1(t: Tab, at: Place, is: Is, seen: Set<string>, field: ReturnType<Page["locator"]>, want: string, stored: () => Promise<string>) {
  const p = t.page, now = await words(p);
  const value = await field.count() ? await field.inputValue() : "(the field is gone)";
  is("the text stays", value === want, value);
  is("the page says 'Unsaved changes'", now.some(w => UNSAVED.test(w)), now.filter(w => /sav|chang/i.test(w)).join(" / "));
  is("it doesn't say 'Saved'", ![...seen, ...now].some(w => SAVED.test(w)));
  const on = await at.save(p).isEnabled();
  is("Save is on", on);
  is("not stored before the next press", await stored() !== want, await stored());
  if (on) {
    const before = t.sent.length;
    await at.save(p).click();
    await at.yes(t);
    for (let i = 0; i < 50 && await stored() !== want; i++) await p.waitForTimeout(100);
    is("the next press stores it", await stored() === want && t.sent.length > before, await stored());
    await p.waitForTimeout(500);
  }
}
async function afterReload(t: Tab, at: Place, is: Is, field: ReturnType<Page["locator"]>, want: string) {
  await at.open(t, true);
  is("it stands there after a reload", await field.inputValue() === want, await field.inputValue());
}

/* ---------- the cases ---------- */

describe.skipIf(!hasSqlite)("T13: Save is off while a save runs", () => {
  beforeAll(async () => {
    kit = await openKit();
    const q = await kit.quote("Screens", Array.from({ length: SCREENS }, (_, i) => ({ headline: `Screen ${i}`, parts: [text(`t${i}`, `Words ${i}`), ...(i === RULE ? [{ type: "FreeTextQuestion", question_id: "q_code", question_key: "code", internal_field: "code", answer_type: "string", required: true, props: { label: "Code" } }] : []), go(`n${i}`)] })));
    screens = q;
    await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    kit.live(q);
    // The first theme is made as a person makes it; the others are copies of it.
    const p = await kit.open(1280);
    await p.goto(`${EDITOR}/admin/leadgen/themes`);
    await p.locator("#tm-new-theme").click();
    await p.waitForURL(/theme=/);
    theme = (await kit.send("GET", "/themes/" + new URL(p.url()).searchParams.get("theme"))).item;
    await p.context().close();
  }, 120_000);
  afterAll(async () => { await kit?.close(); });

  const places: [string, () => Place | Promise<Place>][] = [["section editor", () => section()], ["funnel page", funnelPage], ["custom styling box", stylingBox]];

  for (const [name, make] of places) it(`row 1, ${name}, same field: typed on while the save runs`, () => row("1", `${name}, same field`, async is => {
    const at = await make(), t = await tab(), p = t.page, h = await startSave(t, at), was = await at.field(p).inputValue(), want = was + at.more;
    await typeOn(p, at.field(p), at.more);
    h.release();
    await restOfRow1(t, at, is, await watch(p, 2000), at.field(p), want, at.stored);
    await afterReload(t, at, is, at.field(p), want);
    await p.context().close();
  }), 90_000);

  it("row 1, section editor, another field: the section's name typed while its text is saved", () => row("1", "section editor, another field", async is => {
    const at = section(), t = await tab(), p = t.page, h = await startSave(t, at), saved = await at.field(p).inputValue(), want = await sectionName(p).inputValue() + at.more;
    await typeOn(p, sectionName(p), at.more);
    h.release();
    const nameNow = async () => (kit.database.prepare("SELECT section_name AS n FROM leadgen_sections WHERE public_id = ?").get(at.id) as Obj).n as string;
    await restOfRow1(t, at, is, await watch(p, 2000), sectionName(p), want, nameNow);
    await afterReload(t, at, is, sectionName(p), want);
    is("the first text is stored too", await at.stored() === saved, await at.stored());
    await p.context().close();
  }), 90_000);

  it("row 1, funnel page, another field: the name typed while a vertical is saved", () => row("1", "funnel page, another field", async is => {
    const at = await funnelPage(), t = await tab(), p = t.page;
    await at.open(t);
    await p.locator("button:visible").filter({ hasText: /^\s*auto\s*$/ }).click();
    const h = await running(t, at), want = await at.field(p).inputValue() + at.more;
    await typeOn(p, at.field(p), at.more);
    h.release();
    await restOfRow1(t, at, is, await watch(p, 2000), at.field(p), want, at.stored);
    await afterReload(t, at, is, at.field(p), want);
    const v = (kit.database.prepare("SELECT verticals_json AS v FROM leadgen_quotes WHERE public_id = ?").get(at.id) as Obj).v;
    is("the vertical is stored too", v === '["life"]', v);
    await p.context().close();
  }), 90_000);

  // Rows 2 and 5 wait ten seconds for something that must not come: all of them wait at the same time.
  type Said = Parameters<Is>[];
  let twice: Promise<PromiseSettledResult<Said>[]> | null = null;
  async function pressedAgain(at: Place, how: "Save" | "Save settings" | "frame", after: number): Promise<Said> {
    const said: Said = [], is: Is = (...a) => { said.push(a); };
    await new Promise(r => { setTimeout(r, after); }); // the made-up database takes one save at a time
    const t = await tab(), p = t.page;
    let h: Held;
    if (how === "frame") {
      await at.open(t);
      await screenSettings(p);
      await counter(p).fill("3");
      await p.keyboard.press("Tab");
      await pickText(p);
      await typeOn(p, at.field(p), at.first);
      h = t.hold((m, path) => m !== "GET" && /\/(flow|frame)$/.test(path));
      await at.save(p).click();
      await at.yes(t);
      await within(h.came, 15_000, "set-up: the frame's request was not sent");
      is("the section's own request is answered before", t.sent.some(s => at.request(s.method, s.path)), brief(t.sent));
    } else h = await startSave(t, at);
    is("Save is off as soon as the save runs", await at.save(p).isDisabled());
    const want = await at.field(p).inputValue() + at.more;
    await typeOn(p, at.field(p), at.more);
    const button = how === "Save settings" ? p.locator("button:visible").filter({ hasText: /^\s*Save settings\s*$/ }).first() : at.save(p);
    const there = await button.count() > 0;
    is(`${how === "frame" ? "Save" : how} is off with text typed on`, !there || await button.isDisabled(), there ? undefined : "not there");
    const before = t.sent.length;
    if (there) await pressAnyway(p, button, at.field(p));
    const asks = await question(p).count() > 0;
    is("the press opens no question", !asks);
    if (asks) await p.keyboard.press("Escape");
    is("the press sends nothing", t.sent.length === before, brief(t.sent.slice(before)));
    const mid = t.sent.length;
    h.release();
    const seen = await watch(p, QUIET);
    is("nothing goes by itself in 10 seconds after the answer", t.sent.length === mid, brief(t.sent.slice(mid)));
    await restOfRow1(t, at, is, seen, at.field(p), want, at.stored);
    await afterReload(t, at, is, at.field(p), want);
    if (how === "frame") { await screenSettings(p); is("the frame's setting is stored too", await counter(p).inputValue() === "3", await counter(p).inputValue()); }
    await p.context().close();
    return said;
  }
  const again: [string, string, () => Place | Promise<Place>, "Save" | "Save settings" | "frame"][] = [
    ["2", "section editor", section, "Save"], ["2", "funnel page", funnelPage, "Save"], ["2", "custom styling box", stylingBox, "Save"],
    ["2", "funnel page, its second button 'Save settings'", funnelPage, "Save settings"], ["5", "section editor, the frame's request still runs", section, "frame"]];
  again.forEach(([n, place, , how], i) => it(`row ${n}, ${place}: ${how === "frame" ? "Save" : how} pressed again before the answer`, () => row(n, place, async is => {
    twice ??= (async () => {
      const at: Place[] = [];
      for (const a of again) at.push(await a[2]());
      return Promise.allSettled(again.map((a, k) => pressedAgain(at[k]!, a[3], k * 1500)));
    })();
    const r = (await twice)[i]!;
    if (r.status === "rejected") throw r.reason;
    for (const s of r.value) is(...s);
  }), 150_000));

  for (const [name, make] of places) it(`row 3, ${name}: the save is answered with an error 500`, () => row("3", name, async is => {
    const at = await make(), t = await tab(), p = t.page, start = await at.stored(), h = await startSave(t, at, 500), want = await at.field(p).inputValue() + at.more;
    await typeOn(p, at.field(p), at.more);
    const old = new Set(await words(p));
    h.release();
    const seen = await watch(p, 2000), now = await words(p), fresh = now.filter(w => !old.has(w));
    is("all text stays", await at.field(p).inputValue() === want, await at.field(p).inputValue());
    is("the page says what failed", now.some(w => FAILED.test(w)), fresh.join(" / ") || "no new words");
    is("it doesn't say 'Saved'", ![...seen].some(w => SAVED.test(w)));
    is("nothing is stored", await at.stored() === start, await at.stored());
    const on = await at.save(p).isEnabled();
    is("Save is on", on);
    if (on) {
      await at.save(p).click();
      await at.yes(t);
      for (let i = 0; i < 50 && await at.stored() !== want; i++) await p.waitForTimeout(100);
      is("the next press stores all of it", await at.stored() === want, await at.stored());
    }
    await p.context().close();
  }), 90_000);

  it("row 4, section editor: a number half typed in 'Different here' while the answer comes", () => row("4", "section editor", async is => {
    const at = section(), t = await tab(), p = t.page, h = await startSave(t, at), before = t.sent.length;
    await pressAnyway(p, at.save(p));
    const asks = await question(p).count() > 0;
    is("Save pressed again asks and sends nothing", !asks && t.sent.length === before, asks ? "the live question again" : brief(t.sent.slice(before)));
    if (asks) await question(p).click(); // the person says yes to it
    await screenSettings(p);
    await counter(p).click();
    await p.keyboard.type("1");
    h.release();
    await p.waitForTimeout(4000);
    const half = t.sent.slice(before).filter(s => /"counter_number":\s*1\b/.test(s.body));
    is("the half number isn't sent", half.length === 0, brief(half));
    is("nothing goes by itself", t.sent.length === before, brief(t.sent.slice(before)));
    const look = await tab();
    await at.open(look);
    await screenSettings(look.page);
    is("the half number isn't stored", await counter(look.page).inputValue() === "", await counter(look.page).inputValue());
    await look.page.context().close();
    const open = await counter(p).count() > 0;
    is("the half number still stands in its field", open && await counter(p).inputValue() === "1", open ? await counter(p).inputValue() : "the field is gone");
    if (!open) await screenSettings(p);
    if (open) { await counter(p).focus(); await p.keyboard.press("End"); await p.keyboard.type("2"); } else await counter(p).fill("12");
    await p.keyboard.press("Tab");
    await p.waitForTimeout(500);
    is("finished and left: Save is on", await at.save(p).isEnabled());
    is("finished and left: the page says 'Unsaved changes'", (await words(p)).some(w => UNSAVED.test(w)));
    const last = t.sent.length;
    if (await at.save(p).isEnabled()) {
      await at.save(p).click();
      const came = await question(p).waitFor({ timeout: 4000 }).then(() => true, () => false);
      is("the next press asks the live question again", came);
      is("nothing is sent before the yes", t.sent.length === last, brief(t.sent.slice(last)));
      if (came) await question(p).click();
      await p.waitForTimeout(2500);
    }
    await at.open(t, true);
    await screenSettings(p);
    is("after the yes the whole number is stored", await counter(p).inputValue() === "12", await counter(p).inputValue());
    await p.context().close();
  }), 120_000);

  /** One press can store several records one after the other. Something half typed into a LATER record while the first one
   *  is on its way: not in this save, still there, named, Save on; finished, the next press stores it. */
  async function halfTyped(t: Tab, at: Place, is: Is, h: Held, field: ReturnType<Page["locator"]>, half: string, rest: string, later: () => Promise<string>) {
    const p = t.page, before = t.sent.length;
    await field.click();
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.type(half, { delay: 15 });
    is("nothing goes while the first request runs", t.sent.length === before, brief(t.sent.slice(before)));
    h.release();
    const seen = await watch(p, 3000), went = t.sent.slice(before), open = await field.count() > 0;
    is("nothing typed after the press is sent by this save", went.length === 0, went.map(s => brief([s])[0] + " " + s.body.slice(0, 160)));
    is("the half isn't stored", await later() !== half, await later());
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

  it("row 1a, section editor: a number of the page frame half typed while the section's request runs", () => row("1a", "section editor, then the frame's number", async is => {
    const at = section(), t = await tab();
    await at.open(t);
    await typeOn(t.page, at.field(t.page), at.first);
    const words1 = await at.field(t.page).inputValue(), h = await running(t, at);
    await screenSettings(t.page);
    const later = async () => {
      const last = t.sent.filter(s => /\/flow$/.test(s.path)).at(-1);
      const mine = ((last ? JSON.parse(last.body).screens : []) as Obj[]).find(x => x.section === at.id);
      return String(mine?.counter_number ?? "");
    };
    await halfTyped(t, at, is, h, counter(t.page), "1", "6", later);
    is("the text of the press is stored", await at.stored() === words1, await at.stored());
    const look = await tab();
    await at.open(look);
    await screenSettings(look.page);
    is("a new page shows the whole number", await counter(look.page).inputValue() === "16", await counter(look.page).inputValue());
    await look.page.context().close();
    await t.page.context().close();
  }), 90_000);

  it("row 1b, funnel page: a text of the layout half typed while the name's request runs", () => row("1b", "funnel page, then the layout's text", async is => {
    const at = await funnelPage(), t = await tab(), p = t.page;
    const label = p.locator('input[data-frame-key="back.label"]:visible');
    const openLayout = async () => { await p.locator("[data-tab=templates]").click(); await p.locator("[data-tplbox-pick=back]").click(); await label.waitFor(); };
    await at.open(t);
    await typeOn(p, at.field(p), at.first);
    const name = await at.field(p).inputValue(), h = await running(t, at);
    await openLayout();
    const later = async () => {
      const f = kit.database.prepare("SELECT f.frame_config_json AS f FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ?").get(at.id) as Obj;
      return String(JSON.parse(f.f ?? "{}").back?.label ?? "");
    };
    await halfTyped(t, at, is, h, label, "Go ba", "ck now", later);
    is("the name of the press is stored", await at.stored() === name, await at.stored());
    await at.open(t, true);
    await openLayout();
    is("it stands there after a reload", await label.inputValue() === "Go back now", await label.inputValue());
    await p.context().close();
  }), 90_000);

  it("row 2, section editor: a field that can't be read yet doesn't turn Save on while a save runs", () => row("2", "section editor, a half rule in a field", async is => {
    const at = section(RULE), t = await tab(), p = t.page, h = await startSave(t, at), before = t.sent.length, on: string[] = [];
    const look = async (when: string) => { await p.waitForTimeout(500); if (!await at.save(p).isDisabled()) on.push(when); };
    const code = p.locator("[data-outline-row=part]").filter({ hasText: /code/i }).first(), rule = p.locator('input[aria-label="Custom rule"]:visible');
    await code.click();
    await p.locator("button:visible").filter({ hasText: /^\s*Custom rule\s*$/ }).click();
    await rule.click();
    await p.keyboard.type("[A-Z");
    await look("half typed");
    await pickText(p);
    await look("another part picked");
    await code.click();
    await look("back on it");
    is("Save is off all the time", on.length === 0, on);
    await pressAnyway(p, at.save(p));
    is("the press sends nothing", t.sent.length === before, brief(t.sent.slice(before)));
    h.release();
    await watch(p, 2000);
    is("nothing goes by itself", t.sent.length === before, brief(t.sent.slice(before)));
    // What a half rule leaves after the answer is no part of this row: said, not judged.
    const stands = await rule.count() ? await rule.inputValue() : "(the field is gone)";
    is("(said only) after the answer", true, `rule ${stands}; Save ${await at.save(p).isEnabled() ? "on" : "off"}; ${(await words(p)).filter(w => /sav/i.test(w)).join(" / ")}`);
    await p.context().close();
  }), 90_000);

  /** Leaves twice, by the link to the list and by another address, and stays both times; what asked. */
  async function leave(t: Tab): Promise<string[]> {
    const p = t.page, came: string[] = [], url = p.url();
    t.stay.on = true;
    for (const [way, act] of [["link", () => p.locator("a:visible").filter({ hasText: "Sections" }).first().click({ timeout: 4000 })], ["address", () => p.goto(EDITOR + "/admin/leadgen/sections", { timeout: 4000 })]] as const) {
      const n = t.asked.length;
      await act().catch(() => {});
      await p.waitForTimeout(700);
      came.push(`${way}: ${t.asked.slice(n).join("+") || "nothing asked"}${p.url() === url ? "" : ", gone"}`);
      if (p.url() !== url) break;
    }
    t.stay.on = false;
    return came;
  }
  const askedBoth = (came: string[]) => came.length === 2 && came.every(c => /: beforeunload$/.test(c));

  it("row 6, section editor: leaving while the save runs", () => row("6", "section editor, while the save runs", async is => {
    const at = section(), t = await tab(), h = await startSave(t, at), quiet = await leave(t);
    is("nothing typed on: the browser asks first", askedBoth(quiet), quiet);
    if (t.page.url().includes(at.id)) {
      await typeOn(t.page, at.field(t.page), at.more);
      const typed = await leave(t);
      is("typed on: the browser asks first", askedBoth(typed), typed);
    }
    h.release();
    await t.page.context().close();
  }), 90_000);

  it("row 6, section editor: leaving with unsaved text after the save", () => row("6", "section editor, unsaved text after it", async is => {
    const at = section(), t = await tab(), h = await startSave(t, at), want = await at.field(t.page).inputValue() + at.more;
    await typeOn(t.page, at.field(t.page), at.more);
    h.release();
    await t.page.waitForTimeout(2000);
    const came = await leave(t);
    is("the browser asks first", askedBoth(came), came);
    const value = await at.field(t.page).inputValue({ timeout: 3000 }).catch(() => "(the field is gone)");
    is("stayed: the text is still there", value === want, value);
    await t.page.context().close();
  }), 90_000);

  it("row 6, section editor: leaving with nothing unsaved", () => row("6", "section editor, nothing unsaved", async is => {
    const at = section(), fresh = await tab();
    await at.open(fresh);
    const only = await leave(fresh);
    is("only looked at: no question, the page goes", only[0] === "link: nothing asked, gone", only);
    await fresh.page.context().close();
    const t = await tab(), h = await startSave(t, at);
    h.release();
    await t.page.waitForTimeout(3000);
    is("the save itself asked nothing", t.asked.length === 0, t.asked);
    is("after a finished save the page says 'Saved'", (await words(t.page)).some(w => SAVED.test(w)));
    await pickText(t.page); // a press of the person: a browser never asks on a page nobody touched
    const after = await leave(t);
    is("after a finished save: no question, the page goes", after[0] === "link: nothing asked, gone", after);
    await t.page.context().close();
  }), 90_000);
});
