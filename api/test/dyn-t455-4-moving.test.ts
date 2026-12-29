// T455.2-9, -10, -12 (contract X93 (9), (11), (13); section 4 "The flow", "The events"): one press moves one screen on and
// nobody's answer is recorded; nothing jumps while the page opens; Back from the end shows the last screen with its answer.
// Written blind, from the page's table. Real funnels, the real visitor page in Chromium, 390 by touch and 1280 by mouse.
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { box, go, Lines, openGround, pick, text, title, type End, type Engine, type Ground, type Rect, type View, type Visitor, type Width } from "./helpers/dyn-t455-d";

const LIMIT = 220_000, WIDTHS: Width[] = [390, 1280], ENGINES: Engine[] = ["older", "newer"];
let ground: Ground;
const funnels = new Map<string, Promise<string>>();
const once = (name: string, make: () => Promise<string>) => { if (!funnels.has(name)) funnels.set(name, make()); return funnels.get(name)!; };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const sorted = (a: string[]) => [...a].sort();
beforeAll(async () => { ground = await openGround(); }, 180_000);
afterEach(async () => { await ground?.closeVisits(); });
afterAll(async () => { await ground?.stop(); }, 60_000);

/* ---------- T455.2-9 ---------- */
const TEN = (letter: string) => Array.from({ length: 10 }, (_, i) => `Answer ${letter}${i}`);
const LINE = "Two short lines stand here, so that the button below lies where the next screen has its answers. Nothing is asked on this screen yet.";
const taps = (engine: Engine) => once("taps " + engine, () => ground.funnel({ engine, end: "thank you", screens: [
  [title("W1"), text("t_one", LINE), go], [title("W2"), text("t_one", LINE), go],
  [title("P1"), pick("pick_one", TEN("a"), true)], [title("P2"), pick("pick_two", TEN("b"), true)],
  [title("T1"), box("FreeTextQuestion", "note"), go]] }));
/** The middle of what all these boxes share, or nothing. */
function shared(...r: Rect[]): number[] | undefined {
  const x = Math.max(...r.map((b) => b.x)), y = Math.max(...r.map((b) => b.y)), x2 = Math.min(...r.map((b) => b.x + b.w)), y2 = Math.min(...r.map((b) => b.y + b.h));
  return x2 - x >= 6 && y2 - y >= 6 ? [Math.round((x + x2) / 2), Math.round((y + y2) / 2)] : undefined;
}
const value = (answer: string) => answer.toLowerCase().replace(/\W+/g, "_");
/** From the typed screen to the end. */
async function finish(v: Visitor) { await v.types("Tamberlyn"); await v.press("Continue"); await v.comes("end"); await v.quiet(); }

async function doubleTap(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9", width), slug = await taps(engine), PATH = ["W1", "W2", "P1", "P2", "T1", "end"];
  let next: number[] | undefined, same: number[] | undefined, a = "", b = "", usual: { told: string[]; path: string[]; leads: unknown[] } | undefined;

  await c.part("an ordinary visit", async () => {
    const v = await ground.visit(slug, engine, width);
    await v.rests(); const c1 = await v.rect("Continue"); await v.press("Continue");
    await v.comes("W2"); await v.rests(); const c2 = await v.rect("Continue"); await v.press("Continue");
    await v.comes("P1"); await v.rests(); const p1 = await v.choices(); await v.press("Answer a0");
    await v.comes("P2"); await v.rests(); const p2 = await v.choices(); await v.press("Answer b0");
    await v.comes("T1"); await v.rests(); await finish(v);
    same = shared(c1, c2);
    for (const one of p1) for (const two of p2) { const at = shared(c2, one, two); if (at && !next) { next = at; a = one.text; b = two.text; } }
    c.ok("an answer of the next screen lies under the finger", "a place that Continue on W2, an answer on P1 and an answer on P2 share", !!next,
      next ? `${next} | Continue ${JSON.stringify(c2)} | ${a} | ${b}` : { c2, p1: p1.slice(0, 5) });
    c.is("ordinary visit: screens", PATH, v.path);
    c.is("ordinary visit: the partner's lead", [{ pick_one: "answer_a0", pick_two: "answer_b0", note: "Tamberlyn" }], v.leads());
    usual = { told: v.told(), path: v.path, leads: v.leads() };
    c.note("ordinary visit: the events", usual.told);
    await v.close();
  });
  if (!next) return c.end();
  const x = next;

  await c.part("fast single presses", async () => {
    const v = await ground.visit(slug, engine, width), began = Date.now();
    for (const [words, comes] of [["Continue", "W2"], ["Continue", "P1"], ["Answer a0", "P2"], ["Answer b0", "T1"]] as const) { await v.sincePress(450); await v.press(words); await v.comes(comes); }
    c.note("four presses, each 450 ms after the one before, took", Date.now() - began + " ms");
    await finish(v);
    c.is("fast single presses: screens", PATH, v.path);
    c.is("fast single presses: the lead is that of the ordinary visit", usual?.leads, v.leads());
    c.is("fast single presses: the events are those of the ordinary visit", sorted(usual?.told ?? []), sorted(v.told()));
    await v.close();
  });

  await c.part("deliberate presses at one place", async () => {
    const v = await ground.visit(slug, engine, width);
    await v.press("Continue"); await v.comes("W2"); await v.rests();
    c.ok("at rest on W2 the place is Continue", "button Continue on W2", (await v.under(x)).startsWith("button Continue"), await v.under(x));
    await v.at(x); await v.comes("P1"); await v.sincePress(700);
    c.ok("at rest on P1 the same place is an answer", a, (await v.under(x)).includes(a), await v.under(x));
    await v.at(x); await v.comes("P2"); await v.sincePress(700);
    c.ok("at rest on P2 the same place is an answer", b, (await v.under(x)).includes(b), await v.under(x));
    await v.at(x); await v.comes("T1"); await finish(v);
    c.is("a press 700 ms later on the answer counts: screens", PATH, v.path);
    c.is("a press 700 ms later on the answer counts: the lead", [{ pick_one: value(a), pick_two: value(b), note: "Tamberlyn" }], v.leads());
    await v.close();
  });

  for (const gap of [60, 150, 300]) {
    const at = `second press after ${gap} ms`;
    let v: Visitor | undefined;
    /** A clean visit that stands at rest on this screen, reached by single presses. */
    const on = async (screen: "W1" | "W2" | "P1") => {
      await v?.close(); v = await ground.visit(slug, engine, width);
      if (screen !== "W1") { await v.press("Continue"); await v.comes("W2"); await v.rests(); }
      if (screen === "P1") { await v.press("Continue"); await v.comes("P1"); await v.rests(); }
      return v;
    };
    await c.part(at + ", Continue over Continue", async () => {
      if (!same) return c.note(at + ", Continue over Continue", "the two buttons share no place");
      const w = await on("W1"), hit = await w.twice(same, gap), now = await w.rests();
      c.note(at + ", Continue over Continue: the presses", hit);
      c.is(at + ", Continue over Continue: one screen on", "W2", now.screen);
    });
    await c.part(at + ", Continue over an answer", async () => {
      const w = v && (await v.see()).screen === "W2" ? v : await on("W2"), from = w.events.length;
      const hit = await w.twice(x, gap), now = await w.rests(); await w.quiet();
      c.note(at + ", Continue over an answer: the presses", hit);
      c.is(at + ", Continue over an answer: one screen on", "P1", now.screen);
      c.is(at + ", Continue over an answer: nothing is marked", [], now.shown);
      c.is(at + ", Continue over an answer: nothing is stored", {}, await w.stored());
      c.is(at + ", Continue over an answer: no answer is told", [], w.told(from).filter((e) => /^answer/.test(e)));
      c.is(at + ", Continue over an answer: Continue is told once", 1, w.told(from).filter((e) => /^continue_click/.test(e)).length);
      if (gap === 150) await w.picture("9-after-double");
    });
    await c.part(at + ", an answer that moves on over an answer", async () => {
      const clean = v && (await v.see()).screen === "P1" && !Object.keys(await v.stored()).length;
      const w = clean ? v! : await on("P1"), from = w.events.length;
      const hit = await w.twice(x, gap), now = await w.rests(); await w.quiet();
      c.note(at + ", an answer over an answer: the presses", hit);
      c.is(at + ", an answer over an answer: one screen on", "P2", now.screen);
      c.is(at + ", an answer over an answer: nothing is marked on the next", [], now.shown);
      c.is(at + ", an answer over an answer: only the first is stored", { pick_one: value(a) }, await w.stored());
      c.is(at + ", an answer over an answer: only the first is told", ["pick_one"], [...new Set(w.told(from).filter((e) => /^answer/.test(e)).map((e) => e.split(" ")[1]!))]);
      if (now.screen !== "P2" || gap !== 150) return;
      await w.at(x); await w.comes("T1"); await finish(w);
      c.is(at + ", then on to the end: the lead", [{ pick_one: value(a), pick_two: value(b), note: "Tamberlyn" }], w.leads());
      c.is(at + ", then on to the end: screens", PATH, w.path);
      const kinds = (t: string[]) => sorted(t.map((e) => e.split(" ")[0]!));
      c.is(at + ", then on to the end: no event more or less than an ordinary visit", kinds(usual?.told ?? []), kinds(w.told()));
    });
    await v?.close();
  }
  c.end();
}

/* ---------- T455.2-10 ---------- */
const PLACES = ["in_card", "in_header", "under_header_left", "beside_progress", "below_card", "footer"];
const jump = (engine: Engine, back: string) => once(`jump ${engine} ${back}`, () => ground.funnel({ engine, back, screens: [
  [title("J1"), pick("pick_one", ["Harbor view", "Meadow view", "Hilltop view"], false), go], [title("J2"), box("FreeTextQuestion", "note"), go]] }));
/** What stood in both pictures and stands elsewhere now, or has another height. */
const moved = (was: View, is: View) => Object.keys(was.places).filter((k) => k in is.places && k !== "words Back" && [0, 1, 3].some((i) => Math.abs(was.places[k]![i]! - is.places[k]![i]!) > 0.5))
  .map((k) => `${k} ${[0, 1, 3].map((i) => Math.round(10 * (is.places[k]![i]! - was.places[k]![i]!)) / 10).join("/")}`);

async function backJump(engine: Engine, width: Width) {
  const c = new Lines("T455.2-10", width);
  const walk = async (v: Visitor, where: string, first: View) => {
    await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); const two = await v.rests();
    c.is(where + ": Back is there on the second screen", true, two.back);
    if (!two.back) return;
    await v.pressBack(); await v.comes("J1"); const again = await v.rests(); await v.quiet();
    c.is(where + ": Back leads to the first screen, its answer marked", ["J1", ["Meadow view"]], [again.screen, again.shown]);
    c.is(where + ": Back is gone again on the first screen", false, again.back);
    c.is(where + ": the first screen stands where it stood", [], moved(first, again));
  };
  for (const place of PLACES) await c.part(place, async () => {
    const slug = await jump(engine, place), v = await ground.visit(slug, engine, width, true);
    await sleep(500);
    const early = await v.see(); await v.picture("10-held-" + place);
    c.is(place + ": Back before the script runs", false, early.back);
    await v.release();
    const late = await v.rests(), frames = (await v.frames()).filter((f) => f.screen === "J1"), span = (k: "card" | "head") => Math.round(10 * (Math.max(...frames.map((f) => f[k])) - Math.min(...frames.map((f) => f[k])))) / 10;
    c.is(place + ": Back after the script ran", false, late.back);
    c.is(place + ": what moved as the script ran (left/top/height)", [], moved(early, late));
    c.ok(place + ": card and headline from the first paint on, px between their highest and lowest place", "0", span("card") <= 0.5 && span("head") <= 0.5, `${span("card")} and ${span("head")}`);
    c.note(place + ": each change from the first paint on", frames.map((f) => `${f.at} ms card ${f.card} headline ${f.head} Back ${f.back ? "seen" : "not seen"}`).join("; ") + ` | layout shift ${(await v.shift()).toFixed(4)}`);
    await walk(v, place, late);
    if (place === "in_card" || place === "in_header") {
      const o = await ground.visit(slug, engine, width), first = await o.rests();
      c.is(place + ": an ordinary visit stands at the same places", [], moved(first, late));
      await walk(o, place + ", ordinary visit", first);
      c.is(place + ": screens as in an ordinary visit", o.path, v.path);
      c.is(place + ": stored as in an ordinary visit", await o.stored(), await v.stored());
      c.is(place + ": events as in an ordinary visit", o.told(), v.told());
      await o.press("Continue"); await o.comes("J2"); await o.quiet(); await o.page.reload();
      const loaded = await o.rests();
      c.is(place + ": after a reload on the second screen it is still there, with Back", ["J2", true], [loaded.screen, loaded.back]);
      await o.close();
    }
    await v.close();
  });
  c.end();
}

/* ---------- T455.2-12 ---------- */
const end = (engine: Engine, kind: End) => once(`end ${engine} ${kind}`, () => ground.funnel({ engine, end: kind, moments: engine === "newer", screens: [
  [title("E1"), pick("pick_one", ["Harbor view", "Meadow view"], false), go], [title("E2"), box("NumberInputQuestion", "how_many"), go],
  kind === "offers" ? [title("E3"), pick("pick_two", ["Lower road", "Upper road"], false), go] : [title("E3"), box("FreeTextQuestion", "note"), go]] }));

async function fromEnd(engine: Engine, width: Width, kind: End) {
  const c = new Lines("T455.2-12", width), slug = await end(engine, kind), last = kind === "offers" ? "Upper road" : "Tamberlyn";
  const GIVEN: Record<string, string> = { E1: "Meadow view", E2: "42", E3: last };
  /** A visit through to the end; what stood on each screen just before Continue, and at the end. */
  const through = async () => {
    const v = await ground.visit(slug, engine, width), stood: Record<string, View> = {};
    for (const [screen, given] of Object.entries(GIVEN)) {
      await v.comes(screen); await v.rests();
      if (await v.page.locator("[data-lg-choice]").filter({ visible: true }).count()) await v.press(given); else await v.types(given);
      stood[screen] = await v.rests(500); await v.press("Continue");
    }
    await v.comes("end"); stood.end = await v.rests(1000); await v.quiet();
    return { v, stood, told: v.events.length, leads: v.leads().length, moments: v.moments().length, auctions: v.auctions, kept: await v.stored() };
  };
  type Through = Awaited<ReturnType<typeof through>>;
  /** Continue until the end stands there, at most three times; the screens that came. */
  const onward = async (v: Visitor) => {
    const came: string[] = [];
    for (let i = 0; i < 3; i++) { const from = (await v.see()).screen; if (from === "end" || from === "nothing") break; await v.press("Continue").catch(() => undefined); const now = await v.rests(900); came.push(now.screen); if (now.screen === from) break; }
    return came;
  };
  const back = async (t: Through, what: string, screen: string) => {
    const now = await t.v.browserBack(), was = t.stood[screen]!;
    c.is(`${what}: the screen`, screen, now.screen);
    c.is(`${what}: its answer`, [GIVEN[screen]], now.shown);
    c.is(`${what}: nothing of the end stands with it (words more, words less than before)`, [[], []], [now.words.filter((w) => !was.words.includes(w)), was.words.filter((w) => !now.words.includes(w))]);
    c.is(`${what}: the stored answers stay`, t.kept, await t.v.stored());
    return now;
  };
  const unchanged = async (t: Through, what: string) => {
    const now = await t.v.rests(1000); await t.v.quiet();
    c.is(`${what}: the end as it was`, [t.stood.end!.screen, sorted(t.stood.end!.words)], [now.screen, sorted(now.words)]);
    c.is(`${what}: new leads to partners`, [], t.v.leads().slice(t.leads));
    c.is(`${what}: the funnel is told complete no second time`, [], t.v.told(t.told).filter((e) => /^quote_complete/.test(e)));
    c.is(`${what}: no answer is told again`, [], t.v.told(t.told).filter((e) => /^answer/.test(e)));
    c.is(`${what}: a partner of the moments hears no answer and no end again`, [], t.v.moments().slice(t.moments).filter((m) => /^(answer|quote_completed)/.test(m)));
    c.note(`${what}: everything new since the end`, { events: t.v.told(t.told), moments: t.v.moments().slice(t.moments), auctionRequests: t.v.auctions - t.auctions, errors: t.v.errors });
  };

  await c.part("Back once, then Continue", async () => {
    const t = await through();
    c.is("an ordinary visit: the leads", 1, t.leads);
    c.note("an ordinary visit: the end", { words: t.stood.end!.words, back: t.stood.end!.back, stored: t.kept, moments: t.v.moments(), events: t.v.told() });
    c.ok("an ordinary visit: the end can be read", kind === "offers" ? "the partner's cards" : kind === "thank you" ? "We will call you" : "words of a last page",
      kind === "last page" ? t.stood.end!.words.length > 0 : t.stood.end!.words.join(" ").includes(kind === "offers" ? "Harborline Cover" : "We will call you"), t.stood.end!.words);
    await t.v.picture("12-end-" + kind.replace(" ", "-"));
    if (engine === "older") {
      const now = await t.v.browserBack();
      if (!now.url.includes("/lg/")) {
        c.ok("the older engine: the browser's Back leaves the page", "the page before the funnel", now.url.endsWith("/before-the-funnel"), now.url);
        return c.notHere(`the older engine makes no step in the browser's history: Back from the end shows ${now.words.join(" ")}; its own Back button at the end: ${t.stood.end!.back ? "seen" : "not seen"}`);
      }
      return c.ok("the older engine: the browser's Back leaves the page", "the page before the funnel", false, now.url + " " + now.screen);
    }
    await back(t, "Back once", "E3"); await t.v.picture("12-back-once-" + kind.replace(" ", "-"));
    c.is("Back once, Continue: what comes", ["end"], await onward(t.v));
    await unchanged(t, "Back once, Continue");
    await t.v.close();
  });
  if (engine === "older") return c.end();
  await c.part("Back to the first screen, then Continue", async () => {
    const t = await through();
    await back(t, "Back, first of three", "E3"); await back(t, "Back, second of three", "E2"); await back(t, "Back, third of three", "E1");
    c.is("Back to the first, Continue: what comes", ["E2", "E3", "end"], await onward(t.v));
    await unchanged(t, "Back to the first, Continue");
    await t.v.close();
  });
  await c.part("Back once, another answer", async () => {
    const t = await through(), now = await t.v.browserBack(), other: Record<string, string> = { E1: "Harbor view", E2: "57", E3: kind === "offers" ? "Lower road" : "Marigold" };
    if (!other[now.screen]) return c.note("another answer after the end", "no question stands there: " + now.screen);
    if (now.screen === "E1" || (now.screen === "E3" && kind === "offers")) await t.v.press(other[now.screen]!); else await t.v.types(other[now.screen]!);
    const came = await onward(t.v); await t.v.quiet();
    c.note(`NOT JUDGED (the owner's question, X93 (14)): another answer on ${now.screen} after the end`, { came, leads: t.v.leads().slice(t.leads), stored: await t.v.stored(), auctionRequests: t.v.auctions - t.auctions, moments: t.v.moments().slice(t.moments), events: t.v.told(t.told) });
    await t.v.close();
  });
  c.end();
}

describe("T455 moving between visitor screens", { timeout: LIMIT }, () => {
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 double tap ${engine} ${width}`, () => doubleTap(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-10 back jump ${engine} ${width}`, () => backJump(engine, width));
  for (const width of WIDTHS) for (const kind of ["last page", "thank you", "offers"] as const) it(`T455.2-12 back from the end, ${kind}, newer ${width}`, () => fromEnd("newer", width, kind));
  for (const width of WIDTHS) it(`T455.2-12 back from the end, older ${width}`, () => fromEnd("older", width, "thank you"));
});
