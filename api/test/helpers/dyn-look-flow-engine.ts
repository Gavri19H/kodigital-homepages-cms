// The one engine behind the action table: presses the real button, waits for the real answer, opens the page again, reads the
// database and compares with what the words of the button promise. The same with a refused answer, a server error, no
// answer, a "no" to the question, and a second window that saved in between. A fault is five lines: action, state, promised,
// stored, shown.
import { isDeepStrictEqual } from "node:util";
import { changed, MACHINE, ORIGIN, REASON, startWorld, type Fault, type Obj, type Product, type Win, type World } from "./dyn-look-flow-world";

export type State = "done" | "no" | "refused" | "crashed" | "silent" | "second window" | "during" | "pressed twice" | "answer lost" | `crossed by ${string}` | `stopped at step ${number}`;
export interface Line {
  id: string;
  /** The words on the button, and what they promise, in plain words. */
  words: string; promise: string;
  /** Where the promise stands: the words themselves, a contract or design line, the bench line. */
  source: string;
  bench?: string[];
  /** The places in the code this line answers for (keys of dyn-look-flow-scan.ts). */
  code: string[];
  at(w: World): string;
  before?(w: World): Promise<void>;
  /** What a person does before the press. */
  type?(win: Win, w: World): Promise<void>;
  press(win: Win, w: World): Promise<void>;
  /** Its request, "METHOD /path"; null = the button only opens something. */
  sends: RegExp | null;
  /** The question must hold this. No `asks` = no question is needed. */
  asks?: RegExp;
  /** The stored value, and the value the words promise. */
  read(w: World): unknown;
  want(w: World): unknown;
  /** Nothing is stored because the words say it can't be done: `read` stays, and the screen says this. */
  says?: RegExp;
  /** What another window does between the read and the write of this one's request, and what must stand in the end. */
  crossed?: { by: string; act(win: Win, w: World): Promise<void>; read(w: World): unknown; want: unknown }[];
  /** Also pressed twice at once, and once with an answer that is lost after it was stored: both must end like one press. */
  once?: true;
  /** The requests held back in "during", when a save starts with another one. */
  holds?: RegExp;
  /** The promised value stands before what the person does first (Undo). */
  afterType?: true;
  /** Only these states (a line that shares its request with another line that has them all). */
  only?: State[];
  /** The page itself says so and sends nothing. */
  blocked?: true;
  /** Stored fields that may change with it (table/row/field). */
  may: RegExp;
  /** What the page shows of it after it is opened again. */
  shows?(win: Win, w: World): Promise<unknown>;
  /** `shows` looks at the visitor page. */
  visits?: true;
  shown?(w: World): unknown;
  /** What was typed and must still stand on the page after a failure. */
  typed?(win: Win, w: World): Promise<unknown>;
  /** What another window saves in between, and what must still be stored of it. "same" = the same action. */
  other?: { do(win: Win, w: World): Promise<void>; read(w: World): unknown; want(w: World): unknown; /** Judge only what the other window saved. */ alone?: true } | "same";
  /** An action of several requests, in order: a server error at each of them leaves all of it stored, or none. */
  steps?: RegExp[];
  /** Changed while the first press still runs: both must be stored in the end. */
  during?: { do(win: Win, w: World): Promise<void>; read(w: World): unknown; want(w: World): unknown };
}
export interface Fault5 { action: string; state: string; promised: string; stored: string; shown: string }

export function statesOf(line: Line): State[] {
  if (line.only) return line.only;
  if (!line.sends || line.blocked) return ["done"];
  return ["done", ...line.asks ? ["no" as const] : [], "refused", "crashed", "silent", ...line.other ? ["second window" as const] : [], ...line.during ? ["during" as const] : [], ...(line.crossed ?? []).map(c => `crossed by ${c.by}` as const), ...line.once ? ["pressed twice" as const, "answer lost" as const] : [], ...(line.steps ?? []).map((_, i) => `stopped at step ${i + 1}` as const)];
}

const short = (v: unknown, n = 260) => { const t = typeof v === "string" ? v : JSON.stringify(v) ?? "nothing"; return t.length > n ? t.slice(0, n) + "…" : t; };
const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);
export const report = (f: Fault5) => `action:   ${f.action}\nstate:    ${f.state}\npromised: ${short(f.promised)}\nstored:   ${short(f.stored)}\nshown:    ${short(f.shown)}`;

/** Every line of text a person can see. */
const text = (win: Win) => win.page.evaluate(`[...document.querySelectorAll('body')].flatMap(b => b.innerText.split('\\n')).map(s => s.trim()).filter(Boolean)`) as Promise<string[]>;
/** Done when the page is loaded, no request is under way and nothing was asked for 400 ms. */
export async function quiet(win: Win, w: World, limit = 15_000): Promise<void> {
  const end = Date.now() + limit;
  let still = 0;
  while (still < 8) {
    if (Date.now() > end) throw new Error("the page did not come to rest");
    const ready = await win.page.evaluate("document.readyState").catch(() => "loading");
    still = ready === "complete" && w.busy() === 0 ? still + 1 : 0;
    await win.page.waitForTimeout(50);
  }
}
/** The success words and the failure words of the screen. */
const SUCCESS = /(saved|applied|created|started|stopped|deleted|done)\b/i;
const FAILURE = /could ?n[o']t|couldn’t|can ?n[o']t|can’t|cannot|failed|fail|not (saved|stored|applied|deleted|allowed|changed)|nothing was|wasn[’']t|was not|try again|went wrong|error|someone else|changed (since|elsewhere)|reload/i;

export async function run(line: Line, state: State, product?: Product): Promise<Fault5[]> {
  const w = await startWorld(product), faults: Fault5[] = [];
  const say = (promised: unknown, stored: unknown, shown: unknown) => { faults.push({ action: `${line.id} «${line.words}»`, state, promised: short(promised), stored: short(stored), shown: short(shown) }); };
  try {
    await line.before?.(w);
    const start = line.read(w), want = line.want(w);
    if (line.sends && !line.says && !line.afterType && same(start, want)) throw new Error(`SETUP (not a red): ${line.id} already stands in the database: ${short(want)}`);
    const win = await w.open(line.at(w));
    await quiet(win, w);
    const second = state === "second window" ? await w.open(line.at(w)) : null;
    if (second) await quiet(second, w);
    if (second && line.other) {
      const from = w.writes.length;
      if (line.other === "same") { await line.type?.(second, w); await line.press(second, w); } else await line.other.do(second, w);
      await quiet(second, w);
      const got = line.other === "same" ? line.read(w) : line.other.read(w), hope = line.other === "same" ? want : line.other.want(w);
      if (!same(got, hope)) throw new Error(`SETUP (not a red): the other window did not save: ${short(got)}, wanted ${short(hope)}; sent ${short(w.writes.slice(from).map(x => `${x.method} ${x.path} ${x.status}`))}; page ${short((await text(second)).slice(-12))}`);
      await win.page.bringToFront();
    }
    await line.type?.(win, w);
    await quiet(win, w);
    const before = w.stored(), base = line.read(w), had = new Set(await text(win)), typed = await line.typed?.(win, w);
    const from = w.writes.length;
    win.asked.length = 0;
    const sent = () => w.writes.slice(from).filter(x => line.sends?.test(`${x.method} ${x.path}`));
    const press = async () => {
      const count = sent().length;
      await line.press(win, w);
      if (!line.sends) return quiet(win, w);
      // The answer itself, or five seconds in which the button sent nothing.
      const end = Date.now() + 5_000;
      while (sent().length === count && Date.now() < end && !line.blocked && (win.yes || !win.asked.length)) await win.page.waitForTimeout(25);
      await quiet(win, w);
    };
    const shownNow = async () => {
      const fresh = (await text(win)).filter(t => !had.has(t)), first = fresh.filter(t => FAILURE.test(t) || MACHINE.test(t) || SUCCESS.test(t));
      return [...win.asked, ...first, ...fresh.filter(t => !first.includes(t))].join(" / ");
    };

    if (state === "no") {
      win.yes = false;
      await press();
      if (!win.asked.some(q => line.asks!.test(q))) say(`a question that holds ${line.asks}`, changed(before, w.stored()).join("; ") || "nothing changed", win.asked.join(" / ") || "no question");
      else if (changed(before, w.stored()).length) say("nothing changes after “no”", changed(before, w.stored()).join("; "), await shownNow());
      return faults;
    }
    if (state === "refused" || state === "crashed" || state === "silent") {
      w.fault = { on: line.sends!, how: state as Fault };
      await press();
      const shown = await shownNow();
      if (!sent().length) { say(line.promise, "nothing was sent", shown || "nothing new"); return faults; }
      const moved = changed(before, w.stored()).filter(c => !line.may.test(c));
      if (moved.length) say("a failed press stores nothing beside it", moved.join("; "), shown);
      if (!same(line.read(w), base)) say("a failed press leaves the stored value", line.read(w), shown);
      if (!FAILURE.test(shown) && !(state === "refused" && shown.includes(REASON))) say("a message that it failed", "nothing changed", shown || "nothing is said");
      else if (MACHINE.test(shown)) say("a sentence a person understands", "nothing changed", shown);
      else if (state === "refused" && !shown.includes(REASON)) say(`the reason the server gave: ${REASON}`, "nothing changed", shown);
      if (typed !== undefined) {
        const left = await line.typed!(win, w).catch(() => "gone");
        if (!same(left, typed)) say(`what was typed stays on the page: ${short(typed)}`, line.read(w), left);
      }
      // The server is well again: the same press must do it, without a reload.
      w.fault = null;
      if (typed !== undefined) {
        await press().catch(() => {});
        if (!same(line.read(w), want)) say(`the second press does it: ${short(want)}`, line.read(w), await shownNow());
      }
      return faults;
    }
    if (state.startsWith("crossed")) {
      const cross = line.crossed!.find(c => state === `crossed by ${c.by}`)!, second = await w.open(line.at(w));
      await quiet(second, w);
      let met = false;
      w.midway = { on: line.sends!, act: async () => {
        met = true;
        const count = w.writes.length, end = Date.now() + 8_000;
        await cross.act(second, w);
        while (!w.writes.slice(count).some(x => x.status !== "none") && Date.now() < end) await second.page.waitForTimeout(25);
        await second.page.waitForTimeout(200); // its later requests, when it has more than one
      } };
      await win.page.bringToFront();
      await press();
      if (!met) throw new Error(`SETUP (not a red): the request never came to its write; sent ${JSON.stringify(sent())}; page ${short(await shownNow())}`);
      if (!same(cross.read(w), cross.want)) say(cross.want, cross.read(w), `${await shownNow()} // other window: ${second.asked.join(" / ")}`);
      const shown = await shownNow();
      if (!same(line.read(w), want) && !FAILURE.test(shown)) say(want, line.read(w), shown || "nothing new");
      return faults;
    }
    if (state === "pressed twice" || state === "answer lost") {
      // A press that is not possible (the button is off or gone) is fine; it is given two seconds.
      const again = () => Promise.race([line.press(win, w).catch(() => {}), win.page.waitForTimeout(2_000)]);
      if (state === "pressed twice") {
        let free = () => {};
        w.hold = { on: line.sends!, until: new Promise<void>(done => { free = done; }) };
        await line.press(win, w);
        await again();
        free();
        w.hold = null;
        await quiet(win, w);
        if (!same(line.read(w), want)) say(want, line.read(w), await shownNow());
        return faults;
      }
      w.fault = { on: line.sends!, how: "lost" };
      await press();
      const shown = await shownNow();
      if (!same(line.read(w), want)) say(want, line.read(w), shown);
      if (MACHINE.test(shown)) say("a sentence a person understands", line.read(w), shown);
      w.fault = null;
      await again();
      await quiet(win, w);
      if (!same(line.read(w), want)) say(`pressed again it stays one: ${short(want)}`, line.read(w), await shownNow());
      return faults;
    }
    if (state.startsWith("stopped")) {
      w.fault = { on: line.steps![Number(state.split(" ").at(-1)) - 1]!, how: "crashed" };
      await press();
      const shown = await shownNow(), got = line.read(w);
      if (same(got, want)) return faults;
      if (!same(got, base)) say(`all of it is stored (${short(want, 90)}) or none of it (${short(base, 90)})`, got, shown);
      if (!FAILURE.test(shown)) say("a message that it failed", got, shown || "nothing is said");
      return faults;
    }
    if (state === "during") {
      let free = () => {};
      w.hold = { on: line.holds ?? line.sends!, until: new Promise<void>(done => { free = done; }) };
      await line.press(win, w);
      const end = Date.now() + 5_000;
      const held = () => w.writes.slice(from).some(x => (line.holds ?? line.sends!).test(`${x.method} ${x.path}`));
      while (!held() && Date.now() < end) await win.page.waitForTimeout(25);
      const during = await line.during!.do(win, w).then(() => null, (e: Error) => e.message.split("\n")[0]!);
      await line.press(win, w).catch(() => {});
      free();
      w.hold = null;
      await quiet(win, w);
      if (!same(line.during!.read(w), line.during!.want(w))) await line.press(win, w).catch(() => {});
      await quiet(win, w);
      if (!same(line.read(w), want)) say(want, line.read(w), await shownNow());
      // A page that takes no typing while it saves loses nothing either.
      if (!during && !same(line.during!.read(w), line.during!.want(w))) say(`typed while the first save ran: ${short(line.during!.want(w))}`, line.during!.read(w), await shownNow());
      return faults;
    }

    // "done" and "second window": the press goes through.
    await press();
    const shown = await shownNow(), got = line.read(w), after = w.stored();
    if (line.asks && !win.asked.some(q => line.asks!.test(q))) say(`a question that holds ${line.asks}`, changed(before, after).slice(0, 4).join("; "), shown || "no question");
    if (state === "second window") {
      const kept = line.other === "same" ? true : same(line.other!.read(w), line.other!.want(w));
      if (!kept) say(`the other window's save stays: ${short((line.other as { want(w: World): unknown }).want(w))}`, (line.other as { read(w: World): unknown }).read(w), shown || "nothing new");
      if (!(line.other as { alone?: true }).alone && !same(got, want) && !FAILURE.test(shown)) say(want, got, shown || "nothing new");
      if (MACHINE.test(shown)) say("a sentence a person understands", got, shown);
      return faults;
    }
    const missed = line.sends && !line.says && !sent().length;
    if (missed) say(line.promise, same(got, base) ? `unchanged, nothing was sent: ${short(got, 120)}` : got, shown || "nothing new");
    else if (!same(got, want)) say(want, got, shown || "nothing new");
    const said = line.blocked ? (await text(win)).join(" / ") : shown;
    if (line.says && (!line.says.test(said) || MACHINE.test(shown))) say(`a sentence that holds ${line.says}`, "nothing changed", shown || "nothing is said");
    if (!line.says && FAILURE.test(shown) && !SUCCESS.test(shown)) say(line.promise, got, shown);
    const beside = changed(before, after).filter(c => !line.may.test(c));
    if (beside.length) say("nothing else changes", beside.slice(0, 5).join("; "), shown);
    if (line.shows && !missed) {
      const again = line.visits ? await w.visit() : line.sends ? await w.open(line.at(w)) : win;
      await quiet(again, w);
      const drawn = await line.shows(again, w), hope = line.shown ? line.shown(w) : want;
      if (!same(drawn, hope)) say(`opened again, the page shows ${short(hope)}`, got, drawn);
    }
    return faults;
  } finally { await w.stop(); }
}
export const at = (path: string) => `${ORIGIN}${path}`;
export type { Obj };
