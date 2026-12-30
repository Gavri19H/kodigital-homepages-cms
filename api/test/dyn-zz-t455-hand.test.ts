// Throwaway, never committed: a person's hand on the visitor page. It judges nothing; it prints what was pressed and what was seen.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { AFTER_ACCOUNT, closeBrowser, MAKE, openShop, type Shop } from "./helpers/t28-shop";
import { came, Eye, fresh, sleep } from "./helpers/dyn-t455-c";
import { car, SKIP, startStage, text as typed, TITLE, type FunnelSpec, type Stage } from "./helpers/dyn-t455-a";
import { box, go, openGround, pick, text, title, type Engine, type Ground, type Obj, type Rect, type Visitor, type Width } from "./helpers/dyn-t455-d";

const LIMIT = 60_000, WIDTHS: Width[] = [390, 1280];
const PLACES_9: [Engine, Width][] = [["newer", 390], ["newer", 1280], ["older", 390], ["older", 1280]];
const PLACES: [Engine, Width][] = [["newer", 390], ["newer", 1280], ["older", 390]];
const words = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v) ?? "nothing").replace(/\s+/g, " ");
const hand = (point: string, width: number, pressed: string, seen: unknown) => process.stdout.write(`HAND | ${point} | ${width} | pressed: ${pressed} | seen: ${words(seen).slice(0, 1400)}\n`);
async function picture(page: Page, point: string, width: number) {
  const dir = process.env.D2_PICS; if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/h-${point}-${width}.png` }).catch((e) => hand(point, width, "(picture)", "no picture: " + String(e).slice(0, 120)));
}
/** One part of a walk. A step that can't be made is printed; the other parts still run; the `it` fails at its end. */
class Walk {
  private broken: string[] = [];
  constructor(readonly point: string, readonly width: number) {}
  say(pressed: string, seen: unknown) { hand(this.point, this.width, pressed, seen); }
  async part(what: string, work: () => Promise<void>) {
    try { await work(); } catch (e) { const why = String(e).split("\n")[0]!.slice(0, 500); this.broken.push(`${what}: ${why}`); this.say(what, "STEP NOT MADE: " + why); }
  }
  end() { if (this.broken.length) throw new Error("steps not made:\n" + this.broken.join("\n")); }
}

/* ---------- 7 and 8: the account screen ---------- */
const PASSWORD = "Tamberlyn-quay-77", RAW = "PASSWORD_POLICY_E42";
interface Mode { status?: number; after?: number; never?: boolean }
let shop: Shop | undefined;
async function account(width: number, mode: Mode) {
  const it = shop = await openShop({ registers: true, account: true, width, moments: { email_given: ["email"], account_made: ["email"], paywall_seen: [] } });
  const page = it.page, asks: { at: number; answered?: number }[] = [];
  await page.route((url) => url.origin === it.side.home, async (route) => {
    const request = route.request();
    if (request.method() !== "PUT" || !/"password"/.test(request.postData() ?? "")) return route.fallback();
    const now = { ...mode }, ask: { at: number; answered?: number } = { at: Date.now() }; asks.push(ask);
    if (now.never) return;
    if (now.after) await sleep(now.after);
    ask.answered = Date.now();
    if (!now.status) return route.fallback();
    return route.fulfill({ status: now.status, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json",
      body: JSON.stringify({ success: false, error: { code: RAW, message: RAW } }) }).catch(() => {});
  });
  await it.toCheckout(); await it.buy();
  await page.getByRole("button", { name: MAKE }).waitFor(); await it.quiet(1200);
  await page.locator("input:visible:not([type=password])").first().pressSequentially("Wexcombe", { delay: 10 });
  for (const one of await page.locator("input[type=password]:visible").all()) await one.pressSequentially(PASSWORD, { delay: 10 });
  return { page, asks, mode, eye: await Eye.on(page, MAKE, width < 768) };
}
type Account = Awaited<ReturnType<typeof account>>;
/** Where each sentence that was not there before stands: over or under the button, and how many px apart (letters to button). */
const beside = (a: Account, sentences: string[]) => a.page.evaluate(`(() => { const W = window.__t455, B = W.button.getBoundingClientRect(), want = ${JSON.stringify(sentences)};
  return W.nodes().filter(n => !W.button.contains(n) && want.includes(n.data.trim())).map(n => { const r = document.createRange(); r.selectNodeContents(n); const q = r.getBoundingClientRect(), c = getComputedStyle(n.parentElement);
    return n.data.trim() + " -> " + (q.top >= B.bottom ? "UNDER the button, " + (q.top - B.bottom).toFixed(1) + " px" : q.bottom <= B.top ? "OVER the button, " + (B.top - q.bottom).toFixed(1) + " px" : "beside or on the button")
      + ", colour " + c.color + ", size " + c.fontSize + ", in the window: " + (q.top >= 0 && q.bottom <= innerHeight); }); })()`) as Promise<string[]>;
/** One press; what the page shows until a new sentence has stood for a second or `ms` are over. */
async function pressAndLook(w: Walk, a: Account, how: string, ms: number, name: string, again = false) {
  const asked = a.asks.length, taps = (await a.eye.read()).taps.length;
  await a.eye.press();
  await came(async () => (await a.eye.read()).taps.length > taps, 2000);
  const tap = (await a.eye.read()).taps[taps]; if (tap === undefined) throw new Error("the press did not land on the button");
  await sleep(300);
  const early = (await a.eye.read()).log.at(-1)!;
  w.say(how, { "0.3 s later": { "the button shows a sign": early.on, marks: early.marks, "sentences left from before": fresh(await a.eye.read(), early) } });
  await picture(a.page, name + "-running", w.width);
  if (again) { await sleep(700); await a.eye.press(); w.say(how + ", and the button again while it runs", { requests: a.asks.length - asked, "sign still there": (await a.eye.read()).log.at(-1)!.on }); }
  // A sentence of its own, with the sign gone: the end of this press.
  await came(async () => { const s = await a.eye.read(), f = s.log.at(-1)!; return f.gone || !f.on && f.t > tap + 50 && fresh(s, f).length > 0; }, ms);
  await sleep(1000);
  const s = await a.eye.read(), last = s.log.at(-1)!, now = fresh(s, last), from = s.log.filter((f) => f.t > tap);
  const first = from.find((f) => now.length && now.every((x) => f.words.includes(x)) && !f.on);
  w.say(how + ", waited", { "new sentences": now, "stands there after ms": first ? first.t - tap : "never", "each look since the press": from.map((f) => `${f.t - tap} ms ${f.gone ? "button gone" : f.on ? "sign" : "no sign"}${fresh(s, f).length ? " + " + fresh(s, f).join(" / ").slice(0, 90) : ""}`).slice(0, 12),
    "requests of this press (ms after it, answered)": a.asks.slice(asked).map((x) => [x.at - tap, x.answered ? x.answered - tap : "no answer"]) });
  if (!last.gone && now.length) w.say(how + ", looked at the place of the sentence", await beside(a, now));
  await picture(a.page, name + "-sentence", w.width);
}
async function taken(w: Walk, a: Account, how: string) {
  a.mode.status = undefined; a.mode.never = false; a.mode.after = 0; const asked = a.asks.length, began = Date.now();
  await a.eye.press();
  const on = await came(async () => (await a.page.locator("body").innerText()).includes(AFTER_ACCOUNT), 12_000);
  w.say(how, { "next screen": on ? `came after ${Date.now() - began} ms` : "did not come", requests: a.asks.length - asked, "words there": (await a.page.locator("body").innerText()).slice(0, 200) });
  await picture(a.page, w.point + "-taken", w.width);
}
describe("by hand 7 and 8", () => {
  afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
  afterAll(closeBrowser, 30_000);
  for (const width of WIDTHS) {
    it(`7 refused every time with 400 ${width}`, async () => {
      const w = new Walk("7-refused400", width), a = await account(width, { status: 400 });
      await w.part("first press", () => pressAndLook(w, a, "the button, the app refuses (400) at once", 12_000, "7-refused400-1"));
      await w.part("second press", () => pressAndLook(w, a, "the button again, refused again", 12_000, "7-refused400-2"));
      await w.part("a password it takes", () => taken(w, a, "the button a third time, now the app takes the password"));
      w.end();
    }, LIMIT);
    it(`7 refused every time with 500 ${width}`, async () => {
      const w = new Walk("7-refused500", width), a = await account(width, { status: 500 });
      await w.part("first press", () => pressAndLook(w, a, "the button, the app answers 500 every time", 20_000, "7-refused500"));
      await w.part("a password it takes", () => taken(w, a, "the button again, now the app takes the password"));
      w.end();
    }, LIMIT);
    it(`8 refused after 3 s, pressed twice ${width}`, async () => {
      const w = new Walk("8-slow", width), a = await account(width, { status: 400, after: 3000 });
      await w.part("slow", () => pressAndLook(w, a, "the button, the app needs 3 s to refuse", 15_000, "8-slow", true));
      await w.part("a password it takes", () => taken(w, a, "the button again, now the app takes the password at once"));
      w.end();
    }, LIMIT);
    it(`8 no answer at all ${width}`, async () => {
      const w = new Walk("8-never", width), a = await account(width, { never: true });
      await w.part("never", () => pressAndLook(w, a, "the button, the app never answers", 22_000, "8-never"));
      await w.part("a password it takes", () => taken(w, a, "the button again, now the app takes the password at once"));
      w.end();
    }, LIMIT);
  }
});

/* ---------- 6: Make, Year and Model typed, no live list ---------- */
describe("by hand 6", () => {
  let stage: Stage;
  beforeAll(async () => { stage = await startStage(); }, 120_000);
  afterAll(async () => { await stage?.stop(); }, 60_000);
  const LINK = { vehicle_make_field: "make" }, FIELDS = ["make", "year", "model", "two", "three"];
  const cars = (name: string, second: Obj[], more: Obj[][] = []): FunnelSpec => ({ name, engine: "newer", cars: "none", fields: FIELDS, screens: [[TITLE, car("make"), SKIP], [TITLE, car("year", LINK), car("model", { ...LINK, vehicle_year_field: "year" }), ...second, SKIP], ...more] });
  const free = cars("hand car", [], [[TITLE, typed("three", true)]]), firm = cars("hand car held", [typed("two", true)]);
  for (const width of WIDTHS) for (const [name, spec] of [["Skip possible on screen 2", free], ["a required question on screen 2", firm]] as const) it(`6 ${name} ${width}`, async () => {
    const w = new Walk(spec === free ? "6-free" : "6-required", width), v = await stage.open(spec, width);
    try {
      const look = async () => { const s = await v.stored(); return { screen: await v.screen(), "Year box": await v.shows("year"), "Model box": await v.shows("model"), stored: { make: s.make ?? "", year: s.year ?? "", model: s.model ?? "" } }; };
      const out = (from: number) => v.sent().slice(from).map((r) => `partner ${r.partner} ${r.moment}: ` + FIELDS.map((f) => `${f}=${r.fields[f] ?? ""}`).join(" "));
      let from = 0;
      await w.part("the walk", async () => {
        await v.gives("make", "Toyota"); await v.presses("Continue"); await v.goes("2");
        await v.gives("year", "2023"); await v.gives("model", "Corolla"); await v.quiet();
        w.say("typed Toyota, Continue, typed 2023 and Corolla", { boxes: [await v.kind("year"), await v.kind("model")], ...await look() });
        await picture(v.page, w.point + "-1-typed", width);
        await v.presses("Back"); await v.goes("1"); await v.quiet();
        w.say("Back", { screen: await v.screen(), "Make box": await v.shows("make") });
        await v.enters("make"); await v.page.keyboard.press("Control+A"); await v.page.keyboard.press("Delete"); await v.leaves(); await v.quiet();
        w.say("emptied Make and left the box", { "Make box": await v.shows("make"), stored: await v.stored() });
        from = v.sent().length;
        await v.presses("Skip"); await v.goes("2"); await v.quiet();
        w.say("Skip", await look()); w.say("Skip, what the partners got since then", out(from));
        await picture(v.page, w.point + "-2-after-skip", width);
        await v.presses("Skip"); await v.page.waitForTimeout(900); await v.quiet();
        w.say("Skip a second time", { ...await look(), says: (await v.page.locator("body").innerText()).slice(0, 220) });
        await picture(v.page, w.point + "-3-second-skip", width);
        await v.types(spec === free ? "three" : "two", "Osprey"); await v.leaves(); await v.presses("Continue"); await v.ends();
        w.say("typed Osprey, Continue to the end", { lead: v.leads() }); w.say("everything the partners got after the first Skip", out(from));
      });
      if (v.errors.length) w.say("(page errors)", v.errors);
    } finally { await v.close(); }
    w.end();
  }, LIMIT);
});

/* ---------- 9 and 11: quick presses ---------- */
const TEN = (letter: string) => Array.from({ length: 10 }, (_, i) => `Answer ${letter}${i}`);
const LINE = "Two short lines stand here, so that the button below lies where the next screen has its answers. Nothing is asked on this screen yet.";
const shared = (...r: Rect[]): number[] | undefined => {
  const x = Math.max(...r.map((b) => b.x)), y = Math.max(...r.map((b) => b.y)), x2 = Math.min(...r.map((b) => b.x + b.w)), y2 = Math.min(...r.map((b) => b.y + b.h));
  return x2 - x >= 6 && y2 - y >= 6 ? [Math.round((x + x2) / 2), Math.round((y + y2) / 2)] : undefined;
};
const middle = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2];
const backRect = async (v: Visitor): Promise<Rect> => { const b = (await v.page.locator("[data-lg-back]").filter({ visible: true }).first().boundingBox())!; return { x: b.x, y: b.y, w: b.width, h: b.height }; };
describe("by hand 9 and 11", () => {
  let ground: Ground;
  const made = new Map<string, Promise<string>>(), spots = new Map<string, number[] | undefined>();
  const once = (name: string, make: () => Promise<string>) => { if (!made.has(name)) made.set(name, make()); return made.get(name)!; };
  beforeAll(async () => { ground = await openGround(); }, 180_000);
  afterEach(async () => { await ground?.closeVisits(); });
  afterAll(async () => { await ground?.stop(); }, 60_000);
  const taps = (engine: Engine) => once("taps " + engine, () => ground.funnel({ engine, end: "thank you", screens: [
    [title("W1"), text("t_one", LINE), go], [title("W2"), text("t_one", LINE), go], [title("P1"), pick("pick_one", TEN("a"), true)], [title("P2"), pick("pick_two", TEN("b"), true)], [title("T1"), box("FreeTextQuestion", "note"), go]] }));
  const five = (engine: Engine) => once("five " + engine, () => ground.funnel({ engine, screens: ["W1", "W2", "W3", "W4", "W5"].map((n) => [title(n), text("t_one", LINE), go]) }));
  const now = async (v: Visitor) => { const s = await v.rests(500); return { screen: s.screen, marked: s.shown, stored: await v.stored() }; };
  /** The page's own record of the presses since `from`. */
  const hits = async (v: Visitor, from: number) => { const c = (await v.clicks()).slice(from); return c.map((h) => `+${Math.round(h.at - c[0]!.at)} ms ${h.on}`).join(", then "); };
  /** A place that Continue on W2, an answer on P1 and an answer on P2 share. */
  async function place(engine: Engine, width: Width) {
    const key = engine + width; if (spots.has(key)) return spots.get(key);
    const v = await ground.visit(await taps(engine), engine, width);
    await v.press("Continue"); await v.comes("W2"); await v.rests(400); const c = await v.rect("Continue"); await v.press("Continue");
    await v.comes("P1"); await v.rests(400); const p1 = await v.choices(); await v.sincePress(700); await v.press("Answer a0"); await v.comes("P2"); await v.rests(400);
    let at: number[] | undefined;
    for (const one of p1) for (const two of await v.choices()) at ??= shared(c, one, two);
    await v.close(); spots.set(key, at); return at;
  }

  for (const [engine, width] of PLACES_9) for (const gaps of [[60, 180, 320], [450, 700]]) it(`9 double tap ${engine} ${width} ${gaps}`, async () => {
    const w = new Walk(`9-taps-${engine}`, width), x = await place(engine, width);
    w.say("(looked for one place that is Continue on W2 and an answer on P1 and P2)", x ?? "none");
    for (const gap of gaps) await w.part(`twice after ${gap} ms`, async () => {
      if (!x) throw new Error("no shared place");
      const v = await ground.visit(await taps(engine), engine, width);
      await v.press("Continue"); await v.comes("W2"); await v.rests(400); await v.sincePress(700);
      let how = await v.twice(x, gap), s = await now(v);
      w.say(`Continue on W2 twice at one place, ${gap} ms apart`, { landed: how, ...s });
      await picture(v.page, `9-continue-${engine}-${gap}`, width);
      if (s.screen === "P1") {
        await v.sincePress(700); how = await v.twice(x, gap); s = await now(v);
        w.say(`an answer on P1 twice at one place, ${gap} ms apart`, { landed: how, ...s });
        await picture(v.page, `9-answer-${engine}-${gap}`, width);
      }
      await v.close();
    });
    w.end();
  }, LIMIT);

  for (const [engine, width] of PLACES) {
    it(`9 presses on Back ${engine} ${width}`, async () => {
      const w = new Walk(`9-back-${engine}`, width);
      for (const [times, gap] of [[2, 180], [4, 300]] as const) await w.part(`${times} presses on Back`, async () => {
        const v = await ground.visit(await five(engine), engine, width);
        for (const n of ["W2", "W3", "W4", "W5"]) { await v.press("Continue"); await v.comes(n); await v.rests(300); await v.sincePress(700); }
        const p = middle(await backRect(v)), from = (await v.clicks()).length, began = Date.now();
        for (let i = 0; i < times; i++) { await sleep(Math.max(0, began + i * gap - Date.now())); await v.at(p); }
        const s = await now(v);
        w.say(`Back on W5 ${times} times, ${gap} ms apart`, { landed: await hits(v, from), ...s });
        await picture(v.page, `9-back${times}-${engine}`, width); await v.close();
      });
      w.end();
    }, LIMIT);

    it(`9 Back, then a tap where an answer lies ${engine} ${width}`, async () => {
      const w = new Walk(`9-back-answer-${engine}`, width);
      for (const back of ["below_card", "in_card", "footer"]) {
        const slug = await once(`onto ${engine} ${back}`, () => ground.funnel({ engine, back, end: "thank you", screens: [[title("P1"), pick("pick_one", TEN("a"), true)], [title("W2"), text("t_one", LINE), go], [title("T1"), box("FreeTextQuestion", "note"), go]] }));
        const onW2 = async () => { const v = await ground.visit(slug, engine, width); await v.press("Answer a0"); await v.comes("W2"); await v.rests(400); await v.sincePress(700); return v; };
        const v = await onW2(), b = await backRect(v); await v.pressBack(); await v.comes("P1"); await v.rests(400);
        const at = (await v.choices()).filter((one) => one.text !== "Answer a0").map((one) => shared(b, one)).find(Boolean); await v.close();
        if (!at) { w.say(`(Back ${back}: looked whether an answer of P1 lies under Back)`, "none"); continue; }
        for (const gap of [150, 300, 1000]) await w.part(`Back and ${gap} ms later`, async () => {
          const u = await onW2(), how = await u.twice(at, gap), s = await now(u);
          w.say(`Back (${back}) on W2, and ${gap} ms later the same place, where P1 has an answer`, { landed: how, ...s });
          await picture(u.page, `9-back-answer-${engine}-${gap}`, width); await u.close();
        });
        break;
      }
      w.end();
    }, LIMIT);

    it(`9 a link and a typing box right after a move, Enter right after a tap ${engine} ${width}`, async () => {
      const w = new Walk(`9-after-${engine}`, width);
      if (engine === "newer") await w.part("a link right after a move", async () => {
        const linked = text("t_link", "Before you go on you can read our privacy page"); linked.props.dyn = { linked_words: { links: [{ words: "privacy page", url: "https://elsewhere.example/privacy" }] } };
        const v = await ground.visit(await once("link", () => ground.funnel({ engine, screens: [[title("P1"), pick("pick_one", TEN("a"), true)], [title("X1"), linked, go], [title("Z1"), text("t_one", LINE), go]] })), engine, width), tabs: string[] = [];
        await v.page.context().route("https://elsewhere.example/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><p>PRIVACY</p>" }));
        v.page.context().on("page", (p) => { void p.waitForURL(/elsewhere/).catch(() => undefined).then(() => tabs.push(p.url())); });
        await v.press("Answer a0"); await v.comes("X1"); await v.rests(400); const b = (await v.page.locator("a[href*='elsewhere.example']").filter({ visible: true }).first().boundingBox())!;
        await v.pressBack(); await v.comes("P1"); await v.rests(400); await v.sincePress(700);
        const from = (await v.clicks()).length; await v.press("Answer a1"); await v.sincePress(250); await v.at([b.x + b.width / 2, b.y + b.height / 2]);
        await came(() => tabs.length, 3000); await v.page.bringToFront();
        w.say("an answer, and 250 ms later the link on the next screen", { landed: await hits(v, from), "tabs opened": tabs, screen: (await v.see()).screen }); await v.close();
      });
      const slug = await once("typing " + engine, () => ground.funnel({ engine, screens: [[title("P1"), pick("pick_one", TEN("a"), true)], [title("X1"), box("FreeTextQuestion", "note"), go], [title("Z1"), text("t_one", LINE), go], [title("Z2"), text("t_one", LINE), go], [title("Z3"), text("t_one", LINE), go]] }));
      await w.part("a typing box right after a move", async () => {
        const v = await ground.visit(slug, engine, width); await v.press("Answer a0"); await v.comes("X1"); await v.rests(400);
        const b = (await v.page.locator("input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea").filter({ visible: true }).first().boundingBox())!;
        await v.pressBack(); await v.comes("P1"); await v.rests(400); await v.sincePress(700);
        const from = (await v.clicks()).length; await v.press("Answer a1"); await v.sincePress(250); await v.at([b.x + b.width / 2, b.y + b.height / 2]); await v.page.keyboard.type("Al");
        const focus = await v.page.evaluate("document.activeElement.tagName + ' holds ' + (document.activeElement.value ?? '')");
        w.say("an answer, 250 ms later the box on the next screen, then the keys A and l", { landed: await hits(v, from), focus, ...await now(v) });
        await picture(v.page, `9-box-${engine}`, width);
        const at = (await v.clicks()).length; await v.press("Continue"); await sleep(80); await v.page.keyboard.press("Enter");
        w.say("Continue, and Enter 80 ms later", { landed: await hits(v, at), ...await now(v) }); await v.close();
      });
      for (const wait of [80, 600]) await w.part(`Enter ${wait} ms after a tap`, async () => {
        const v = await ground.visit(await five(engine), engine, width); const from = (await v.clicks()).length;
        await v.press("Continue"); await sleep(wait); await v.page.keyboard.press("Enter");
        w.say(`Continue on W1, and Enter ${wait} ms later`, { landed: await hits(v, from), focus: await v.page.evaluate("document.activeElement.tagName + ' ' + (document.activeElement.textContent ?? '').trim().slice(0, 40)"), ...await now(v) }); await v.close();
      });
      w.end();
    }, LIMIT);

    it(`11 Continue twice before the script runs ${engine} ${width}`, async () => {
      const w = new Walk(`11-early-${engine}`, width);
      for (const gap of [300, 1000]) await w.part(`twice, ${gap} ms apart`, async () => {
        const v = await ground.visit(await five(engine), engine, width, true), p = middle(await v.rect("Continue")), from = (await v.clicks()).length;
        await v.at(p); await v.sincePress(gap); await v.at(p); await sleep(700);
        const held = await v.see();
        w.say(`Continue on W1 twice, ${gap} ms apart, the script not there yet`, { landed: await hits(v, from), screen: held.screen, "busy marks": await v.page.evaluate(`[...document.querySelectorAll("[aria-busy=true],[data-loading=true]")].filter(e => e.checkVisibility()).length`) });
        await picture(v.page, `11-held-${engine}-${gap}`, width);
        await v.release();
        w.say("nothing more; the script comes and runs", await now(v));
        await picture(v.page, `11-ran-${engine}-${gap}`, width);
        await v.press("Continue"); w.say("then one ordinary Continue", { ...await now(v), way: v.path, events: v.told().filter((e) => /continue/.test(e)).length + " continue events" });
        await v.close();
      });
      w.end();
    }, LIMIT);
  }

  for (const width of WIDTHS) it(`9 Skip twice newer ${width}`, async () => {
    const w = new Walk("9-skip", width), skip: Obj = { type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } };
    const slug = await once("skips", () => ground.funnel({ engine: "newer", screens: [...["one", "two", "three"].map((n, i) => [title("K" + (i + 1)), { ...box("FreeTextQuestion", "note_" + n), required: false }, go, skip]), [title("K4"), text("t_one", LINE), go]] }));
    for (const gap of [60, 180, 320, 700]) await w.part(`Skip twice, ${gap} ms`, async () => {
      const v = await ground.visit(slug, "newer", width); await v.rests(400); const how = await v.twice(middle(await v.rect("Skip")).map(Math.round), gap);
      w.say(`Skip on K1 twice, ${gap} ms apart`, { landed: how, ...await now(v) }); await picture(v.page, `9-skip-${gap}`, width); await v.close();
    });
    w.end();
  }, LIMIT);
});
