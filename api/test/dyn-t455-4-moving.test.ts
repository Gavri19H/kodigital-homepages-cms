// T455.2-9, -10, -12 (contract X93 (9), (11), (13); section 4 "The flow", "The events"): one press moves one screen on and
// nobody's answer is recorded; nothing jumps while the page opens; Back from the end shows the last screen with its answer.
// Written blind, from the page's table. Real funnels, the real visitor page in Chromium, 390 by touch and 1280 by mouse.
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { box, go, Lines, openGround, pick, text, title, type Came, type End, type Engine, type Ground, type Obj, type Rect, type View, type Visitor, type Width } from "./helpers/dyn-t455-d";
import { recordedPage } from "./helpers/recorded-page";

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
    const v = await ground.visit(slug, engine, width), began = Date.now(), after: number[] = [];
    let stood = 0;
    for (const [words, comes] of [["Continue", "W2"], ["Continue", "P1"], ["Answer a0", "P2"], ["Answer b0", "T1"]] as const) {
      await v.sincePress(450); if (stood) after.push(Date.now() - stood);
      await v.press(words); await v.comes(comes); stood = Date.now();
    }
    c.note("four presses, each 450 ms after the one before, took", Date.now() - began + " ms");
    await finish(v);
    c.is(`a visitor's fastest deliberate press here comes 450 ms after the press before (${after.join(", ")} ms after the new screen stood): no answer is lost`,
      ["answer_a0", "answer_b0"], v.leads().flatMap((l) => [l.pick_one, l.pick_two]));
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
      const w = v && (await v.see()).screen === "W2" ? v : await on("W2"); await w.quiet(); const from = w.events.length;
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
      const w = clean ? v! : await on("P1"); await w.quiet(); const from = w.events.length;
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
/** The top of the card in px: [a first screen without Back; a screen with Back], from settled ordinary pages in this very browser, for
 *  letters are as high as the machine's fonts. A funnel without Back is the measure; Back's own line above the card takes 44 px (52
 *  under the header), below the card and in the footer it takes none. Beside the header or the progress bar the row keeps its height
 *  either way: there the settled screen with Back is the measure for every moment. */
/** The same numbers as the version before draws them, fixed, so that a card that stands higher or lower at EVERY moment is seen too: measured
 *  on the start version at 390 and 1280 (there all of it lies 8 lower). They differ by engine (in_header), not by machine. */
const BEFORE: Record<Engine, Record<string, [number, number]>> = {
  older: { in_card: [64, 108], under_header_left: [64, 116], below_card: [64, 64], footer: [64, 64], in_header: [116, 116], beside_progress: [100, 100] },
  newer: { in_card: [64, 108], under_header_left: [64, 116], below_card: [64, 64], footer: [64, 64], in_header: [108, 108], beside_progress: [100, 100] } };
/** Each place's settled card tops, measured in this trial, against the fixed ones. */
const asBefore = (c: Lines, engine: Engine, width: Width, saw: Record<string, [number, number]>) => { for (const place of PLACES) {
  const want = BEFORE[engine][place]!.map((px) => px + (width === 1280 ? 8 : 0)), is = saw[place]!;
  c.ok(`${place}, ${engine} engine: the settled card's top without and with Back, as the version before draws it`, want.join(" and ") + " px", want.every((px, i) => Math.abs(px - is[i]!) < 1), is.join(" and ") + " px");
} };
const LINE_OF_BACK: Record<string, number> = { in_card: 44, under_header_left: 52, below_card: 0, footer: 0 };
const measured = new Map<string, Promise<Record<string, [number, number]>>>();
const cards = (engine: Engine, width: Width) => { const name = engine + width; if (!measured.has(name)) measured.set(name, measure(engine, width)); return measured.get(name)!; };
async function measure(engine: Engine, width: Width) {
  const out: Record<string, [number, number]> = {};
  const off = await ground.visit(await jump(engine, "off"), engine, width), bare = (await off.rests()).places.card![1]!; await off.close();
  for (const [place, room] of Object.entries(LINE_OF_BACK)) out[place] = [bare, bare + room];
  for (const place of ["in_header", "beside_progress"]) {
    const v = await ground.visit(await jump(engine, place), engine, width); await v.rests();
    await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); const top = (await v.rests()).places.card![1]!; out[place] = [top, top]; await v.close();
  }
  process.stdout.write(`T455 | T455.2-10 | NOTE card tops measured here, ${engine} ${width} | ${JSON.stringify(out)}\n`);
  return out;
}
/** Places where Back has a line of its own: without Back the page is the page of a funnel that has none. */
const OWN_LINE = ["in_card", "under_header_left", "below_card", "footer"];
/** What stood in both pictures and stands elsewhere now, or has another height. */
const moved = (was: View, is: View) => Object.keys(was.places).filter((k) => k in is.places && k !== "words Back" && [0, 1, 3].some((i) => Math.abs(was.places[k]![i]! - is.places[k]![i]!) > 0.5))
  .map((k) => `${k} ${[0, 1, 3].map((i) => Math.round(10 * (is.places[k]![i]! - was.places[k]![i]!)) / 10).join("/")}`);

async function backJump(engine: Engine, width: Width) {
  const c = new Lines("T455.2-10", width); const CARD = await cards(engine, width); asBefore(c, engine, width, CARD);
  const top = (what: string, place: string, withBack: 0 | 1, is: View) => {
    const want = CARD[place]![withBack], saw = is.places.card?.[1];
    c.ok(what, want + " px", saw !== undefined && Math.abs(saw - want) < 1, saw === undefined ? "no card" : saw + " px");
  };
  let without: View | undefined;
  await c.part("a funnel without Back", async () => { const v = await ground.visit(await jump(engine, "off"), engine, width); without = await v.rests(); c.is("a funnel without Back: none is there", false, without.back); await v.close(); });
  const walk = async (v: Visitor, where: string, first: View) => {
    await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); const two = await v.rests();
    c.is(where + ": Back is there on the second screen", true, two.back);
    top(where + ": the second screen, top of the card (with Back)", where.split(",")[0]!, 1, two);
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
    top(place + ": the first paint, top of the card as today AFTER the script (no gap where Back would be)", place, 0, early);
    await v.release();
    const late = await v.rests(), frames = (await v.frames()).filter((f) => f.screen === "J1"), span = (k: "card" | "head") => Math.round(10 * (Math.max(...frames.map((f) => f[k])) - Math.min(...frames.map((f) => f[k])))) / 10;
    c.is(place + ": Back after the script ran", false, late.back);
    top(place + ": after the script, top of the card as today", place, 0, late);
    if (without && OWN_LINE.includes(place)) {
      c.is(place + ": the first paint stands as in a funnel without Back, no gap above or below the card", [], moved(without, early));
      c.is(place + ": after the script it stands as in a funnel without Back", [], moved(without, late));
    }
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
      top(place + ": after a reload on the second screen, top of the card (with Back)", place, 1, loaded);
      await o.close();
    }
    await v.close();
  });
  c.end();
}

/** The same with "Back may leave the funnel" ON, as 17 of the 25 recorded live pages have it: whoever comes from a page of this site
 *  finds Back on the first screen too, and it leads there; everyone else finds none. */
const jumpOn = (engine: Engine, back: string) => once(`jump on ${engine} ${back}`, () => ground.funnel({ engine, back, fallback: true, screens: [
  [title("J1"), pick("pick_one", ["Harbor view", "Meadow view", "Hilltop view"], false), go], [title("J2"), box("FreeTextQuestion", "note"), go]] }));

async function backJumpOn(engine: Engine, width: Width) {
  const c = new Lines("T455.2-10", width); const CARD = await cards(engine, width); asBefore(c, engine, width, CARD);
  const top = (what: string, place: string, back: boolean, is: View) => {
    const want = CARD[place]![back ? 1 : 0], saw = is.places.card?.[1];
    c.ok(what, want + " px", saw !== undefined && Math.abs(saw - want) < 1, saw === undefined ? "no card" : saw + " px");
  };
  /** Continue to the second screen and Back again; there: Back stands on the first screen of this visit. */
  const walk = async (v: Visitor, what: string, place: string, there: boolean, first: View) => {
    await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); const two = await v.rests();
    c.is(what + ": Back is there on the second screen", true, two.back);
    top(what + ": the second screen, top of the card as today", place, true, two);
    if (!two.back) return;
    await v.pressBack(); await v.comes("J1"); const again = await v.rests(); await v.quiet();
    c.is(what + ": Back leads to the first screen, its answer marked; Back there as before", ["J1", ["Meadow view"], there], [again.screen, again.shown, again.back]);
    c.is(what + ": the first screen stands where it stood", [], moved(first, again));
  };
  /** Back on the first screen leads to the page the visitor came from. */
  const leaves = async (v: Visitor, what: string) => {
    if (!(await v.see()).back) return c.ok(what + ": Back on the first screen leads to the page before the funnel", "START PAGE", false, "no Back there");
    await v.pressBack(); await v.until("the page before the funnel", () => v.page.url().endsWith("/before-the-funnel"), 4000).catch(() => undefined);
    await sleep(200); const now = await v.see();
    c.ok(what + ": Back on the first screen leads to the page before the funnel", "START PAGE", now.words.includes("START PAGE"), `${now.url} ${now.words.slice(0, 3).join(", ")}`);
  };
  /** A visit whose script is held, let go later: the first paint against what settles. */
  const opened = async (slug: string, place: string, came: Came, back: boolean) => {
    const what = `fallback on, ${place}, ${came}`, v = await ground.visit(slug, engine, width, true, came);
    c.is(what + ": where the page says the visitor came from", came, await v.cameFrom());
    await sleep(500);
    const early = await v.see(); await v.picture(`10-on-held-${place}-${came.replace(" ", "-")}`);
    await v.release();
    const late = await v.rests(), frames = (await v.frames()).filter((f) => f.screen === "J1");
    const span = (k: "card" | "head") => Math.round(10 * (Math.max(...frames.map((f) => f[k])) - Math.min(...frames.map((f) => f[k])))) / 10;
    c.is(what + ": Back before the script runs", back, early.back);
    c.is(what + ": Back after the script ran, as today", back, late.back);
    c.is(what + ": Back in every paint from the first on", [back], [...new Set(frames.map((f) => f.back))]);
    top(what + ": the first paint, top of the card as today AFTER the script", place, back, early);
    top(what + ": after the script, top of the card as today", place, back, late);
    c.is(what + ": what moved as the script ran (left/top/height)", [], moved(early, late));
    c.ok(what + ": card and headline from the first paint on, px between their highest and lowest place", "0", span("card") <= 0.5 && span("head") <= 0.5, `${span("card")} and ${span("head")}`);
    c.note(what + ": each change from the first paint on", frames.map((f) => `${f.at} ms card ${f.card} headline ${f.head} Back ${f.back ? "seen" : "not seen"}`).join("; ") + ` | layout shift ${(await v.shift()).toFixed(4)}`);
    return { v, what, early, late };
  };
  let without: View | undefined;
  await c.part("fallback on: a funnel without Back", async () => { const v = await ground.visit(await jump(engine, "off"), engine, width); without = await v.rests(); await v.close(); });
  for (const place of ["in_card", "under_header_left"]) {
    for (const came of ["typed", "other site"] as const) await c.part(`fallback on, ${place}, ${came}`, async () => {
      const { v, what, early, late } = await opened(await jumpOn(engine, place), place, came, false);
      if (without) c.is(what + ": first paint and settled page stand as in a funnel without Back, no gap", [[], []], [moved(without, early), moved(without, late)]);
      if (came === "other site") await walk(v, what, place, false, late);
      await v.close();
    });
    await c.part(`fallback on, ${place}, same site`, async () => {
      const slug = await jumpOn(engine, place), o = await ground.visit(slug, engine, width, false, "same site"), usual = await o.rests(), name = `fallback on, ${place}, same site, ordinary visit`;
      // Today Back stands there: the version before is the measure (X93 (0)).
      c.is(name + ": Back on the settled first screen, as today", true, usual.back);
      top(name + ": top of the card as today", place, true, usual);
      const { v, what, early } = await opened(slug, place, "same site", usual.back);
      c.is(what + ": the first paint is the settled page of the ordinary visit", [], moved(usual, early));
      await walk(o, name, place, usual.back, usual); await walk(v, what, place, usual.back, usual);
      c.is(what + ": screens, stored answers and events as in the ordinary visit", [o.path, await o.stored(), o.told()], [v.path, await v.stored(), v.told()]);
      await leaves(o, name); await leaves(v, what);
      await o.close(); await v.close();
    });
  }
  c.end();
}

/* ---------- T455.2-12 ---------- */
const end = (engine: Engine, kind: End) => once(`end ${engine} ${kind}`, () => ground.funnel({ engine, end: kind, moments: engine === "newer", screens: [
  [title("E1"), pick("pick_one", ["Harbor view", "Meadow view"], false), go], [title("E2"), box("NumberInputQuestion", "how_many"), go],
  kind === "offers" ? [title("E3"), pick("pick_two", ["Lower road", "Upper road"], false), go] : [title("E3"), box("FreeTextQuestion", "note"), go]] }));

async function fromEnd(engine: Engine, width: Width, kind: End) {
  const c = new Lines("T455.2-12", width), slug = await end(engine, kind), last = kind === "offers" ? "Upper road" : "Tamberlyn";
  const GIVEN: Record<string, string> = { E1: "Meadow view", E2: "42", E3: last };
  /** What the visitor has answered before the end; at the end the page empties its store, so it can't be read there. */
  const ANSWERS = { how_many: "42", ...(kind !== "offers" && { note: last }), pick_one: "meadow_view", ...(kind === "offers" && { pick_two: value(last) }) };
  /** A visit through to the end; what stood on each screen just before Continue, and at the end. */
  const through = async () => {
    const v = await ground.visit(slug, engine, width), stood: Record<string, View> = {};
    for (const [screen, given] of Object.entries(GIVEN)) {
      await v.comes(screen); await v.rests();
      if (await v.page.locator("[data-lg-choice]").filter({ visible: true }).count()) await v.press(given); else await v.types(given);
      stood[screen] = await v.rests(500); await v.press("Continue");
    }
    await v.comes("end"); stood.end = await v.rests(1000); await v.quiet();
    return { v, stood, told: v.events.length, leads: v.leads().length, partners: v.partners().length, moments: v.moments().length, auctions: v.auctions, kept: await v.stored() };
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
    c.is(`${what}: the answers given before the end are stored`, ANSWERS, await t.v.stored());
    return now;
  };
  const unchanged = async (t: Through, what: string) => {
    const now = await t.v.rests(1000); await t.v.quiet();
    c.is(`${what}: the end as it was`, [t.stood.end!.screen, sorted(t.stood.end!.words)], [now.screen, sorted(now.words)]);
    // X93 (13), judged on the way back to the end. Where the end was not reached, "nothing new" proves nothing: then the line says so, unless something did go out.
    const nothing = (words: string, saw: unknown[]) => now.screen === "end" || saw.length ? c.is(`${what}: ${words}`, [], saw) : c.note(`${what}: ${words}`, "NOT JUDGED YET: the end was not reached again; nothing went out so far");
    const told = t.v.told(t.told), own = told.filter((e) => /^answer/.test(e));
    // X131: the same value told once more in one more answer_change is no fault.
    const same = new Set(Object.entries(ANSWERS).map(([k, v]) => `answer_change ${k} ${v}`));
    nothing("new leads to partners", t.v.leads().slice(t.leads));
    nothing("a partner's address is asked anew", t.v.partners().slice(t.partners));
    nothing("the funnel is told complete a second time (quote_complete)", told.filter((e) => /^quote_complete/.test(e)));
    nothing("answers told anew (one more answer_change of the same value aside, X131)", own.filter((e, i) => !same.has(e) || own.indexOf(e) !== i));
    nothing("a partner of the moments hears an answer or the end again", t.v.moments().slice(t.moments).filter((m) => /^(answer|quote_completed)/.test(m)));
    c.note(`${what}: new requests to our own offers address (printed, not judged)`, String(t.v.auctions - t.auctions));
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

/* ---------- found by reading: Back while an answer is on its way, quick presses on Back, a remembered visit in a new tab ---------- */
async function backOnTheWay(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 Back on the way", width);
  const slug = await once("way " + engine, () => ground.funnel({ engine, end: "thank you", screens: [[title("S1"), text("t_one", LINE), go],
    [title("S2"), pick("pick_one", ["Stay here", "Other way"], false), go], [title("A1"), box("FreeTextQuestion", "note"), go]],
    other: { field: "pick_one", value: "other_way", screens: [[title("B1"), box("FreeTextQuestion", "note"), go]] } }));
  let usual: unknown[] = [];
  await c.part("an ordinary visit, no Back", async () => {
    const v = await ground.visit(slug, engine, width);
    await v.press("Continue"); await v.comes("S2"); await v.rests(); await v.press("Other way"); await v.press("Continue"); await v.comes("B1"); await v.rests();
    await v.types("Tamberlyn"); await v.press("Continue"); await v.comes("end"); await v.quiet(); usual = v.leads();
    c.is("an ordinary visit: one lead", 1, usual.length); await v.close();
  });
  await c.part("Back while the answer is on its way", async () => {
    const v = await ground.visit(slug, engine, width), refused: string[] = []; let asked = 0, answered = 0;
    v.page.on("response", (r) => { const at = new URL(r.url()).pathname; if (r.status() >= 400 && /^\/lg\//.test(at)) refused.push(`${r.status()} ${at}`); });
    await v.page.route("**/lg/ck", async (r) => { asked++; await sleep(1500); await r.fallback(); answered++; });
    await v.press("Continue"); await v.comes("S2"); await v.rests(); await v.press("Other way");
    await v.press("Continue"); await v.until("the question to the server", () => asked > 0); await sleep(300);
    const there = (await v.see()).back; if (there) await v.pressBack();
    c.note("Back while it is on its way", there ? "pressed" : "not there to be pressed");
    await v.until("the server's answer", () => answered === asked); await sleep(500); const now = await v.rests();
    c.is("in the end the visitor stands where the server says", "B1", now.screen);
    // However it ended: from here on to the end, as a visitor goes on.
    for (let i = 0; i < 3 && /^S[12]$/.test((await v.see()).screen); i++) { const from = (await v.see()).screen; await v.press("Continue"); await v.until("a screen after " + from, async () => !["nothing", from].includes((await v.see()).screen)); await v.rests(); }
    c.is("the screen before the end is Funnel B's", "B1", (await v.see()).screen);
    await v.types("Tamberlyn"); await v.press("Continue"); await v.comes("end"); await v.quiet();
    c.is("one lead, the same as in an ordinary visit", usual, v.leads());
    c.is("nothing is refused", [], refused);
    await v.close();
  });
  c.end();
}
async function pressesOnBack(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 presses on Back", width), names = ["W1", "W2", "W3", "W4", "W5"];
  const slug = await once("five " + engine, () => ground.funnel({ engine, screens: names.map((n) => [title(n), text("t_one", LINE), go]) }));
  const onW5 = async () => {
    const v = await ground.visit(slug, engine, width);
    for (const n of names.slice(1)) { await v.press("Continue"); await v.comes(n); await v.rests(500); }
    return { v, p: middle(await backRect(v)) };
  };
  // Back is never guarded: every press counts, as in the start version.
  for (const gap of [300, 120]) await c.part(`two presses ${gap} ms apart`, async () => {
    const { v, p } = await onW5(), hit = await v.twice(p, gap), now = await v.rests();
    c.note(`two presses on Back, ${gap} ms: as the page saw them`, hit);
    c.is(`two presses ${gap} ms apart from W5`, "W3", now.screen);
    await v.close();
  });
  for (const gap of [300, 450]) await c.part(`four presses ${gap} ms apart`, async () => {
    const { v, p } = await onW5(), before = (await v.clicks()).length, began = Date.now();
    for (let i = 0; i < 4; i++) { await sleep(Math.max(0, began + i * gap - Date.now())); await v.at(p); }
    const now = await v.rests(), hit = (await v.clicks()).slice(before);
    c.note(`${gap} ms: the presses as the page saw them`, hit.map((h) => `${Math.round(h.at - hit[0]!.at)} ms ${h.on}`).join(", "));
    c.is(`four presses ${gap} ms apart from W5`, "W1", now.screen);
    await v.close();
  });
  c.end();
}

/* ---------- S0-0964: a press that answers or continues a screen not seen yet is guarded; nothing else is, nor is it noted ---------- */
const backRect = async (v: Visitor): Promise<Rect> => { const b = (await v.page.locator("[data-lg-back]").filter({ visible: true }).first().boundingBox())!; return { x: b.x, y: b.y, w: b.width, h: b.height }; };
const middle = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2];
/** The two points of these boxes that lie nearest to each other, 4 px inside, and how far apart they are. */
function nearest(a: Rect, b: Rect): { a: number[]; b: number[]; far: number } {
  const axis = (p: number, w: number, q: number, v: number) => {
    const low = Math.max(p, q) + 4, high = Math.min(p + w, q + v) - 4;
    return low <= high ? [(low + high) / 2, (low + high) / 2] : p < q ? [p + w - 4, q + 4] : [p + 4, q + v - 4];
  };
  const [ax, bx] = axis(a.x, a.w, b.x, b.w), [ay, by] = axis(a.y, a.h, b.y, b.h);
  return { a: [ax!, ay!], b: [bx!, by!], far: Math.round(Math.hypot(ax! - bx!, ay! - by!)) };
}
/** The answers in one column, over the whole width: the product's own setting "columns". */
const column = (o: Obj): Obj => ({ ...o, props: { ...o.props, columns: 1 } });
const answersTold = (v: Visitor, from: number) => v.told(from).filter((e) => /^answer/.test(e));

/** Back, then a press at the same place, where the screen just come has an answer. */
async function backOntoAnswer(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 Back onto an answer", width);
  let slug = "", x: number[] | undefined, other = "";
  const onW2 = async () => { const v = await ground.visit(slug, engine, width); await v.rests(); await v.press("Answer a0"); await v.comes("W2"); await v.rests(); return v; };
  // The answers stand in one column, so that they also lie in the middle of a wide screen. A longer text moves Back below the card down.
  for (const [back, lines] of [["below_card", 1], ["below_card", 2], ["below_card", 3], ["in_card", 1], ["footer", 1]] as const) {
    if (x) break;
    await c.part(`a look at the places, Back ${back}, ${lines} lines`, async () => {
      slug = await once(`back onto ${engine} ${back} ${lines}`, () => ground.funnel({ engine, back, end: "thank you", screens: [
        [title("P1"), column(pick("pick_one", TEN("a"), true))], [title("W2"), text("t_one", Array(lines).fill(LINE).join(" ")), go], [title("T1"), box("FreeTextQuestion", "note"), go]] }));
      const v = await onW2(), b = await backRect(v), m = middle(b); await v.pressBack(); await v.comes("P1"); await v.rests();
      const under = (one: Rect) => m[0]! > one.x + 3 && m[0]! < one.x + one.w - 3 && m[1]! > one.y + 3 && m[1]! < one.y + one.h - 3;
      for (const one of await v.choices()) if (!x && one.text !== "Answer a0" && under(one)) { x = m; other = one.text; }
      c.note(`Back ${back}, ${lines} lines`, { back: b, at: x ?? "no answer lies there", other });
      await v.close();
    });
  }
  c.ok("an answer of the screen before lies under the middle of Back", "such an answer", !!x, x ? `${x} ${other}` : "none");
  if (!x) return c.end();
  const at = x;
  for (const gap of [150, 300]) await c.part(`the second press after ${gap} ms`, async () => {
    const v = await onW2(), say = `Back, then ${gap} ms later a press on ${other}`; await v.quiet(); const from = v.events.length;
    const hit = await v.twice(at, gap);
    c.ok(say + ": the presses landed on Back and on that answer", `button Back, then ${other} on P1`, hit.startsWith("button Back") && hit.includes(`answer ${other} on P1`), hit);
    if (gap === 300) {
      c.is(say + ": nothing new is stored", { pick_one: "answer_a0" }, await v.stored());
      await v.sincePress(1000);
      c.is(say + ": a second later the visitor stands on P1", "P1", (await v.see()).screen);
      await v.at(at); const now = await v.rests();
      c.is(say + ": the same press one second later counts, screen", "W2", now.screen);
      c.is(say + ": the same press one second later counts, stored", { pick_one: value(other) }, await v.stored());
      await v.quiet(); c.is(say + ": the same press one second later is told", ["pick_one"], [...new Set(answersTold(v, from).map((e) => e.split(" ")[1]!))]);
    } else {
      const now = await v.rests(); await v.quiet();
      c.is(say + ": the visitor stands on P1", "P1", now.screen);
      c.is(say + ": the answer given before is still the marked one", ["Answer a0"], now.shown);
      c.is(say + ": nothing new is stored", { pick_one: "answer_a0" }, await v.stored());
      c.is(say + ": no answer is told", [], answersTold(v, from));
      if (now.screen === "P1") { await v.press("Answer a0"); await v.comes("W2"); await v.rests(); }
    }
    await v.press("Continue"); await v.comes("T1"); await v.rests(); await finish(v);
    c.is(say + ": the partner gets", [{ pick_one: gap === 300 ? value(other) : "answer_a0", note: "Tamberlyn" }], v.leads());
    await v.close();
  });
  c.end();
}

/** Back on the first screen leads to the page before the funnel; the second press finds the funnel gone. */
async function backLeaves(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 Back leaves the page", width);
  for (const times of [1, 2]) await c.part(`${times} on Back of the first screen`, async () => {
    const v = await ground.visit(await jumpOn(engine, "below_card"), engine, width, false, "same site", true), went: string[] = [];
    await v.rests(); const p = middle(await backRect(v));
    v.page.on("framenavigated", (f) => { const to = new URL(f.url()).pathname; if (f === v.page.mainFrame() && !to.startsWith("/lg/")) went.push(to); });
    const began = Date.now(); await v.at(p);
    if (times === 2) { await sleep(Math.max(0, began + 300 - Date.now())); await v.at(p); }
    await v.until("the page before the funnel", () => went.length > 0); await sleep(1500);
    const say = times === 1 ? "one press on Back" : "two presses on Back, 300 ms apart";
    c.is(say + ": the page is left once", ["/before-the-funnel"], went);
    c.is(say + ": the visitor stands on the page before", "/before-the-funnel", new URL(v.page.url()).pathname);
    c.is(say + ": no error", [], v.errors);
    await v.close();
  });
  // From the second screen: the first press leads to screen 1, the second one, on Back of screen 1, leaves the page. Back has to stand at one place on both.
  let slug = "", x: number[] | undefined;
  for (const place of ["under_header_left", "in_card"]) if (!x) await c.part("a look at Back on both screens, " + place, async () => {
    slug = await jumpOn(engine, place); const v = await ground.visit(slug, engine, width, false, "same site", true);
    await v.rests(); const first = await backRect(v); await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); await v.rests();
    const second = await backRect(v); x = shared(first, second); c.note("Back " + place, { first, second, at: x ?? "no shared place" });
    await v.close();
  });
  c.ok("Back stands at one place on both screens", "a shared place", !!x, x ?? "none");
  if (x) await c.part("two on Back from the second screen", async () => {
    const say = "two presses on Back from the second screen, 300 ms apart", v = await ground.visit(slug, engine, width, false, "same site", true), went: string[] = [];
    await v.rests(); await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); await v.rests();
    v.page.on("framenavigated", (f) => { const to = new URL(f.url()).pathname; if (f === v.page.mainFrame() && !to.startsWith("/lg/")) went.push(to); });
    await v.page.evaluate("window.__t455.keep = true");
    const began = Date.now(); await v.at(x!); await sleep(Math.max(0, began + 300 - Date.now())); await v.at(x!);
    await v.until("the page before the funnel", () => went.length > 0, 4000).catch(() => undefined); await sleep(1500);
    // The tab's own store: the page before the funnel is of the same site.
    const saw = await v.page.evaluate("JSON.parse(sessionStorage.t455 ?? '[]')") as { at: number; on: string; screen: string }[], ms = saw.length > 1 ? Math.round(saw[1]!.at - saw[0]!.at) : -1;
    c.is(say + ": the first lands on Back of J2, the second on Back of J1", [["J2", true], ["J1", true]], saw.map((h) => [h.screen, h.on.startsWith("button Back")]));
    c.ok(say + ": within the time of a double tap", "under 390 ms", ms > 0 && ms < 390, ms + " ms");
    c.is(say + ": the page is left once", ["/before-the-funnel"], went);
    c.is(say + ": the visitor stands on the page before", "/before-the-funnel", new URL(v.page.url()).pathname);
    c.is(say + ": no error", [], v.errors);
    await v.close();
  });
  c.end();
}

/** What is never guarded: pressed 250 ms after a move, where it lies. Nor is it noted: see the second part. */
async function neverGuarded(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 never guarded", width), ELSEWHERE = "https://elsewhere.example/privacy";
  const linked = text("t_link", "Before you go on you can read our privacy page"); linked.props.dyn = { linked_words: { links: [{ words: "privacy page", url: ELSEWHERE }] } };
  const kinds = { "a link in a text": [linked, go], "a typing box": [box("FreeTextQuestion", "note"), go], "a pop-up's own close": [text("t_one", LINE), go] };
  if (engine === "older") c.notHere("a link in a text and a pop-up: only the newer engine has them");
  for (const kind of Object.keys(kinds) as (keyof typeof kinds)[]) if (engine === "newer" || kind === "a typing box") await c.part(kind, async () => {
    const slug = await once(`never ${engine} ${kind}`, () => ground.funnel({ engine, screens: [[title("P1"), pick("pick_one", TEN("a"), true)], [title("X1"), ...kinds[kind]], [title("Z1"), column(pick("pick_two", TEN("c"), true))], [title("Y1"), text("t_one", LINE), go]],
      ...(kind === "a pop-up's own close" && { popup: { on: 1, when: { match: "any", conditions: TEN("a").map((one) => ({ when: "pick_one", op: "eq", value: value(one) })) }, components: [text("t_pop", "One word before you go on.")] } }) }));
    const open = async () => { const v = await ground.visit(slug, engine, width); await v.page.emulateMedia({ reducedMotion: "reduce" }); await v.rests(); return v; };
    const it = (v: Visitor) => v.page.locator(kind === "a typing box" ? "input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea" : kind === "a link in a text" ? "a[href*='elsewhere.example']" : "[data-lg-dyn-popup-x]").filter({ visible: true });

    const look = await open(), answers = await look.choices(); await look.press("Answer a0"); await look.comes("X1"); await look.rests();
    // A link's words can break over two lines; the box around both holds places that are not on the link. Its first line is pressed.
    const b = await it(look).first().evaluate((e: any, link: boolean) => { const r = link ? e.getClientRects()[0]! : e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, kind === "a link in a text");
    const goOn = await look.rect("Continue"), q = kind === "a link in a text" ? middle(b) : nearest(b, goOn).a, spot = { x: q[0]! - 4, y: q[1]! - 4, w: 8, h: 8 }, { b: on, far } = nearest(spot, goOn), from = answers.map((one) => ({ text: one.text, ...nearest(one, spot) })).sort((m, n) => m.far - n.far)[0]!;
    c.note(kind + ": the places", { answer: from.text, at: from.a, then: q, "px between them": from.far, Continue: on, "px to it": far });
    c.ok(kind + ": the answer pressed before lies so near that a guard would hold this press", "30 px or less", from.far <= 30, from.far + " px");
    if (kind === "a typing box") await look.types("Al");
    if (kind === "a pop-up's own close") { await look.at(q); await look.until("the pop-up closed", async () => await it(look).count() === 0); }
    await look.press("Continue"); await look.comes("Z1"); await look.rests();
    // The place nearest to it that is on an answer of Z1 and stays on it while it is held down, 2 px to every side too. A held answer is drawn at 98 % (.lg-btn:active):
    // at 1280 its edge moves in by more than 2 px, so a mouse pressed on the edge goes down on the answer and comes up beside it, and the browser gives the answer no click.
    // `edge` is the place without that: it is only told, to show the cause.
    const { then, edge } = await look.page.evaluate(`(() => { const [x, y] = ${JSON.stringify(q)}, eyes = window.__t455, on = (a, b) => /^answer (.*?) on Z1/.exec(eyes.under(a, b))?.[1], found = {};
      for (const [name, held] of [["then", 0.98], ["edge", 1]]) for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) { const far = Math.hypot(i, j), a = x + i, b = y + j, text = far <= 30 && !(far >= found[name]?.far) && on(a, b); if (!text) continue;
        const r = document.elementFromPoint(a, b).closest("[data-lg-choice]").getBoundingClientRect(), m = r.x + r.width / 2, n = r.y + r.height / 2;
        if ([[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([k, l]) => on(m + (a + k - m) / held, n + (b + l - n) / held) === text)) found[name] = { text, a: [a, b], far }; }
      return found; })()`) as Record<string, { text: string; a: number[]; far: number } | undefined>;
    if (!then) throw new Error("no answer of Z1 lies within 30 px of " + q);
    c.note(kind + ": the answer of Z1 nearest to it", { answer: then.text, at: then.a, "px between them": then.far });
    const itsBox = async (v: Visitor) => (await v.choices()).find((one) => one.text === then.text);
    if (width >= 768) { // Held down with the mouse and let go beside it: no click.
      const { mouse } = look.page, rest = await itsBox(look); await mouse.move(then.a[0]!, then.a[1]!); await mouse.down();
      const held = await itsBox(look), there = await look.under(then.a); c.note(kind + ": that answer at rest and held, and what lies at its edge while it is held", { rest, held, edge: edge?.a, "at the edge": edge && await look.under(edge.a) });
      await mouse.move(2, 2); await mouse.up();
      c.ok(kind + ": the place is on that answer while it is held down", `answer ${then.text} on Z1`, there.startsWith(`answer ${then.text} on Z1`), there);
    }
    await look.close();

    const v = await open(), tabs: string[] = [], before = (await v.clicks()).length;
    await v.page.context().route("https://elsewhere.example/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><p>PRIVACY</p>" }));
    v.page.context().on("page", (p) => { void p.waitForURL(/elsewhere/).catch(() => undefined).then(() => tabs.push(p.url())); });
    const began = Date.now(), until = (ms: number) => sleep(Math.max(0, began + ms - Date.now()));
    await v.at(from.a); await until(250); await v.at(q);
    let typed: unknown;
    if (kind === "a typing box") { await v.page.keyboard.type("Al"); typed = await v.page.evaluate("[/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) ? 'has the focus' : 'no focus', document.activeElement.value ?? '']"); }
    if (kind === "a link in a text") await v.page.bringToFront();
    if (kind === "a pop-up's own close") { await v.until("the pop-up closed", async () => await it(v).count() === 0, 1500).catch(() => undefined); c.is(kind + ": it is closed", 0, await it(v).count()); }
    // So long after the move that it counts by itself. This says nothing about noting: the second part does.
    await until(500); await v.at(on); const now = await v.rests();
    const hits = (await v.clicks()).slice(before), ms = hits.map((h) => Math.round(h.at - hits[0]!.at));
    c.note(kind + ": the presses as the page saw them", hits.map((h, i) => `${ms[i]} ms ${h.on}`).join(", "));
    c.ok(kind + ": it was pressed right after the move, on the new screen", "within 390 ms, not on P1", hits.length > 1 && ms[1]! < 390 && !hits[1]!.on.endsWith("on P1"), hits[1] ? `${ms[1]} ms ${hits[1].on}` : "no press");
    const its = { "a link in a text": "button privacy page on X1", "a typing box": "no control on X1", "a pop-up's own close": "button \u2715" }[kind];
    c.ok(kind + ": the press landed on it", its, !!hits[1]?.on.startsWith(its), hits[1]?.on ?? "no press");
    if (kind === "a typing box") { c.is(kind + ": it has the focus and takes the letters", ["has the focus", "Al"], typed); c.is(kind + ": the letters are stored", "Al", (await v.stored()).note); }
    if (kind === "a link in a text") { await v.until("the link's page", () => tabs.length > 0, 3000).catch(() => undefined); c.is(kind + ": it opens its page once", [ELSEWHERE], tabs); }
    c.is(kind + ": Continue pressed right after it counts at once", "Z1", now.screen);
    await v.close();

    // Not noted. Continue right after it can't show that, however near it lies: a noted press only holds up a press on a screen that came after it.
    // So: the press on it, on to Z1 by keys (a key is no press at a place), and a tap at that very place, all within 400 ms. The tap counts.
    const say = kind + ", on by keys, a tap at its place"; let saw: { at: number; on: string }[] = [], focus = "", end: View | undefined, stored: Record<string, string> = {}, ms2 = -1, tapped: unknown;
    for (let tries = 0; tries === 0 || tries < 3 && ms2 >= 390; tries++) { // Tried again only when all three clicks came, but too late. A lost click (-1) is red at once.
      const w = await open(); await w.press("Answer a0"); await w.comes("X1"); await w.rests(1000);
      await w.page.context().route("https://elsewhere.example/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><p>PRIVACY</p>" }));
      const n = (await w.clicks()).length, t = Date.now(); await w.at(q);
      if (kind === "a typing box") await w.page.keyboard.type("Al");
      if (kind === "a link in a text") await w.page.bringToFront();
      focus = await w.tabTo(/^button Continue on X1/); await w.page.keyboard.press("Enter"); await w.comes("Z1");
      await sleep(Math.max(0, t + 290 - Date.now())); tapped = { box: await itsBox(w), at: then.a, under: await w.under(then.a) }; await w.at(then.a); end = await w.rests(); stored = await w.stored();
      saw = (await w.clicks()).slice(n); ms2 = saw.length === 3 ? Math.round(saw[2]!.at - saw[0]!.at) : -1;
      await w.close();
    }
    c.note(say + ": that answer at the moment of the tap", { its: b, ...tapped as object });
    c.note(say + ": as the page saw it", saw.map((h) => `${Math.round(h.at - saw[0]!.at)} ms ${h.on}`).join(", "));
    c.ok(say + ": Continue had the focus", "button Continue on X1", focus.startsWith("button Continue on X1"), focus);
    c.ok(say + ": it, Continue by the key, the answer of Z1", `${its}, button Continue on X1, answer ${then.text} on Z1`, saw.length === 3 && saw[0]!.on.startsWith(its) && saw[1]!.on.startsWith("button Continue on X1") && saw[2]!.on.startsWith(`answer ${then.text} on Z1`), saw.map((h) => h.on));
    c.ok(say + ": within the time and the reach of the guard", "under 390 ms, 30 px or less", ms2 > 0 && ms2 < 390 && then.far <= 30, `${ms2} ms, ${then.far} px`);
    c.is(say + ": the tap counts", ["Y1", value(then.text)], [end?.screen, stored.pick_two]);
  });
  c.end();
}

/** A tap brings a screen; a key on the control that has the focus there counts at once. */
async function keyAfterMove(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 a key right after a move", width);
  const slug = await once("keys " + engine, () => ground.funnel({ engine, screens: [[title("P1"), column(pick("pick_one", TEN("a"), true))], [title("W2"), text("t_one", LINE), go],
    [title("P3"), column(pick("pick_two", TEN("b"), true))], [title("Y1"), text("t_one", LINE), go]] }));
  for (const key of ["Enter", "Space"]) for (const on of ["Continue", "an answer"] as const) await c.part(`${key} on ${on}`, async () => {
    const say = `a tap, then ${key} on ${on} of the new screen`, [tap, comes, control, next] = on === "Continue" ? ["Answer a0", "W2", /^button Continue on W2/, "P3"] as const : ["Continue", "P3", /^answer Answer b\d on P3/, "Y1"] as const;
    let ms = -1, focus = "", saw: { at: number; on: string }[] = [], now: View | undefined, stored: Record<string, string> = {}, told: string[] = [];
    for (let tries = 0; tries === 0 || tries < 3 && ms >= 200; tries++) { // Tried again only when both clicks came, but too late. A lost click (-1) is red at once.
      const v = await ground.visit(slug, engine, width); await v.rests();
      if (on === "an answer") { await v.press("Answer a0"); await v.comes("W2"); await v.rests(1000); }
      await v.quiet(); const n = (await v.clicks()).length, from = v.events.length;
      await v.press(tap); await v.comes(comes); focus = await v.tabTo(control, on === "an answer" ? 60 : 0); await v.page.keyboard.press(key);
      now = await v.rests(); await v.quiet(); stored = await v.stored(); told = answersTold(v, from).filter((e) => / pick_two /.test(e));
      saw = (await v.clicks()).slice(n); ms = saw.length === 2 ? Math.round(saw[1]!.at - saw[0]!.at) : -1;
      await v.close();
    }
    c.ok(say + ": it has the focus", String(control), control.test(focus), focus);
    c.ok(say + ": the key presses it within 200 ms after the tap", `under 200 ms, ${control}`, ms > 0 && ms < 200 && control.test(saw[1]!.on), saw.map((h) => `${Math.round(h.at - saw[0]!.at)} ms ${h.on}`));
    c.is(say + ": it counts at once, screen", next, now?.screen);
    const given = value(/Answer b\d/.exec(focus)?.[0] ?? "none");
    if (on === "an answer") { c.is(say + ": stored", given, stored.pick_two); c.is(say + ": told once", ["answer_click pick_two " + given], told); }
  });
  c.end();
}

/** The second finger of a double tap stays down: it goes down 300 ms after the first tap and comes up 600 ms after it. */
async function longSecondFinger(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 long second finger", width), say = "a double tap, the second finger up after 600 ms";
  const slug = await once("long " + engine, () => ground.funnel({ engine, screens: [[title("P1"), column(pick("pick_one", TEN("a"), true))], [title("P2"), column(pick("pick_two", TEN("b"), true))], [title("Y1"), text("t_one", LINE), go]] }));
  await c.part(say, async () => {
    const look = await ground.visit(slug, engine, width); await look.rests(); const one = await look.rect("Answer a4"); await look.press("Answer a4"); await look.comes("P2"); await look.rests();
    let x: number[] | undefined, other = ""; for (const two of await look.choices()) { const at = shared(one, two); if (at && !x) { x = at; other = two.text; } }
    await look.close(); c.ok(say + ": an answer of P2 lies under the finger", "a shared place", !!x, x ? `${x} ${other}` : "none"); if (!x) return;
    const v = await ground.visit(slug, engine, width); await v.rests(); await v.quiet(); const from = v.events.length, saw = await v.longSecond(x, 300, 600), [, down] = saw.downs, [, up] = saw.clicks;
    c.note(say + ": as the page saw it", saw);
    c.ok(say + ": the second finger goes down on that answer within the time of a double tap", `under 390 ms, ${other} on P2`, saw.downs.length === 2 && down!.ms < 390 && down!.on.startsWith(`answer ${other} on P2`), down ?? "no second finger");
    c.ok(say + ": its click comes after that time, on that answer", `450 to 900 ms, ${other} on P2`, saw.clicks.length === 2 && up!.ms > 450 && up!.ms < 900 && up!.on.startsWith(`answer ${other} on P2`), up ?? "no click of it");
    const now = await v.rests(); await v.quiet();
    c.is(say + ": one screen on", "P2", now.screen);
    c.is(say + ": nothing is marked there", [], now.shown);
    c.is(say + ": only the first answer is stored", { pick_one: "answer_a4" }, await v.stored());
    c.is(say + ": no answer of P2 is told", [], answersTold(v, from).filter((e) => / pick_two /.test(e)));
    await v.sincePress(1000); await v.at(x); const later = await v.rests();
    c.is(say + ": a new tap a second later counts", ["Y1", { pick_one: "answer_a4", pick_two: value(other) }], [later.screen, await v.stored()]);
    await v.close();
  });
  c.end();
}

/** helpers/recorded-page.ts takes the tag behind Back out of a page only when its order and its links are those of the page's own config. */
async function tagBehindBack() {
  const c = new Lines("T455.2-10 the tag behind Back", 1280), LINKS = /data-links="([^"]*)"/, ORDER = /data-order="([0-9a-f]{64})"/;
  const taken = (html: string) => { try { return /data-order=|data-links=|\.hidden=!v/.test(recordedPage(html).replace(/<script type="application\/json" id="lg-config">[\s\S]*?<\/script>/, "")) ? "still there" : "taken out"; } catch (e) { return /^the tag behind Back is /.test((e as Error).message) ? "refused" : String(e); } };
  for (const links of [false, true]) await c.part(links ? "with links" : "without links", async () => {
    const say = links ? "a funnel with links" : "a funnel that remembers", slug = await once("tag " + links, () => ground.funnel({ engine: "newer", remember: true, ...(links && { links: [{ on: 1, who: "anyone" as const }, { on: 2, who: "returning" as const }] }),
      screens: [[title("J1"), text("t_one", LINE), go], [title("J2"), text("t_one", LINE), go], [title("J3"), text("t_one", LINE), go]] }));
    const v = await ground.visit(slug, "newer", 1280), html = await v.page.evaluate("fetch(location.href).then((r) => r.text())") as string; await v.close();
    c.is(say + ": the page has the tag", [true, links], [ORDER.test(html), LINKS.test(html)]);
    if (links) c.is(say + ": one link for anyone, one for returning visitors", ["1", "0"], LINKS.exec(html)?.[1]?.match(/(?<=:)[01]/g));
    c.is(say + ": the right tag", "taken out", taken(html));
    c.is(say + ": another order", "refused", taken(html.replace(ORDER, (_, o: string) => `data-order="${[...o].reverse().join("")}"`)));
    c.is(say + ": no tag at all", "refused", taken(html.replace(/<script data-order="[^>]*>/, "<script>")));
    if (links) for (const [what, from, to] of [["1 for 0", ":0", ":1"], ["0 for 1", ":1", ":0"]] as const) c.is(`${say}: ${what}`, "refused", taken(html.replace(LINKS, (all) => all.replace(from, to))));
  });
  c.end();
}

/** Skip twice at one place. Continue twice stands in doubleTap: "Continue over Continue: one screen on". */
async function skipTwice(width: Width) {
  const c = new Lines("T455.2-9 Skip twice", width), skip: Obj = { type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } };
  const slug = await once("skips", () => ground.funnel({ engine: "newer", screens: [...["one", "two", "three"].map((n, i) => [title("K" + (i + 1)), { ...box("FreeTextQuestion", "note_" + n), required: false }, go, skip]), [title("K4"), text("t_one", LINE), go]] }));
  for (const gap of [150, 300]) await c.part(`Skip twice, ${gap} ms`, async () => {
    const v = await ground.visit(slug, "newer", width); await v.rests(); const r1 = await v.rect("Skip");
    await v.press("Skip"); await v.comes("K2"); await v.rests(); const x = shared(r1, await v.rect("Skip"));
    c.ok(`Skip twice, ${gap} ms: Skip lies at one place on both screens`, "a shared place", !!x, x ?? "none"); if (!x) return;
    await v.close(); const w = await ground.visit(slug, "newer", width); await w.rests();
    const hit = await w.twice(x, gap), now = await w.rests();
    c.note(`Skip twice, ${gap} ms: the presses`, hit);
    c.is(`Skip twice, ${gap} ms: one screen on`, "K2", now.screen);
    await w.sincePress(700); await w.at(x);
    c.is(`Skip twice, ${gap} ms: a later Skip counts`, "K3", (await w.rests()).screen);
    await w.close();
  });
  c.end();
}

/** The computer's clock is set 10 s forward while the page loads; the times of the presses themselves stay true. */
async function clockJumps(engine: Engine, width: Width) {
  const c = new Lines("T455.2-9 the clock", width);
  const slug = await once("five " + engine, () => ground.funnel({ engine, screens: ["W1", "W2", "W3", "W4", "W5"].map((n) => [title(n), text("t_one", LINE), go]) }));
  for (const jump of [0, 10_000]) await c.part(jump ? "the clock jumps 10 s forward" : "the clock stays true", async () => {
    const say = jump ? "the clock 10 s forward" : "the clock untouched (control)", v = await ground.visit(slug, engine, width, true);
    // The page's own first script has run, the page script is still on its way.
    await v.page.evaluate(`(() => { const now = Date.now.bind(Date); Date.now = () => now() + ${jump}; })()`);
    const p = middle(await v.rect("Continue")), pressed = Date.now(); await v.at(p); await sleep(200);
    c.is(say + ": before the page script runs the press moves nothing", "W1", (await v.see()).screen);
    const runs = v.release(); runs.catch(() => undefined);
    await v.comes("W2"); const stood = ["W2"], at: number[] = [];
    for (let i = 0; i < 2; i++) { await sleep(700); at.push(Date.now() - pressed); await v.press("Continue"); await sleep(500); stood.push((await v.see()).screen); }
    c.note(say + ": the two taps came so long after the early press", at.join(" and ") + " ms");
    c.is(say + ": the screen after the early press, the first tap, the second tap", ["W2", "W3", "W4"], stood);
    await runs; await v.quiet();
    c.is(say + ": Continue is told three times", 3, v.told().filter((e) => /^continue_click/.test(e)).length);
    c.is(say + ": no error", [], v.errors);
    await v.close();
  });
  c.end();
}
async function newTab(width: Width) {
  const c = new Lines("T455.2-10 new tab", width), engine: Engine = "newer";
  c.notHere("a page with Remember on loads the newer engine's script, also with the older engine's mark (seen on the start version)");
  for (const place of ["in_card", "in_header"]) await c.part(place, async () => {
    const slug = await once(`kept ${engine} ${place}`, () => ground.funnel({ engine, back: place, remember: true, screens: [
      [title("J1"), pick("pick_one", ["Harbor view", "Meadow view"], false), go], [title("J2"), box("FreeTextQuestion", "note"), go], [title("J3"), text("t_one", LINE), go]] }));
    const v = await ground.visit(slug, engine, width);
    await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); await v.rests(); await v.quiet();
    const now = await v.newTab(800), all = await v.frames(), here = all.filter((f) => f.screen === "J2"), tops = all.map((f) => f.card);
    c.note(place + ": the opening", all.map((f) => `${f.at} ms ${f.screen} card ${f.card} Back ${f.back ? "seen" : "not seen"}`).join("; "));
    c.is(place + ": the new tab opens where the visitor was, with Back", ["J2", true], [now.screen, now.back]);
    c.is(place + ": Back never goes away again while the page opens", false, all.some((f, i) => !f.back && all.slice(0, i).some((e) => e.back)));
    c.is(place + ": Back is there whenever this screen is", [], here.filter((f) => !f.back).map((f) => f.at + " ms"));
    c.ok(place + ": the card stands still, px between its highest and lowest place", "0", tops.length > 0 && Math.max(...tops) - Math.min(...tops) < 1, tops.length ? Math.max(...tops) - Math.min(...tops) : "never seen");
    await v.close();
  });
  c.end();
}

describe("T455 moving between visitor screens", { timeout: LIMIT }, () => {
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 double tap ${engine} ${width}`, () => doubleTap(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-10 back jump ${engine} ${width}`, () => backJump(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-10 back jump, fallback on, ${engine} ${width}`, () => backJumpOn(engine, width));
  for (const width of WIDTHS) for (const kind of ["last page", "thank you", "offers"] as const) it(`T455.2-12 back from the end, ${kind}, newer ${width}`, () => fromEnd("newer", width, kind));
  for (const width of WIDTHS) it(`T455.2-12 back from the end, older ${width}`, () => fromEnd("older", width, "thank you"));
  for (const width of WIDTHS) it(`T455.2-12 back from the end, offers, older ${width}`, () => fromEnd("older", width, "offers"));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 Back while the answer is on its way ${engine} ${width}`, () => backOnTheWay(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 presses on Back ${engine} ${width}`, () => pressesOnBack(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 Back onto an answer ${engine} ${width}`, () => backOntoAnswer(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 Back leaves the page ${engine} ${width}`, () => backLeaves(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 never guarded ${engine} ${width}`, () => neverGuarded(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 a key right after a move ${engine} ${width}`, () => keyAfterMove(engine, width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 long second finger ${engine} ${width}`, () => longSecondFinger(engine, width));
  it("T455.2-10 the tag behind Back is that of the page's config, newer", () => tagBehindBack());
  for (const width of WIDTHS) it(`T455.2-9 Skip twice newer ${width}`, () => skipTwice(width));
  for (const engine of ENGINES) for (const width of WIDTHS) it(`T455.2-9 the clock ${engine} ${width}`, () => clockJumps(engine, width));
  for (const width of WIDTHS) it(`T455.2-10 remembered, new tab newer ${width}`, () => newTab(width));
});
