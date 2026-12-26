// T105: one press moves one screen on, and two quick answers both count. Written from the page alone (tasks/T105-tester.md),
// before any product code was read. A real browser on the real visitor routes; the funnels are made by the admin's own routes.
// Readings: "Text line (name)" is one line of text with the screen's name, which is the section's (required) headline too;
// 'On tap: Go to the next screen' is the button as it comes, nothing stored; "Red" in Then = the visitor stands on Red a good
// second later and never saw another screen. A pair counts only when the browser itself made two trusted clicks about 80 ms
// apart, the first on the first screen's control and the second on the next screen's; otherwise a fresh visit tries again.
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page, type Request as Asked } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { startRig, type Rig } from "./helpers/dyn-t11-rig";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
type Name = "Welcome" | "Red" | "Blue" | "Tea" | "Cake" | "End";
type Spot = readonly [number, number];
interface Box { l: number; t: number; r: number; b: number }
/** One trusted click as the window got it, before any script of the page. */
interface Hit { at: number; x: number; y: number; screen: string; control: string; key: boolean }
interface Funnel { slug: string; sections: Record<string, string> }
const NAMES: Name[] = ["Welcome", "Red", "Blue", "Tea", "Cake", "End"];
const WIDTHS = [390, 1280] as const;
type Width = typeof WIDTHS[number];
const UA = {
  390: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  1280: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
};
const T = 150_000, GAP = 80, TRIES = 8;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const say = (o: unknown) => JSON.stringify(o);

let rig: Rig, browser: Browser, plain: Funnel, withoutButton: Funnel;
const track: Obj[] = [];
let lastTrack = 0;

/* ---------- the funnels ---------- */

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
  await Promise.all(promises);
  const text = await res.text();
  if (!res.ok) throw new Error(`set-up: ${method} ${path}: ${res.status} ${text.slice(0, 1500)}`);
  return text ? JSON.parse(text) : {};
}
async function makeFunnel(slug: string, redHasButton: boolean): Promise<Funnel> {
  const made: Obj[] = [];
  for (const name of NAMES) {
    const asks = name === "Tea" || name === "Cake", key = name.toLowerCase();
    const parts: Obj[] = [{ type: "TextBlock", question_id: "line", props: { role: "body", text: name } }];
    if (asks) parts.push({ type: "TwoButtonYesNo", question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "boolean", required: true, props: { label: name + "?", yesLabel: "Yes", noLabel: "No" } });
    else if (name !== "Red" || redHasButton) parts.push({ type: "ContinueButton", question_id: "go", props: { label: "Continue" } });
    made.push(await api("POST", "/sections", { section_name: `${slug} ${name}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: name, continue_mode: asks ? "auto_advance" : "button", content_json: { components: parts } }));
  }
  const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] }), f = q.funnels[0];
  await api("PUT", "/variants/" + f.variants[0].public_id, { sections: made.slice(1).map((s, position) => ({ section_id: s.id, position })) });
  await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit", transition: "none" }, back: { style: "text", position: "below_card", label: "Back" } } });
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: made[0]!.id }] });
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  const sections: Record<string, string> = {};
  made.forEach((s, i) => { sections[String(s.public_id)] = NAMES[i]!; sections[String(s.id)] = NAMES[i]!; });
  return { slug, sections };
}

/* ---------- a visit ---------- */

/** Runs in every page before its scripts: which screen shows, and every trusted click on the window. */
const WATCH = `(() => {
  if (window !== top) return;
  const NAMES = ${say(NAMES)}, seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const CONTROL = "[data-lg-continue],[data-lg-vgo],[data-lg-back],[data-lg-choice],button,a,label";
  const words = (e) => (e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim();
  window.t105Screen = () => {
    if (!document.body) return "";
    const walk = document.createTreeWalker(document.body, 4);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement, name = walk.currentNode.data.trim();
      if (!NAMES.includes(name) || /SCRIPT|STYLE|TEMPLATE|TITLE/.test(el.tagName) || !seen(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.width && b.right > 0 && b.left < innerWidth) return name;
    }
    return "";
  };
  window.t105Box = (label) => {
    const all = [...document.querySelectorAll(CONTROL)].filter((e) => words(e) === label && seen(e)).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
    return all.map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
  };
  window.t105Hits = []; window.t105Trail = [];
  addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const c = e.target instanceof Element && e.target.closest(CONTROL);
    window.t105Hits.push({ at: e.timeStamp, x: e.clientX, y: e.clientY, screen: window.t105Screen(), control: c ? words(c) : "nothing", key: e.detail === 0 });
  }, true);
  const look = () => { const now = window.t105Screen(); if (now && window.t105Trail.at(-1) !== now) window.t105Trail.push(now); requestAnimationFrame(look); };
  look();
})()`;

class Visit {
  errors: string[] = [];
  constructor(readonly ctx: BrowserContext, readonly page: Page, readonly funnel: Funnel, readonly width: Width) {}
  private ask<R>(code: string): Promise<R> { return this.page.evaluate(code) as Promise<R>; }
  screen() { return this.ask<string>("window.t105Screen()").catch(() => ""); }
  trail() { return this.ask<string[]>("window.t105Trail"); }
  hits() { return this.ask<Hit[]>("window.t105Hits"); }
  boxes(label: string) { return this.ask<Box[]>(`window.t105Box(${say(label)})`); }
  async box(label: string): Promise<Box> {
    const all = await this.boxes(label);
    if (all.length !== 1) throw new Error(`set-up: ${all.length} controls "${label}" on ${await this.screen()}: ${say(all)}`);
    return all[0]!;
  }
  async until(name: Name, ms = 10_000) {
    for (const end = Date.now() + ms; await this.screen() !== name; await pause(25))
      if (Date.now() > end) throw new Error(`${name} did not come; the visitor stands on "${await this.screen()}", saw ${say(await this.trail())}, clicks ${say(await this.hits())}, errors ${say(this.errors)}`);
  }
  /** A real tap at a place: a finger on the phone, the mouse on the wide page. */
  tap([x, y]: Spot) { return this.width === 390 ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y); }
  async twice(first: Spot, second: Spot, gap = GAP) {
    if (this.width === 1280) await this.page.mouse.move(...first);
    const one = this.tap(first);
    await pause(gap);
    await Promise.all([one, this.tap(second)]);
  }
  /** One tap on a control of a screen that has stood for more than a second. */
  async walk(label: string, to: Name) { await pause(1100); await this.tap(middle(await this.box(label))); await this.until(to); }
  /** Ends the visit; the site then has every event of it. */
  async count(): Promise<string[]> {
    await this.page.goto("about:blank");
    lastTrack = Date.now();
    while (Date.now() - lastTrack < 1500) await pause(100);
    const once = new Map(track.map((e) => [e.event_id, e]));
    const lines: Record<string, number> = {};
    for (const e of once.values()) if (e.event_type === "continue_click" || e.event_type === "answer_click") {
      const line = `${this.funnel.sections[String(e.section_id)] ?? "section " + e.section_id} ${e.event_type}${e.event_type === "answer_click" ? " " + e.answer_value_normalized : ""}`;
      lines[line] = (lines[line] ?? 0) + 1;
    }
    return Object.entries(lines).map(([line, n]) => `${n}x ${line}`).sort();
  }
  async picture(name: string) {
    const to = process.env.HAND_PICTURES;
    if (to) { mkdirSync(to, { recursive: true }); await this.page.screenshot({ path: `${to}/${name}-${this.width}.png` }); }
  }
}
const middle = (b: Box): Spot => [(b.l + b.r) / 2, (b.t + b.b) / 2];

async function open(funnel: Funnel, width: Width, hold?: Promise<void>): Promise<Visit> {
  track.length = 0;
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, userAgent: UA[width], locale: "en-US", ...(width === 390 && { hasTouch: true, isMobile: true }) });
  const page = await ctx.newPage(), v = new Visit(ctx, page, funnel, width);
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => v.errors.push(String(e)));
  await ctx.addInitScript(WATCH);
  const isAttempt = (r: Asked) => new URL(r.url()).pathname === "/lg/attempt";
  if (hold) await page.route((u) => u.pathname === "/lg/attempt", async (route) => { await hold; await route.fallback().catch(() => {}); });
  const attempt = hold ? undefined : page.waitForEvent("requestfinished", { predicate: isAttempt, timeout: 15_000 });
  attempt?.catch(() => {});
  const res = await page.goto(`${rig.origin}/lg/${funnel.slug}`);
  if (res?.status() !== 200) throw new Error("set-up: visitor page " + res?.status());
  await attempt;
  await v.until("Welcome");
  await pause(400);
  return v;
}

/** Where both screens' controls stand, measured once by a slow walk: the place that lies in both, or their far ends. */
const measured = new Map<string, Promise<Record<string, Box[]>>>();
const LABELS: Record<Name, string> = { Welcome: "Continue", Red: "Continue", Blue: "Continue", Tea: "Yes", Cake: "Yes", End: "" };
const places = (funnel: Funnel, width: Width) => {
  const key = funnel.slug + width;
  if (!measured.has(key)) measured.set(key, (async () => {
    const v = await open(funnel, width), all: Record<string, Box[]> = {};
    try {
      for (const [i, name] of NAMES.entries()) {
        await v.until(name);
        await pause(1100);
        all[name] = LABELS[name] ? await v.boxes(LABELS[name]) : [];
        if (name === "Tea") all["Tea No"] = await v.boxes("No");
        if (NAMES[i + 1]) await v.walk(LABELS[name], NAMES[i + 1]!);
      }
    } finally { await v.ctx.close(); }
    console.log(`PLACES ${key} ${say(all)}`);
    return all;
  })());
  return measured.get(key)!;
};
const cut = (a: Box, b: Box): Box | null => { const c = { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) }; return c.r - c.l > 4 && c.b - c.t > 4 ? c : null; };
async function shared(funnel: Funnel, width: Width, one: Name, two: Name): Promise<Spot> {
  const all = await places(funnel, width), both = all[one]!.length === 1 && all[two]!.length === 1 && cut(all[one]![0]!, all[two]![0]!);
  if (!both) throw new Error(`set-up: no place lies in ${one}'s and in ${two}'s control: ${say(all)}`);
  return middle(both);
}

interface Seen { stands: string; trail: string[]; counted: string[]; hits: string[]; errors: string[] }
const told = (hits: Hit[]) => hits.map((h) => `${Math.round(h.at)} ms ${h.key ? "key" : `${Math.round(h.x)},${Math.round(h.y)}`} on ${h.control} (${h.screen})`);
/** What the visitor has a good second and a half after the last press. */
async function after(v: Visit): Promise<Omit<Seen, "counted">> { await pause(1500); return { stands: await v.screen(), trail: await v.trail(), hits: told(await v.hits()), errors: v.errors }; }

/** Two taps 80 ms apart, the first on `one`'s control and the second on `two`'s, on a fresh visit each time until that is what the browser made of them. */
async function pair(row: string, funnel: Funnel, width: Width, one: Name, two: Name, reach: (v: Visit) => Promise<void>, spots: () => Promise<readonly [Spot, Spot]>): Promise<Seen> {
  const [first, second] = await spots(), tries: string[] = [];
  for (let i = 0; i < TRIES; i++) {
    const v = await open(funnel, width);
    try {
      await reach(v);
      const before = (await v.hits()).length;
      await v.twice(first, second);
      const now = await after(v), [a, b, more] = (await v.hits()).slice(before);
      const good = a && b && !more && b.at - a.at >= 60 && b.at - a.at <= 160 && a.screen === one && a.control === LABELS[one] && b.screen === two && b.control === LABELS[two];
      if (!good) { tries.push(say(now.hits.slice(before))); continue; }
      const seen = { ...now, counted: await v.count() };
      console.log(`ROW ${row} ${width} try ${i + 1}: ${say(seen)}`);
      return seen;
    } finally { await v.ctx.close(); }
  }
  throw new Error(`row ${row}: inconclusive, no pair hit ${one}'s and then ${two}'s control in ${TRIES} visits: ${tries.join(" | ")}`);
}
const same = async (funnel: Funnel, width: Width, one: Name, two: Name) => { const at = await shared(funnel, width, one, two); return [at, at] as const; };
const toRed = (v: Visit) => v.walk("Continue", "Red");
const toTea = async (v: Visit) => { await toRed(v); await v.walk("Continue", "Blue"); await v.walk("Continue", "Tea"); };
async function backToWelcome(v: Visit) { await toRed(v); await v.walk("Back", "Welcome"); await pause(1100); }
/** The rows that need no pair. */
async function once(row: string, width: Width, does: (v: Visit) => Promise<void>): Promise<Seen> {
  const v = await open(plain, width);
  try { await does(v); const now = await after(v), seen = { ...now, counted: await v.count() }; console.log(`ROW ${row} ${width}: ${say(seen)}`); return seen; } finally { await v.ctx.close(); }
}

beforeAll(async () => {
  rig = await startRig();
  // The site's own route for events, with a copy of every batch it is sent.
  const router = leadgenPublicRouter as unknown as { fetch: (r: Request, ...more: unknown[]) => Promise<Response> }, own = router.fetch;
  router.fetch = async (r, ...more) => {
    if (new URL(r.url).pathname === "/lg/track") { const batch = JSON.parse(await r.clone().text()); track.push(...(batch.events ?? [batch])); lastTrack = Date.now(); }
    return own(r, ...more);
  };
  plain = await makeFunnel("t105-plain", true);
  withoutButton = await makeFunnel("t105-frame", false);
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
}, 120_000);
afterAll(async () => { await browser?.close(); await rig?.stop(); }, 60_000);

/* ---------- the page's table ---------- */

const RED_ONCE = { stands: "Red", trail: ["Welcome", "Red"], counted: ["1x Welcome continue_click"] };
describe.each(WIDTHS)("T105.1 at %i", (width) => {
  it("row 1: Continue twice on Welcome gives Red, one Continue recorded for Welcome and none for Red", async () => {
    const seen = await pair("1", plain, width, "Welcome", "Red", async () => {}, () => same(plain, width, "Welcome", "Red"));
    expect(seen, say(seen)).toMatchObject(RED_ONCE);
  }, T);
  it("row 2: the same when the frame supplies Red's Continue", async () => {
    const seen = await pair("2", withoutButton, width, "Welcome", "Red", async () => {}, () => same(withoutButton, width, "Welcome", "Red"));
    expect(seen, say(seen)).toMatchObject(RED_ONCE);
  }, T);
  it("row 3: the page's Back after one tap to Red gives Welcome", async () => {
    const seen = await once("3", width, backToWelcome);
    expect(seen, say(seen)).toMatchObject({ stands: "Welcome" });
  }, T);
  it("row 4: after that Back, Continue twice on Welcome gives Red again, one Continue more for Welcome and none for Red", async () => {
    const seen = await pair("4", plain, width, "Welcome", "Red", backToWelcome, () => same(plain, width, "Welcome", "Red"));
    // The visit's first tap to Red is one of Welcome's two.
    expect(seen, say(seen)).toMatchObject({ stands: "Red", counted: ["2x Welcome continue_click"] });
    expect(seen.trail.slice(-2), say(seen)).toEqual(["Welcome", "Red"]);
  }, T);
  it("row 5: a reload of Red, reached by one tap, stays on Red", async () => {
    const seen = await once("5", width, async (v) => { await toRed(v); await pause(500); await v.page.reload(); await v.until("Red"); });
    expect(seen, say(seen)).toMatchObject({ stands: "Red" });
    expect(seen.trail.at(-1), say(seen)).toBe("Red");
  }, T);
  it("row 6: Continue after one second on Red gives Blue", async () => {
    const seen = await once("6", width, async (v) => {
      const at = await shared(plain, width, "Welcome", "Red");
      await v.tap(at); await v.until("Red"); await pause(1000); await v.tap(at);
    });
    expect(seen, say(seen)).toMatchObject({ stands: "Blue", trail: ["Welcome", "Red", "Blue"] });
  }, T);
  it("row 7: Yes twice, Tea then Cake, gives End and one Yes recorded for each", async () => {
    const seen = await pair("7", plain, width, "Tea", "Cake", async (v) => { await toTea(v); await pause(1100); }, () => same(plain, width, "Tea", "Cake"));
    expect(seen.stands, say(seen)).toBe("End");
    expect(seen.counted.filter((l) => l.includes("answer_click")), say(seen)).toEqual(["1x Cake answer_click true", "1x Tea answer_click true"]);
  }, T);
  it("row 8: while GET /lg/attempt is held a tap on Continue leaves Welcome; once it is let go, Red", async () => {
    let release!: () => void;
    const v = await open(plain, width, new Promise<void>((done) => { release = done; }));
    try {
      await pause(1000);
      await v.tap(middle(await v.box("Continue")));
      await pause(1500);
      const held = { stands: await v.screen(), trail: await v.trail(), hits: told(await v.hits()) };
      release();
      await v.until("Red").catch(() => {});
      const now = await after(v);
      console.log(`ROW 8 ${width}: held ${say(held)}, then ${say(now)}`);
      expect(held, say(held)).toMatchObject({ stands: "Welcome", trail: ["Welcome"] });
      expect(held.hits, say(held)).toHaveLength(1);
      expect(now, say(now)).toMatchObject({ stands: "Red", trail: ["Welcome", "Red"] });
    } finally { release(); await v.ctx.close(); }
  }, T);
  it("row 9: far left in Welcome's Continue, then far right in Red's, gives Blue", async () => {
    const seen = await pair("9", plain, width, "Welcome", "Red", async () => {}, async () => {
      const all = await places(plain, width), a = all.Welcome![0]!, b = all.Red![0]!;
      return [[a.l + 8, (a.t + a.b) / 2], [b.r - 8, (b.t + b.b) / 2]] as const;
    });
    expect(seen, say(seen)).toMatchObject({ stands: "Blue", trail: ["Welcome", "Red", "Blue"] });
  }, T);
});

/* ---------- outside the table: what happens, no demand ---------- */

describe.each(WIDTHS)("T105 seen beside the table at %i", (width) => {
  const tell = async (what: string, does: (v: Visit) => Promise<void>) => {
    const v = await open(plain, width);
    try { await does(v); const now = await after(v); console.log(`SEEN ${what} ${width}: ${say({ ...now, counted: await v.count() })}`); } finally { await v.ctx.close(); }
  };
  it.each([300, 600])("two taps %i ms apart on the same spot", (gap) => tell(`${gap} ms`, async (v) => { const at = await shared(plain, width, "Welcome", "Red"); await v.twice(at, at, gap); }), T);
  it.each(["Enter", "Space"])("%s twice on Welcome's Continue", (key) => tell(key + " twice", async (v) => {
    for (let i = 0; i < 12; i++) {
      await v.page.keyboard.press("Tab");
      if (await v.page.evaluate(`(document.activeElement?.innerText || "").trim() === "Continue"`)) break;
      if (i === 11) throw new Error("set-up: Tab never reached Continue");
    }
    const one = v.page.keyboard.press(key); await pause(GAP); await Promise.all([one, v.page.keyboard.press(key)]);
  }), T);
  it("Continue twice on Blue, an answer of Tea under the finger", async () => {
    const all = await places(plain, width), answers = [["Yes", all.Tea![0]], ["No", all["Tea No"]![0]]] as const;
    const under = answers.flatMap(([label, box]) => { const c = box && cut(all.Blue![0]!, box); return c ? [{ label, at: middle(c) }] : []; })[0];
    if (!under) { console.log(`SEEN answer under the finger ${width}: no answer of Tea lies under Blue's Continue: ${say(all)}`); return; }
    await tell(`answer "${under.label}" under the finger`, async (v) => { await toRed(v); await v.walk("Continue", "Blue"); await pause(1100); await v.twice(under.at, under.at); });
  }, T);
});

/* ---------- the measuring script, tried on this funnel ---------- */

it.each(WIDTHS)("the script that counts Continues under the same finger, at %i", async (width) => {
  const code = readFileSync(new URL("./helpers/dyn-t105-count-continues.js", import.meta.url), "utf8"), v = await open(plain, width);
  try {
    const all = await places(plain, width), said = [await v.page.evaluate(code)];
    for (const [i, next] of NAMES.slice(1).entries()) { await v.walk(LABELS[NAMES[i]!], next); await pause(300); said.push(await v.page.evaluate("t105()")); }
    const result = JSON.parse(await v.page.evaluate(`t105("end")`) as string);
    console.log(`SCRIPT ${width}: ${say(said)} ${say(result)}`);
    const touch = [["Welcome", "Red"], ["Red", "Blue"]].filter(([a, b]) => cut(all[a!]![0]!, all[b!]![0]!)).length;
    expect(result, say(result)).toMatchObject({ width, screens: 6, pairs: 5, both: 2, overlap: touch });
  } finally { await v.ctx.close(); }
}, T);
