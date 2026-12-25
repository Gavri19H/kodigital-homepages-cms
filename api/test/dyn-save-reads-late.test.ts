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

describe.skipIf(!hasSqlite)("a running save reads a later record late", () => {
  beforeAll(async () => {
    kit = await openKit();
    const q = await kit.quote("Screens", Array.from({ length: SCREENS }, (_, i) => ({ headline: `Screen ${i}`, parts: [text(`t${i}`, `Words ${i}`), ...(i === RULE ? [{ type: "FreeTextQuestion", question_id: "q_code", question_key: "code", internal_field: "code", answer_type: "string", required: true, props: { label: "Code" } }] : []), go(`n${i}`)] })));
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

  it("section editor: a number of the page frame half typed while the section's request runs", () => row("a", "section editor, then the frame's number", async is => {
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

  for (const left of [false, true]) it(`funnel page: a text of the layout ${left ? "finished and left" : "half typed"} while the name's request runs`, () => row(left ? "b2" : "b", `funnel page, then the layout's text${left ? ", finished and left" : ""}`, async is => {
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
    await halfTyped(t, at, is, h, label, left ? "Go back now" : "Go ba", left ? "" : "ck now", later, left);
    is("the name of the press is stored", await at.stored() === name, await at.stored());
    await p.waitForTimeout(1000);
    await p.reload(); // the page comes back on the tab it stood on
    await openLayout();
    is("it stands there after a reload", await label.inputValue() === "Go back now", await label.inputValue());
    await p.context().close();
  }), 90_000);

  // No row of T13, and no later record: the page's second button, there only on some versions (said when it isn't).
  it("funnel page: its second button 'Save settings' pressed during a save", () => row("c", "funnel page, second button 'Save settings'", async is => {
    const at = await funnelPage(), t = await tab(), p = t.page;
    await at.open(t);
    await typeOn(p, at.field(p), at.first);
    const h = await running(t, at);
    await typeOn(p, at.field(p), at.more);
    const want = await at.field(p).inputValue(), before = t.sent.length, button = p.locator("button:visible").filter({ hasText: /^\s*Save settings\s*$/ }).first();
    if (await button.count()) {
      is("the second button is off", await button.isDisabled());
      await pressAnyway(p, button, at.field(p));
    } else is("(said only) the second button is not there", true);
    is("the press sends nothing", t.sent.length === before, brief(t.sent.slice(before)));
    const mid = t.sent.length;
    h.release();
    await watch(p, 10_000);
    is("nothing goes by itself in 10 seconds after the answer", t.sent.length === mid, brief(t.sent.slice(mid)));
    is("the text stays and isn't stored", await at.field(p).inputValue() === want && await at.stored() !== want, [await at.field(p).inputValue(), await at.stored()]);
    is("Save is on", await at.save(p).isEnabled());
    await p.context().close();
  }), 90_000);
});
