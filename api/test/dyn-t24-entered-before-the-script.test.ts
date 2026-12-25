// T24.1 (contract X129, X109 (32)): what a visitor enters before the page's main script runs is the answer: a press on
// Continue goes by it, nothing typed is wiped, and an untouched field gives no answer. Written blind, from the page's table.
// The served page in a real browser, 390 wide, real key presses and taps; the main script is held back in the browser's own
// route until the case lets it through ("arrives"). Every row on the older engine and on the newer one.
// Rows 1, 3 and 5 twice: the field still has the cursor when the script arrives, or the visitor has already left it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../src/admin/router";
import { startRig, type Rig } from "./helpers/dyn-t11-rig";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
type Engine = "older" | "newer";
const ENGINES: Engine[] = ["older", "newer"];
const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CASE_MS = 90_000;
/** What screen 2 shows by itself: no sentence to the visitor. */
const SCREEN_2 = ["SCREEN 2", "Back", "Continue"];

/** Row 7, written down at c80f53eb1. A slider that starts between two steps holds the visitor there, touched or not. */
const HELD_THERE = { screen: 1, sentences: ["Nearest valid values: 40 and 50."], stored: {}, events: ["answer_default_applied slider 45 default_applied", "quote_view", "section_view", "continue_click", "validation_error slider step"] };
const GOES_ON = { screen: 2, sentences: [], stored: { slider: "50 default_applied" }, events: ["answer_default_applied slider 50 default_applied", "quote_view", "section_view", "continue_click", "section_continue", "section_view"] };

const question = (type: string, key: string, answer_type: string, required: boolean, props: Obj = {}, more: Obj = {}) =>
  ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required, props: { label: "Your " + key, ...props }, ...more });
const CHOICES = [["Harbor view", "kestrel"], ["Meadow view", "bramble"], ["Hilltop view", "juniper"]].map(([label, value]) => ({ label, value, analytics_id: value }));
const zip = (must: boolean) => question("ZIPInputQuestion", "zip", "string", must);
const list = (must: boolean) => question("DropdownQuestion", "list", "enum", must, { placeholder: "Choose" }, { choices: CHOICES });
const phone = (must: boolean) => question("PhoneInputQuestion", "phone", "string", must, { phone_format: { mask: { pattern: "(3) 3-4" } } });
const slider = (start: number) => question("NumberRangeQuestion", "slider", "number", false, { min: 0, max: 100, step: 10, default: start });
const FIRST = {
  zip: [zip(true)], list: [list(true)], phone: [phone(true)],
  "all four": [zip(false), list(false), slider(45), phone(false)], "all four, slider on a step": [zip(false), list(false), slider(50), phone(false)],
  other: [question("ButtonAnswerGroup", "car", "enum", true, { auto_advance: true, other: { enabled: true, label: "Other", choices: [["Motorcycle", "motorcycle"], ["Tractor", "tractor"]].map(([label, value]) => ({ label, value, analytics_id: value })) } }, { choices: [["Sedan", "sedan"], ["Truck", "truck"]].map(([label, value]) => ({ label, value, analytics_id: value })) })],
  "from to": [question("NumberRangeQuestion", "amt", "object", false, { min: 0, max: 50000, step: 10000, slider_type: "from_to" })],
  town: [question("ZIPInputQuestion", "zip", "string", true, { maps: { enabled: true, jobs: { validate: true, autocomplete: true }, fills: { city: "town" } } }), question("FreeTextQuestion", "town", "string", false)],
  amount: [question("CurrencyInputQuestion", "sum", "currency", false, { default: 1500 })]
};
type First = keyof typeof FIRST;

let rig: Rig, browser: Browser, made = 0;
const funnels: Record<string, Promise<string>> = {};

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
  await Promise.all(promises);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 700)}`);
  return text ? JSON.parse(text) : {};
}

async function make(engine: Engine, first: First): Promise<string> {
  const slug = `t24-${++made}`;
  const screen = (no: number, components: Obj[], button = true) => api("POST", "/sections", {
    section_name: `${slug} screen ${no}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Screen " + no, continue_mode: button ? "button" : "auto_advance",
    content_json: { components: [...components, ...(button ? [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }] : [])] }
  });
  const one = await screen(1, FIRST[first], first !== "other");
  const two = await screen(2, [question("FreeTextQuestion", "two", "string", true, { label: "SCREEN 2" })]);
  const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
  const f = q.funnels[0];
  await api("PUT", "/variants/" + f.variants[0].public_id, { sections: [{ section_id: two.id, position: 0 }] });
  await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: one.id }] });
  // The town fills itself by the ZIP where the funnel shows earlier answers (its setting, newer engine only).
  if (first === "town") await api("PATCH", "/funnels/" + f.public_id, { show_prior_answers: true });
  if (engine === "older") await markOlderEngine(rig.bindings.DB, f.public_id);
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  return slug;
}

/** Runs in the page: at every painted frame the words a person sees, told when they change; also the browser's own sentence at a refused form, and every tap that lands on Continue. */
const WATCH = `(() => {
  let was = "";
  const look = () => {
    requestAnimationFrame(look);
    if (!document.body) return;
    const words = [], walk = document.createTreeWalker(document.body, 4);
    while (walk.nextNode()) {
      const text = walk.currentNode.data.trim(), el = walk.currentNode.parentElement;
      if (!text || /SCRIPT|STYLE|TEMPLATE|OPTION|NOSCRIPT/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) words.push(text);
    }
    const now = JSON.stringify(words);
    if (now !== was) { was = now; window.t24Saw("frame", now); }
  };
  requestAnimationFrame(look);
  addEventListener("invalid", (e) => window.t24Saw("browser", e.target.validationMessage), true);
  addEventListener("click", (e) => { if (e.isTrusted && /Continue/.test(e.target.closest?.("button, a")?.textContent ?? "")) window.t24Saw("tap", "Continue"); }, true);
})()`;

interface Came { screen: number; screens: number[]; sentences: string[]; stored: Record<string, string>; events: string[]; all: Obj[]; values: Record<string, string>; loads: number }
class Visit {
  frames: string[][] = [];
  native: string[] = [];
  taps = 0;
  loads = 0;
  all: Obj[] = [];
  errors: string[] = [];
  asked = 0;
  posts: string[] = [];
  private lastTrack = Date.now();
  private known: string[] = [];
  private hold: boolean;
  private open!: () => void;
  private gate!: Promise<void>;
  constructor(readonly page: Page, readonly engine: Engine, hold: boolean) { this.hold = hold; this.shut(); }
  private shut() { this.gate = new Promise((done) => { this.open = done; }); }

  static async start(engine: Engine, first: First, hold = true): Promise<Visit> {
    const slug = await (funnels[engine + first] ??= make(engine, first));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA, hasTouch: true, isMobile: true });
    const page = await ctx.newPage(), v = new Visit(page, engine, hold);
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => v.errors.push(String(e)));
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) v.loads++; });
    page.on("request", (r) => {
      if (r.method() === "POST" && !/\/lg\/track$/.test(r.url())) v.posts.push(new URL(r.url()).pathname);
      if (new URL(r.url()).pathname !== "/lg/track") return;
      v.lastTrack = Date.now();
      try { v.all.push(...JSON.parse(r.postData() ?? "{}").events); } catch { v.errors.push("a /lg/track nobody can read"); }
    });
    await ctx.exposeFunction("t24Saw", (what: string, words: string) => { if (what === "frame") v.frames.push(JSON.parse(words)); else if (what === "tap") v.taps++; else v.native.push("the browser: " + words); });
    await ctx.addInitScript(WATCH);
    await page.route("**/lg/runtime/**", async (route) => {
      if (MAIN[engine].test(new URL(route.request().url()).pathname)) { v.asked++; if (v.hold) await v.gate; }
      await route.fallback();
    });
    // The stand-in for the ZIP's town.
    await page.route("**/lg/dyn/l1/zip-town**", (route) => route.fulfill({ json: { city: "New York", state: "NY" } }));
    const answer = await page.goto(`${rig.origin}/lg/${slug}`, { waitUntil: "commit" });
    if (answer?.status() !== 200) throw new Error("visitor page: " + answer?.status());
    await v.standsThere(first);
    if (!hold) await v.started();
    return v;
  }
  /** The first screen is on the page: its field can be seen and its words are the page's own. While the script is held it has done nothing. */
  async standsThere(first: First) {
    await this.page.locator(first === "list" ? "select:visible" : first === "other" ? "button:visible" : "input:visible").first().waitFor();
    await this.until("the main script's request", () => this.asked > 0);
    await this.page.waitForTimeout(250);
    this.known = [...new Set([...this.known, ...this.frames.at(-1) ?? []])];
    expect(this.known, "set-up: screen 1 is what stands there").toContain(first === "other" ? "Other" : "Continue");
    expect(this.known, "set-up: screen 1 is what stands there").not.toContain("SCREEN 2");
  }
  async until(what: string, done: () => boolean | Promise<boolean>, ms = 10_000) {
    const end = Date.now() + ms;
    while (!await done()) { if (Date.now() > end) throw new Error(`set-up: ${what} did not come ${this.errors.join(" ")}`); await this.page.waitForTimeout(25); }
  }
  box = (field: string) => this.page.locator(`[data-lg-field="${field}"]:is(input, select), [data-lg-field="${field}"] :is(input, select)`).first();
  value = (field: string) => this.box(field).inputValue();
  async types(field: string, keys: string) { await this.box(field).tap(); await this.page.keyboard.type(keys, { delay: 25 }); }
  /** A tap on the page's empty margin, as a visitor closes the keyboard. */
  async leaves() { await this.page.touchscreen.tap(4, 840); await this.until("the field left", () => this.page.evaluate(() => !/INPUT|SELECT/.test((globalThis as any).document.activeElement?.tagName ?? ""))); }
  async continues() {
    const b = this.page.locator("button:visible, a:visible").filter({ hasText: /^\s*Continue\s*$/ }).first(), before = this.taps;
    await b.scrollIntoViewIfNeeded();
    const r = (await b.boundingBox())!;
    await this.page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await this.until("a tap that lands on Continue", () => this.taps === before + 1);
  }
  stored = (): Promise<Record<string, string>> => this.page.evaluate(() => {
    const out: Record<string, string> = {}, kept = (globalThis as any).sessionStorage;
    for (const key of Object.keys(kept)) { try { for (const [name, a] of Object.entries<any>(JSON.parse(kept[key]).answers ?? {})) out[name] = `${a.value} ${a.answer_source}`; } catch { /* not the answers */ } }
    return out;
  });
  /** Nothing of the script has run yet. */
  async stillHeld() {
    expect(this.asked, "set-up: the main script was asked for and is held").toBeGreaterThan(0);
    expect(this.all.map((e) => e.event_type), "set-up: the script told nothing yet").toEqual([]);
  }
  async started() { await this.until("the script's first word", () => this.all.some((e) => e.event_type === "section_view")); await this.page.waitForTimeout(300); }
  async arrives() { await this.stillHeld(); this.open(); await this.started(); }
  /** A new load of the page, the script held again; what came before stays in `before`. */
  reloadsHeld = (first: First = "zip") => this.comesHeld(first, async () => { await this.page.reload({ waitUntil: "commit" }); });
  /** Away and Back without the page cache (the test browser has none): the browser loads the page anew and puts its fields back. */
  async returnsHeld(first: First) { await this.quiet(); await this.page.goto("about:blank"); return this.comesHeld(first, async () => { await this.page.goBack({ waitUntil: "commit" }); }); }
  private async comesHeld(first: First, how: () => Promise<void>): Promise<Obj[]> {
    await this.quiet();
    const before = this.all; this.all = []; this.asked = 0; this.hold = true; this.shut(); this.frames = []; this.posts = [];
    await how();
    await this.standsThere(first);
    this.all = this.all.filter((e) => { const late = Object.is(e.page_view_id, before[0]?.page_view_id); if (late) before.push(e); return !late; });
    return before;
  }
  async quiet() { const from = Date.now(); while (Date.now() - from < 10_000 && (Date.now() - from < 900 || Date.now() - this.lastTrack < 1200)) await this.page.waitForTimeout(50); }
  screens(): number[] { const out: number[] = []; for (const f of this.frames) { const s = f.includes("SCREEN 2") ? 2 : 1; if (f.length && out.at(-1) !== s) out.push(s); } return out; }
  sentences(): string[] { return [...new Set([...this.native, ...this.frames.flat().filter((w) => !this.known.includes(w) && !SCREEN_2.includes(w) && !/^[\d,.$ ]+$/.test(w))])]; }
  /** How often a sentence came up, and how many of it stood there at once. */
  cameUp(sentence: string) {
    const each = this.frames.map((f) => f.filter((w) => w === sentence).length);
    return { times: each.filter((n, i) => n > 0 && !(each[i - 1]! > 0)).length, atOnce: Math.max(0, ...each) };
  }
  /** What came of it all; `goesTo` is only how long to wait, never a judgement. */
  async came(goesTo: number, fields: string[]): Promise<Came> {
    const end = Date.now() + 5000;
    while (this.screens().at(-1) !== goesTo && Date.now() < end) await this.page.waitForTimeout(25);
    await this.quiet();
    const values: Record<string, string> = {};
    for (const f of fields) values[f] = await this.value(f);
    const events = this.all.map((e) => [e.event_type, e.internal_field, e.answer_value_normalized, e.answer_source ?? e.validation_error_type].filter((x) => x !== undefined && x !== "").join(" "));
    return { screen: this.screens().at(-1)!, screens: this.screens(), sentences: this.sentences(), stored: await this.stored(), events, all: this.all, values, loads: this.loads };
  }
  close = () => this.page.context().close();
}

const tell = (row: string, engine: Engine, c: Came, more = "") => console.log(`T24 row ${row} | ${engine} engine | screens ${c.screens.join(">")} | sentences ${JSON.stringify(c.sentences)} | field ${JSON.stringify(c.values)} | stored ${JSON.stringify(c.stored)} | events by their own time ${[...c.all.keys()].sort((a, b) => c.all[a]!.timestamp - c.all[b]!.timestamp || a - b).map((i) => c.events[i]).join(", ")} | address changes ${c.loads}${more && " | " + more}`);
const of = (c: Came, type: string) => c.all.filter((e) => e.event_type === type);
/** Screen 2 without a sentence; the answer is the visitor's, stored and told; one Continue. The table asks no order of the
 *  events: at c80f53eb1 an answer is told 0.4 s after the field is left, also in an ordinary visit, so after a quick Continue. */
function goesOnWith(c: Came, field: string, answer: string) {
  expect.soft(c.screen, "screen").toBe(2);
  expect.soft(c.sentences, "sentences the visitor saw").toEqual([]);
  expect.soft(c.stored, "stored answers").toEqual({ [field]: `${answer} user_selected` });
  const told = of(c, "answer_change"), pressed = of(c, "continue_click"), left = of(c, "section_continue");
  expect.soft(told.length, "an answer_change came").toBeGreaterThan(0);
  expect.soft([...new Set(told.map((e) => `${e.internal_field} ${e.answer_value_normalized} ${e.answer_source}`))], "answer_change").toEqual([`${field} ${answer} user_selected`]);
  expect.soft(pressed.length, "Continue events").toBe(1);
  expect.soft(left.length, "screen 1 left").toBe(1);
}

/** The sentence the ZIP gets when the same is typed (or nothing) after the script has run. */
const later: Record<string, Promise<string>> = {};
const sentenceLater = (engine: Engine, keys: string) => later[engine + keys] ??= visiting(engine, "zip", async (v) => {
  if (keys) await v.types("zip", keys);
  await v.continues();
  const c = await v.came(1, ["zip"]);
  expect(c.sentences.length, `set-up: one sentence for "${keys}" typed later, came ${JSON.stringify(c.sentences)}`).toBe(1);
  return c.sentences[0]!;
}, false);
async function visiting<T>(engine: Engine, first: First, walk: (v: Visit) => Promise<T>, hold = true): Promise<T> {
  const v = await Visit.start(engine, first, hold);
  try { return await walk(v); } finally { await v.close(); }
}

beforeAll(async () => { rig = await startRig(); browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] }); }, 120_000);
afterAll(async () => { await browser?.close(); await rig?.stop(); });

describe.each(ENGINES)("T24.1 entered before the script runs, %s engine", (engine) => {
  for (const left of [false, true]) {
    const how = left ? "field left" : "cursor still in the field";
    it(`row 1, ${engine}, ${how}: 10001 typed; script arrives; Continue`, () => visiting(engine, "zip", async (v) => {
      await v.types("zip", "10001"); if (left) await v.leaves();
      expect(await v.value("zip"), "set-up: typed before the script").toBe("10001");
      await v.arrives();
      const after = await v.value("zip");
      await v.continues();
      const c = await v.came(2, ["zip"]);
      tell(`1 (${how})`, engine, c, "field after the script " + after);
      expect.soft(after, "nothing typed is wiped").toBe("10001");
      goesOnWith(c, "zip", "10001");
    }), CASE_MS);

    it(`row 3, ${engine}, ${how}: 123 typed; script arrives; Continue`, async () => {
      const own = await sentenceLater(engine, "123"), empty = await sentenceLater(engine, "");
      expect(own, "set-up: 123 has a sentence of its own").not.toBe(empty);
      await visiting(engine, "zip", async (v) => {
        await v.types("zip", "123"); if (left) await v.leaves();
        expect(await v.value("zip"), "set-up: typed before the script").toBe("123");
        await v.arrives();
        await v.continues();
        const c = await v.came(1, ["zip"]);
        tell(`3 (${how})`, engine, c, `typed later it says "${own}"`);
        expect.soft(c.screens, "stays").toEqual([1]);
        expect.soft(c.sentences, "sentences the visitor saw").toEqual([own]);
        expect.soft(c.values.zip, "nothing typed is wiped").toBe("123");
      });
    }, CASE_MS);

    it(`row 5, ${engine}, ${how}: ten digits typed; script arrives; Continue`, () => visiting(engine, "phone", async (v) => {
      expect(await v.box("phone").getAttribute("placeholder"), "set-up: the phone number has the pattern").toBe("(___) ___-____");
      await v.types("phone", "2025550123"); if (left) await v.leaves();
      expect((await v.value("phone")).replace(/\D/g, ""), "set-up: typed before the script").toBe("2025550123");
      await v.arrives();
      const after = await v.value("phone");
      await v.continues();
      const c = await v.came(2, ["phone"]);
      tell(`5 (${how})`, engine, c, "field after the script " + after);
      expect.soft(after.replace(/\D/g, ""), "no digit is lost when the script arrives").toBe("2025550123");
      expect.soft(c.values.phone, "all ten digits stand in the pattern").toBe("(202) 555-0123");
      goesOnWith(c, "phone", "2025550123");
    }), CASE_MS);
  }

  it(`row 2, ${engine}: 10001 typed and Continue pressed; script arrives`, () => visiting(engine, "zip", async (v) => {
    await v.types("zip", "10001");
    await v.continues();
    await v.page.waitForTimeout(300);
    expect([await v.value("zip"), v.loads], "set-up: typed and pressed before the script, on the same page").toEqual(["10001", 1]);
    await v.arrives();
    const c = await v.came(2, ["zip"]);
    tell("2", engine, c);
    expect.soft(c.values.zip, "nothing typed is wiped").toBe("10001");
    goesOnWith(c, "zip", "10001");
  }), CASE_MS);

  it(`row 4, ${engine}: a choice picked; script arrives; Continue`, () => visiting(engine, "list", async (v) => {
    // The first letters of a choice pick it, as on every closed list of a browser.
    await v.box("list").focus();
    await v.page.keyboard.type("Mead", { delay: 25 });
    expect(await v.value("list"), "set-up: picked before the script").toBe("bramble");
    await v.arrives();
    const after = await v.value("list");
    await v.continues();
    const c = await v.came(2, ["list"]);
    tell("4", engine, c, "list after the script " + after);
    expect.soft(after, "the pick stands").toBe("bramble");
    goesOnWith(c, "list", "bramble");
  }), CASE_MS);

  it(`row 6, ${engine}: nothing entered, Continue pressed; script arrives`, async () => {
    const empty = await sentenceLater(engine, "");
    await visiting(engine, "zip", async (v) => {
      await v.continues();
      await v.page.waitForTimeout(300);
      expect([await v.value("zip"), v.loads], "set-up: pressed with nothing entered, on the same page").toEqual(["", 1]);
      await v.arrives();
      const c = await v.came(1, ["zip"]);
      tell("6", engine, c, `"${empty}" came up ${JSON.stringify(v.cameUp(empty))}`);
      expect.soft(c.screens, "stays").toEqual([1]);
      expect.soft(c.sentences, "sentences the visitor saw").toEqual([empty]);
      expect.soft(v.cameUp(empty), "the sentence comes once").toEqual({ times: 1, atOnce: 1 });
      expect.soft(c.stored, "stored answers").toEqual({});
      expect.soft(of(c, "answer_change"), "answer_change").toEqual([]);
    });
  }, CASE_MS);

  // The table says "Screen 2; answers and events as at c80f53eb1". At c80f53eb1 a slider that starts between two steps keeps
  // an untouched visitor on screen 1, so both halves can't hold: here the record decides, and 7b shows screen 2 with a start on a step.
  for (const [row, first, start, shows, record] of [["7", "all four", "45", "50", HELD_THERE], ["7b", "all four, slider on a step", "50", "50", GOES_ON]] as const) {
    it(`row ${row}, ${engine}: ${first}, none touched; script arrives; Continue`, () => visiting(engine, first, async (v) => {
      expect([await v.box("slider").getAttribute("value"), await v.box("slider").getAttribute("step"), await v.value("slider")], "set-up: where the slider starts, its step, what the browser makes of it").toEqual([start, "10", shows]);
      expect(await v.box("phone").getAttribute("placeholder"), "set-up: the phone number has the pattern").toBe("(___) ___-____");
      expect([await v.value("zip"), await v.value("list"), await v.value("phone")], "set-up: untouched").toEqual(["", "", ""]);
      await v.arrives();
      await v.continues();
      const c = await v.came(record.screen, ["zip", "list", "slider", "phone"]);
      tell(row, engine, c);
      expect({ screen: c.screen, sentences: c.sentences, stored: c.stored, events: c.events }).toEqual(record);
    }), CASE_MS);
  }

  it(`row 8, ${engine}: 10001 answered, Back, reload; field untouched; script arrives; Continue`, () => visiting(engine, "zip", async (v) => {
    await v.types("zip", "10001");
    await v.continues();
    await v.until("screen 2", () => v.screens().at(-1) === 2);
    await v.page.waitForTimeout(300);
    await v.page.locator("[data-lg-back]:visible").first().tap();
    await v.until("screen 1 again", () => v.screens().at(-1) === 1);
    const before = await v.reloadsHeld();
    expect(before.some((e) => e.event_type === "answer_change" && e.answer_value_normalized === "10001"), "set-up: 10001 was answered").toBe(true);
    expect(await v.stored(), "set-up: 10001 is stored").toEqual({ zip: "10001 user_selected" });
    const shown = await v.value("zip");
    await v.arrives();
    const after = await v.value("zip");
    await v.continues();
    const c = await v.came(2, ["zip"]);
    tell("8", engine, c, `field after the reload "${shown}", after the script "${after}"`);
    expect.soft(c.screen, "screen").toBe(2);
    expect.soft(c.sentences, "sentences the visitor saw").toEqual([]);
    expect.soft(c.stored, "stored answers").toEqual({ zip: "10001 user_selected" });
    expect.soft(of(c, "answer_change").filter((e) => e.answer_value_normalized !== "10001"), "no other answer is told").toEqual([]);
  }, false), CASE_MS);

  // Row 8 with a phone number: after the reload the browser puts back the bare pattern, which is no entry.
  it(`row 8, ${engine}, phone number: answered, Back, reload, the bare pattern stands there; script arrives; Continue`, () => visiting(engine, "phone", async (v) => {
    await v.types("phone", "2025550123");
    await v.continues();
    await v.until("screen 2", () => v.screens().at(-1) === 2);
    await v.page.waitForTimeout(600);
    await v.page.locator("[data-lg-back]:visible").first().tap();
    await v.until("screen 1 again", () => v.screens().at(-1) === 1);
    await v.reloadsHeld("phone");
    expect(await v.stored(), "set-up: the number is stored").toEqual({ phone: "2025550123 user_selected" });
    await v.box("phone").evaluate((el: any) => { el.value = "(___) ___-____"; });
    await v.arrives();
    await v.page.waitForTimeout(1000);
    const kept = await v.stored();
    await v.continues();
    const c = await v.came(2, ["phone"]);
    tell("8, phone", engine, c, "stored before Continue " + JSON.stringify(kept));
    expect.soft(kept, "stored after the reload").toEqual({ phone: "2025550123 user_selected" });
    expect.soft(c.screen, "screen").toBe(2);
    expect.soft(c.sentences, "sentences the visitor saw").toEqual([]);
    expect.soft(c.stored, "stored answers").toEqual({ phone: "2025550123 user_selected" });
    expect.soft(of(c, "answer_change"), "nothing is told again").toEqual([]);
  }, false), CASE_MS);

  // A case more than the table has, asked for by the manager.
  it(`more 1, ${engine}: 10001 typed; away and Back, the browser puts it back; script arrives; Continue`, () => visiting(engine, "zip", async (v) => {
    await v.types("zip", "10001"); await v.leaves();
    await v.returnsHeld("zip");
    let by = "the browser itself";
    if (await v.value("zip") !== "10001") { by = "the test, as a browser would"; await v.box("zip").evaluate((el: any) => { el.value = "10001"; }); }
    await v.arrives();
    const after = await v.value("zip");
    await v.continues();
    const c = await v.came(2, ["zip"]);
    tell("more 1", engine, c, `text put back by ${by}; field after the script ${after}`);
    expect.soft(after, "nothing typed is wiped").toBe("10001");
    goesOnWith(c, "zip", "10001");
  }), CASE_MS);

  // Two sections on the first screen can't both be filled before the script: only the first one shows until it runs.

  // Rows 9 to 12, from the manager's words. "As when typed later" is the same case with the script let through first ("later").
  it(`row 9, ${engine}: picked from the Other list, went on, came back; the browser restores the page; script arrives`, () => visiting(engine, "other", async (v) => {
    const list = v.page.locator("select").first();
    await v.page.locator("button:visible").filter({ hasText: /^\s*Other\s*$/ }).first().tap();
    await list.focus();
    await v.page.keyboard.press("t");
    await v.until("screen 2", () => v.screens().at(-1) === 2);
    await v.page.waitForTimeout(300);
    await v.page.locator("[data-lg-back]:visible").first().tap();
    await v.until("screen 1 again", () => v.screens().at(-1) === 1);
    const before = await v.returnsHeld("other");
    expect(before.some((e) => e.event_type === "answer_change" && e.answer_value_normalized === "tractor"), "set-up: Tractor was answered").toBe(true);
    let by = "the browser itself";
    if (await list.inputValue() !== "tractor") { by = "the test, as a browser would"; await list.evaluate((el: any) => { el.value = "tractor"; }); }
    await v.arrives();
    await v.page.waitForTimeout(1500);
    const c = await v.came(1, []);
    tell("9", engine, c, `list put back by ${by}; other requests ${JSON.stringify(v.posts)}`);
    expect.soft(c.screens, "stays on that screen").toEqual([1]);
    expect.soft(c.events.filter((e) => /^(answer_change|continue_click|section_continue)/.test(e)), "no event of an answer or a going on").toEqual([]);
    expect.soft(v.posts, "no auction asked").toEqual([]);
    expect.soft(c.stored, "stored answers").toEqual({ car: "tractor user_selected" });
  }, false), CASE_MS);

  for (const when of ["later", "before the script"] as const) {
    const later = when === "later", let_ = async (v: Visit) => { if (!later) await v.arrives(); };
    it(`row 10, ${engine}, typed ${when}: 42000 in the To box, the rail holds only 40000; Continue`, () => visiting(engine, "from to", async (v) => {
      const to = v.page.locator('[data-lg-field="amt_max"] input[type="number"]'), rail = v.page.locator('[data-lg-field="amt_max"] input[type="range"]');
      await to.tap(); await v.page.keyboard.press("ControlOrMeta+a"); await v.page.keyboard.type("42000", { delay: 25 }); await v.leaves();
      expect(await to.inputValue(), "set-up: typed").toBe("42000");
      await let_(v);
      const after = [await to.inputValue(), await rail.inputValue()];
      await v.continues();
      const c = await v.came(2, []);
      tell(`10 (${when})`, engine, c, `To box and rail ${after}, after Continue ${await to.inputValue()}`);
      expect.soft(after[0], "42000 stands there").toBe("42000");
      expect.soft(await to.inputValue(), "42000 stands there after Continue").toBe("42000");
      expect.soft(c.screen, "screen").toBe(2);
      expect.soft(c.sentences, "sentences the visitor saw").toEqual([]);
      expect.soft(c.stored, "stored answers").toEqual({ amt_max: "42000 user_selected" });
      expect.soft([...new Set(c.events.filter((e) => /^answer_change/.test(e)))], "answer_change").toEqual(["answer_change amt_max 42000 user_selected"]);
    }, !later), CASE_MS);

    // The older engine has no town that fills itself: rows 11 (town) and 12 exist on the newer one only.
    if (engine === "newer") it(`row 11, ${engine}, typed ${when}: ZIP typed and left, the town fills itself; Continue`, () => visiting(engine, "town", async (v) => {
      await v.types("zip", "10001"); await v.leaves();
      await let_(v);
      const end = Date.now() + 3000;
      while (!await v.value("town") && Date.now() < end) await v.page.waitForTimeout(50);
      const town = await v.value("town");
      await v.continues();
      const c = await v.came(2, ["zip", "town"]);
      tell(`11 (${when})`, engine, c, "town before Continue " + JSON.stringify(town));
      expect.soft(town, "the town stands there").toBe("New York");
      expect.soft(c.screen, "screen").toBe(2);
      expect.soft(c.stored.zip, "stored ZIP").toBe("10001 user_selected");
      expect.soft(c.stored.town?.split(" ").slice(0, 2).join(" "), "stored town").toBe("New York");
    }, !later), CASE_MS);

    it(`row 11, ${engine}, an amount with a default, 2500 typed ${when}; Continue`, () => visiting(engine, "amount", async (v) => {
      const box = v.page.locator('[data-lg-question="q_sum"] input, input[data-lg-question="q_sum"]').first();
      await box.tap(); await v.page.keyboard.press("ControlOrMeta+a"); await v.page.keyboard.type("2500", { delay: 25 }); await v.leaves();
      await let_(v);
      const shown = await box.inputValue();
      await v.continues();
      const c = await v.came(2, []);
      tell(`11, amount (${when})`, engine, c, "box shows " + JSON.stringify(shown));
      expect.soft(shown.replace(/\D/g, ""), "the box shows what was typed").toBe("2500");
      expect.soft(c.screen, "screen").toBe(2);
      expect.soft(c.stored, "what the box shows is what is stored").toEqual({ sum: "2500 user_selected" });
    }, !later), CASE_MS);
  }

  // At c80f53eb1 the untouched box is empty while the default 1500 is stored: held to the record, and told to the manager.
  it(`row 11, ${engine}, an amount with a default, untouched; script arrives; Continue`, () => visiting(engine, "amount", async (v) => {
    const box = v.page.locator('[data-lg-question="q_sum"] input, input[data-lg-question="q_sum"]').first();
    await v.arrives();
    const shown = await box.inputValue();
    await v.continues();
    const c = await v.came(2, []);
    tell("11, amount (untouched)", engine, c, "box shows " + JSON.stringify(shown));
    expect({ shown, screen: c.screen, stored: c.stored }).toEqual({ shown: "", screen: 2, stored: { sum: "1500 default_applied" } });
  }), CASE_MS);

  if (engine === "newer") it(`row 12, ${engine}: a town typed over the filled-in one, then reload; script arrives; Continue`, () => visiting(engine, "town", async (v) => {
    await v.types("zip", "10001"); await v.leaves();
    await v.until("the filled-in town", async () => await v.value("town") === "New York");
    await v.box("town").tap(); await v.page.keyboard.press("ControlOrMeta+a"); await v.page.keyboard.type("Yonkers", { delay: 25 }); await v.leaves();
    await v.page.waitForTimeout(600);
    expect((await v.stored()).town, "set-up: the hand-typed town is stored").toBe("Yonkers user_selected");
    await v.reloadsHeld("town");
    await v.arrives();
    await v.page.waitForTimeout(1500);
    const shown = await v.value("town"), kept = (await v.stored()).town;
    await v.continues();
    const c = await v.came(2, ["zip", "town"]);
    tell("12", engine, c, `town after the reload: field ${JSON.stringify(shown)}, stored ${JSON.stringify(kept)}`);
    expect.soft(["", "Yonkers"], "no other town stands there").toContain(shown);
    expect.soft(kept, "stored after the reload").toBe("Yonkers user_selected");
    expect.soft(c.screen, "screen").toBe(2);
    expect.soft(c.stored.town, "stored after Continue").toBe("Yonkers user_selected");
  }, false), CASE_MS);

  // Row 12 with the text put back, as a visitor's browser does it: what equals the stored answer is not sent out again.
  it(`row 12, ${engine}, put back: 10001 answered, reload, the browser puts it back; script arrives; Continue`, () => visiting(engine, "zip", async (v) => {
    await v.types("zip", "10001"); await v.leaves();
    await v.page.waitForTimeout(600);
    expect(await v.stored(), "set-up: 10001 is stored").toEqual({ zip: "10001 user_selected" });
    const before = await v.reloadsHeld();
    expect(of({ all: before } as Came, "answer_change").length, "set-up: 10001 was told").toBe(1);
    await v.box("zip").evaluate((el: any) => { el.value = "10001"; });
    await v.arrives();
    await v.page.waitForTimeout(1500);
    const shown = await v.value("zip");
    await v.continues();
    const c = await v.came(2, ["zip"]);
    tell("12, put back", engine, c, "field after the script " + shown);
    expect.soft(shown, "nothing typed is wiped").toBe("10001");
    expect.soft(c.screen, "screen").toBe(2);
    expect.soft(c.sentences, "sentences the visitor saw").toEqual([]);
    expect.soft(c.stored, "stored answers").toEqual({ zip: "10001 user_selected" });
    expect.soft(of(c, "answer_change"), "nothing is told again").toEqual([]);
  }, false), CASE_MS);

  if (engine === "newer") it(`row 12, ${engine}, ZIP put back, the town box empty: the hand-typed town stays stored`, () => visiting(engine, "town", async (v) => {
    await v.types("zip", "10001"); await v.leaves();
    await v.until("the filled-in town", async () => await v.value("town") === "New York");
    await v.box("town").tap(); await v.page.keyboard.press("ControlOrMeta+a"); await v.page.keyboard.type("Yonkers", { delay: 25 }); await v.leaves();
    await v.page.waitForTimeout(600);
    await v.reloadsHeld("town");
    await v.box("zip").evaluate((el: any) => { el.value = "10001"; });
    await v.arrives();
    await v.page.waitForTimeout(1500);
    const shown = await v.value("town"), kept = (await v.stored()).town;
    await v.continues();
    const c = await v.came(2, ["zip", "town"]);
    tell("12, ZIP put back", engine, c, `town field ${JSON.stringify(shown)}, stored ${JSON.stringify(kept)}`);
    expect.soft(["", "Yonkers"], "no other town stands there").toContain(shown);
    expect.soft(kept, "stored after the reload").toBe("Yonkers user_selected");
    expect.soft(c.screen, "screen").toBe(2);
    expect.soft(c.stored.town, "stored after Continue").toBe("Yonkers user_selected");
  }, false), CASE_MS);

  // Row 9 with the hidden list and the stored answer apart: only a field that can be seen counts as an entry.
  it(`row 9, ${engine}, Sedan pressed after Tractor: the hidden list still holds Tractor; script arrives`, () => visiting(engine, "other", async (v) => {
    const list = v.page.locator("select").first(), button = (words: RegExp) => v.page.locator("button:visible").filter({ hasText: words }).first();
    const goes = async () => { await v.until("screen 2", () => v.screens().at(-1) === 2); await v.page.waitForTimeout(600); await v.page.locator("[data-lg-back]:visible").first().tap(); await v.until("screen 1 again", () => v.screens().at(-1) === 1); };
    await button(/^\s*Other\s*$/).tap(); await list.focus(); await v.page.keyboard.press("t"); await goes();
    await button(/^\s*Sedan\s*$/).tap(); await goes();
    expect(await v.stored(), "set-up: Sedan is stored").toEqual({ car: "sedan user_selected" });
    await v.returnsHeld("other");
    await list.evaluate((el: any) => { el.value = "tractor"; });
    expect([await list.isVisible(), await list.inputValue()], "set-up: the list is hidden and holds Tractor").toEqual([false, "tractor"]);
    await v.arrives();
    await v.page.waitForTimeout(1500);
    const c = await v.came(1, []);
    tell("9, Sedan", engine, c);
    expect.soft(c.screens, "stays on that screen").toEqual([1]);
    expect.soft(c.events.filter((e) => /^(answer_change|continue_click|section_continue)/.test(e)), "no event of an answer or a going on").toEqual([]);
    expect.soft(c.stored, "stored answers").toEqual({ car: "sedan user_selected" });
  }, false), CASE_MS);

  // Row 10 with both ends entered.
  it(`row 10, ${engine}, From 12000 and To 42000: before the script as when typed later`, async () => {
    const both = (hold: boolean) => visiting(engine, "from to", async (v) => {
      const box = (end: string) => v.page.locator(`[data-lg-field="amt_${end}"] input[type="number"]`);
      for (const [end, keys] of [["min", "12000"], ["max", "42000"]] as const) { await box(end).tap(); await v.page.keyboard.press("ControlOrMeta+a"); await v.page.keyboard.type(keys, { delay: 25 }); await v.leaves(); }
      if (hold) await v.arrives();
      const shown = [await box("min").inputValue(), await box("max").inputValue()];
      await v.continues();
      const c = await v.came(2, []);
      tell(`10, both (${hold ? "before the script" : "later"})`, engine, c, "boxes " + shown);
      return { to: shown[1], screen: c.screen, sentences: c.sentences, stored: c.stored };
    }, hold);
    const typedLater = await both(false), before = await both(true);
    expect(typedLater.stored, "set-up: typed later, both are stored").toEqual({ amt_min: "12000 user_selected", amt_max: "42000 user_selected" });
    expect(before).toEqual(typedLater);
  }, CASE_MS);

  // Both handles moved: recording the first writes the second anew from its box, so its noted place has to be put back.
  it(`row 10, ${engine}, both handles moved, to 10000 and 30000: before the script as when moved later`, async () => {
    const both = (hold: boolean) => visiting(engine, "from to", async (v) => {
      const rail = (end: string) => v.page.locator(`[data-lg-field="amt_${end}"] input[type="range"]`);
      await rail("min").focus(); await v.page.keyboard.press("ArrowRight");
      await rail("max").focus(); for (let i = 0; i < 2; i++) await v.page.keyboard.press("ArrowLeft");
      expect([await rail("min").inputValue(), await rail("max").inputValue()], "set-up: moved").toEqual(["10000", "30000"]);
      if (hold) await v.arrives();
      const shown = [await rail("min").inputValue(), await rail("max").inputValue()];
      await v.continues();
      const c = await v.came(2, []);
      tell(`10, handles (${hold ? "before the script" : "later"})`, engine, c, "handles " + shown);
      return { shown, screen: c.screen, sentences: c.sentences, stored: c.stored };
    }, hold);
    const later = await both(false), before = await both(true);
    expect(later.stored, "set-up: moved later, both are stored").toEqual({ amt_min: "10000 user_selected", amt_max: "30000 user_selected" });
    expect(before).toEqual(later);
  }, CASE_MS);
});
