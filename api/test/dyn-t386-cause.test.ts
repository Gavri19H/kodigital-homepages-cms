// T386, the browser half of the causes. Nothing is judged here: each case stores
// one choice, reads canvas and visitor's page at 390, and prints a line a reading:
// CAUSE <row> <side> <what> <value>. Red only when a reading could not be taken.
import type { Frame, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { N, phone, reload, type Obj } from "./helpers/dyn-t308-page";
import { Session, type Setting, type Value } from "./helpers/dyn-t386-settings";

type Side = "canvas" | "page";
type At = Frame | Page;
type Reading = Record<string, unknown>;

/** Shared words of the scripts below. They run in the page, so they are text (the tests' types hold no DOM). */
const PROBE = `
  const root = document.querySelector('[data-question-id="' + Q + '"],[data-lg-dyn-id="' + Q + '"]');
  if (!root) throw Error("part absent " + Q);
  const wait = ms => new Promise(r => setTimeout(r, ms)), css = (e, p) => getComputedStyle(e, p);
  const all = s => [...(root.matches(s) ? [root] : []), ...root.querySelectorAll(s)];
  const seen = e => !!e && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const must = (e, what) => { if (!e) throw Error("no " + what); return e; };
  const marks = e => Object.fromEntries([...e.attributes].filter(a => /^data-(l\\d|lg-(motion|loop)|btn-fill|p03)/.test(a.name)).map(a => [a.name, a.value]));
  const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(n => Math.round(n * 10) / 10); };
  const button = () => all("[data-lg-continue],button.lg-continue")[0] ?? [...document.querySelectorAll("[data-lg-continue],button.lg-continue")].find(seen);
  const inputs = () => all("input:not([type=hidden]),textarea").filter(seen);
  const cards = () => all("button[data-lg-choice]").filter(e => e.getClientRects().length);
  const named = a => a.animationName ?? (a.transitionProperty ? "transition:" + a.transitionProperty : "script:" + (a.id || "?"));
`;
const read = (at: At, q: string, body: string) =>
  at.evaluate(`(async () => { const Q = ${N(q)}; ${PROBE} ${body} })()`) as Promise<Reading>;

/* ---------- what is read ---------- */

const BORDER = `const e = must(inputs()[0], "field"), s = css(e);
  return { colour: s.borderBottomColor, width: s.borderBottomWidth, focused: document.activeElement === e, invalid: e.getAttribute("aria-invalid") };`;
const FOCUS = `must(inputs()[0], "field").focus(); await wait(500); ${BORDER}`;
const BLUR = `must(inputs()[0], "field").blur(); await wait(500); ${BORDER}`;
const BUTTON = `const s = css(must(button(), "button"));
  return { background: s.backgroundColor, image: s.backgroundImage, border: s.borderTopWidth + " " + s.borderTopStyle + " " + s.borderTopColor, ink: s.color, marks: marks(button()) };`;
const NO_MARK = `const b = must(button(), "button"), had = b.hasAttribute("data-btn-fill");
  b.removeAttribute("data-btn-fill"); await wait(500);
  const after = await (async () => { ${BUTTON} })(); return { markWasThere: had, ...after };`;
const REVEAL = `for (let i = 0; i < 50 && cards().length < 2; i++) await wait(100);
  const e = must(cards()[1], "second answer"), s = css(e), host = e.closest("[data-l2-motion]");
  return { delay: s.animationDelay, name: s.animationName, motionMark: host ? host.getAttribute("data-l2-motion") : null };`;
const PICK = `for (let i = 0; i < 50 && !cards().length; i++) await wait(100);
  const e = must(cards()[0], "answer"), before = new Set(document.getAnimations()), on = new Set(), elsewhere = new Set();
  const host = e.closest("[data-l2-picked]"); let during = {}, picked = false;
  e.click();
  for (const end = performance.now() + 1500; performance.now() < end;) {
    await new Promise(r => requestAnimationFrame(r));
    picked ||= e.matches("[aria-checked=true],[aria-pressed=true],.lg-selected");
    during = { ...during, ...marks(e) };
    for (const a of document.getAnimations()) if (!before.has(a) && a.effect?.target) (e.contains(a.effect.target) ? on : elsewhere).add(named(a));
  }
  return { onAnswer: [...on], elsewhere: [...elsewhere], picked, marks: during, pickedMark: host ? host.getAttribute("data-l2-picked") : null };`;
const LETTERS = `const b = must(button(), "button"), l = must(b.querySelector(".lg-btn-label"), "label in the button");
  const of = e => { const s = css(e); return { transform: s.textTransform, spacing: s.letterSpacing, size: s.fontSize }; };
  return { label: of(l), button: of(b), marks: marks(b) };`;
const PULSE = `const steps = []; let last = "", looked = 0;
  for (let i = 0; i <= 16; i++) {
    const b = button(); let now = "no button";
    if (b) {
      looked++;
      const host = b.closest("[data-lg-motion]"), loop = b.closest("[data-lg-loop]");
      now = JSON.stringify({ style: css(b).animationName, duration: css(b).animationDuration,
        running: b.getAnimations({ subtree: true }).map(a => named(a) + "/" + a.playState), around: host && host !== b ? css(host).animationName : null,
        motion: host ? host.getAttribute("data-lg-motion") : null, loop: loop ? loop.getAttribute("data-lg-loop") : null });
    }
    if (now !== last) steps.push({ ms: i * 250, saw: b ? JSON.parse(now) : now });
    last = now; await wait(250);
  }
  if (!looked) throw Error("no button in 4 s");
  return { steps, still: matchMedia("(prefers-reduced-motion: reduce)").matches };`;
/** With the address in place: where the tick stands, beside the input or nowhere. */
const TICK = `await wait(700); const e = must(inputs()[0], "field"), around = e.closest(".lg-field-boxed,.lg-field") ?? e.parentElement;
  const tick = around.querySelector("[data-l2-valid-tick]"), s = tick && css(tick);
  return { value: e.value, there: !!tick, visible: seen(tick), insideRoot: !!root.querySelector("[data-l2-valid-tick]"), root: root.tagName,
    onPage: document.querySelectorAll("[data-l2-valid-tick]").length, tick: tick && { box: box(tick), opacity: s.opacity, visibility: s.visibility, display: s.display },
    around: marks(around), field: marks(e) };`;
const TYPE = `const f = must(inputs()[0], "field"); f.focus(); f.value = "tester@example.org";
  for (const t of ["input", "change"]) f.dispatchEvent(new Event(t, { bubbles: true })); f.blur(); ${TICK}`;
const FIELDS = `document.activeElement?.blur?.(); await wait(500); must(inputs()[0], "field");
  return { boxes: inputs().map(e => {
    const s = css(e), l = e.closest(".lg-field-boxed,.lg-field")?.querySelector(".lg-label") ?? (e.id ? document.querySelector('label[for="' + CSS.escape(e.id) + '"]') : null);
    const b = e.getBoundingClientRect(), r = l?.getBoundingClientRect(), t = l && css(l);
    return { type: e.type, look: e.getAttribute("data-p03-look"), box: box(e), borders: ["Top", "Right", "Bottom", "Left"].map(k => s["border" + k + "Width"] + " " + s["border" + k + "Style"]).join(", "),
      label: l && { text: l.textContent.trim(), rect: box(l), size: t.fontSize, clip: t.clipPath, position: t.position, hiddenBySize: r.width <= 1 || r.height <= 1,
        place: r.bottom <= b.top + 1 ? "above" : r.top >= b.top - 1 && r.bottom <= b.bottom + 1 ? "inside" : "across" } };
  }) };`;

/* ---------- one stored choice, both sides ---------- */

const setting = (part: string, name: string, control: string, path: string, measure: string, choices: Record<string, Value>): Setting =>
  ({ piece: 0, part, name, control: part + "/" + control, path: "props.dyn." + path, measure, choices });
const partOf = (body: Obj) => body.content_json.components[1] as Obj;

function put(o: Obj, path: string, value: Value) {
  const keys = path.split("."), leaf = keys.pop()!;
  let at = o;
  for (const k of keys) at = (at[k] ??= {}) as Obj;
  at[leaf] = value;
}

class Case {
  readonly missed: string[] = [];
  constructor(readonly s: Session, readonly r: Setting, readonly choice: string) {}
  say(side: Side | "store", what: string, value: unknown) { console.log(`CAUSE ${this.r.name} ${side} ${this.choice}: ${what} ${N(value)}`); }

  /** Press the panel's own choice and save it. When that does not store anything, the value is written into the section. */
  async store() {
    const { s, r, choice } = this;
    s["row"] = r; s["width"] = 390; s["begin"](choice);
    await s["prepare"](false);
    const clean = N(await s["read"]());
    let how = "pressed";
    try { await s["pick"](choice); await s["save"](); } catch (e) { how = "press failed: " + String(e).replace(/\s+/g, " ").slice(0, 300); }
    if (N(await s["read"]()) === clean) {
      const body = JSON.parse(clean) as Obj;
      put(partOf(body), r.path, r.choices[choice]!);
      await s.w.s.send("PATCH", s["section"], body);
      how += "; written into the section";
      await reload(s["p"]); await s["open"]();
    }
    const c = partOf(await s["read"]());
    this.say("store", how, { dyn: c.props?.dyn ?? null, look: c.look ?? null });
    // Session draws while it opens a side. This reading neither types nor presses.
    s["row"] = { ...r, measure: "labelSize" }; s["target"] = null;
  }
  async canvas(): Promise<Frame> {
    await this.s["canvas"]();
    const frame = await (await this.s["p"].locator(phone).elementHandle())?.contentFrame();
    if (!frame) throw Error("missing preview");
    return frame;
  }
  async page(): Promise<Page> {
    await this.s["live"]();
    const page = this.s.page;
    if (!page) throw Error("missing visitor's page");
    return page;
  }
  /** One side; a reading that fails is told and does not hide the other side. */
  async side(side: Side, reads: (at: At, take: (what: string, script: string) => Promise<void>) => Promise<void>) {
    try {
      const at = side === "canvas" ? await this.canvas() : await this.page();
      await reads(at, async (what, script) => { this.say(side, what, await read(at, this.s.one.q, script)); });
    } catch (e) {
      const why = String(e).replace(/\s+/g, " ").slice(0, 500);
      this.missed.push(side + ": " + why);
      this.say(side, "NOT MEASURED", why);
    }
  }
  both = async (what: string, script: string) => {
    for (const side of ["canvas", "page"] as const) await this.side(side, (_, take) => take(what, script));
  };
}

function part(entry: string, cases: (run: (name: string, r: Setting, body: (c: Case) => Promise<void>) => void) => void) {
  describe(entry, () => {
    let session: Session | undefined, issue: unknown;
    beforeAll(async () => { try { session = await Session.start(entry); } catch (e) { issue = e; } }, 600_000);
    afterAll(async () => { await session?.close(); }, 60_000);
    cases((name, r, body) => it(r.name + " " + name, async () => {
      if (!session) throw Error("not opened: " + String(issue));
      const missed: string[] = [];
      for (const choice of Object.keys(r.choices)) {
        const c = new Case(session, r, choice);
        try { await c.store(); await body(c); } catch (e) { c.say("store", "NOT MEASURED", String(e).replace(/\s+/g, " ").slice(0, 500)); c.missed.push(String(e)); }
        missed.push(...c.missed.map(m => choice + " " + m));
      }
      expect(missed, "readings that could not be taken").toEqual([]);
    }, 600_000));
  });
}

/* ---------- the eight cases ---------- */

part("part-email", run => {
  run("border opacity, focused and after blur", setting("part-email", "3-22", "style/border-opacity", "field_appearance.border_opacity", "opacity", { "25": 25, "80": 80 }), async c => {
    for (const side of ["canvas", "page"] as const) await c.side(side, async (_, take) => {
      await take("at opening", BORDER);
      await take("focused", FOCUS);
      await take("after blur", BLUR);
    });
  });
  run("valid tick", setting("part-email", "3-19", "animation/when-the-answer-is-valid", "answer_motion.valid", "valid", { "Tick appears": "tick_appears" }), async c => {
    await c.side("canvas", (_, take) => take("tick after a valid address", TYPE));
    await c.side("page", async (at, take) => {
      await take("tick before typing", TICK);
      const q = c.s.one.q, own = `[data-question-id="${q}"]`;
      const field = at.locator(`input${own}, ${own} input:not([type=hidden])`).filter({ visible: true }).first();
      await field.click();
      await field.pressSequentially("tester@example.org");
      await take("tick while typing", TICK);
      await field.press("Tab");
      await take("tick after leaving the field", TICK);
    });
  });
  run("label and box", setting("part-email", "3-21", "style/look", "field_appearance.look", "field", { "Box only": "box", "Label above": "label_above", Underline: "underline" }),
    c => c.both("label and box", FIELDS));
});

part("part-button", run => {
  run("look Filled, and without the theme's mark", setting("part-button", "2-13", "style/look", "button_look.look", "button", { Filled: "fill" }), async c => {
    await c.side("canvas", async (_, take) => {
      await take("on", BUTTON);
      await take("off, data-btn-fill removed", NO_MARK);
    });
    await c.side("page", (_, take) => take("on", BUTTON));
  });
  run("letters", setting("part-button", "2-12", "style/letters", "button_look.letters", "letters", { "CAPITALS, spaced": "caps_spaced", Aa: "as_typed" }),
    c => c.both("letters", LETTERS));
  run("pulse for 4 s", setting("part-button", "2-14", "animation/pulse-period", "motion.pulse_s", "pulse", { "1": 1 }), async c => {
    await c.side("canvas", (_, take) => take("animations", PULSE));
    await c.side("page", async (_, take) => {
      const page = c.s.page!;
      await page.reload({ waitUntil: "domcontentloaded" });
      await take("animations from the opening", PULSE);
    });
  });
});

part("part-car", run => {
  run("one after another", setting("part-car", "1-4", "animation/answers-come-in", "limit.reveal", "reveal", { "One after another": "one_by_one" }),
    c => c.both("answer 2", REVEAL));
  run("pop on a pick", setting("part-car", "1-6", "animation/when-an-answer-is-picked", "answer_motion.picked", "picked", { Pop: "pop" }),
    c => c.both("animations after the pick", PICK));
});

part("part-contact", run => {
  // The group's list holds no Box only.
  run("labels and boxes", setting("part-contact", "6-34", "style/look", "group_look.look", "group", { "Labels above": "label_above", Underline: "underline" }),
    c => c.both("labels and boxes", FIELDS));
});
