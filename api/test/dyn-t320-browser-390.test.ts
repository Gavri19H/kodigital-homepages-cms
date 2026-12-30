// T320 cut one. Real Studio, real plans and the visitor renderer. Only delivery of a plan is delayed.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/router";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { settle } from "./helpers/dyn-t239-pieces";
import { chooseElement, studioControl } from "./helpers/part-style";
import { editSection } from "./helpers/t39-stage";
import { canvas, editor, go_on, openStage, text, type Frame, type Locator, type Obj, type Page, type Stage } from "./helpers/t41-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const key = "size.max_width";
const widthRow = '[data-look-preset="part-card/style/width"]';
const heightRow = '[data-insp-control="part-card/style/more-placement/height"]';
const chips = ':scope > [data-look-control="chips"]';
const reset = ':scope > [data-look-reset]';
const undo = '[data-studio-topbar] [data-studio-act="undo"]';
type Sample = { section: string; quote: string; funnel: string; qid: string };
let stage: Stage, equal: Sample, different: Sample, typing: Sample, drag: Sample, plain: Sample;

async function theme(s: Sample, looks: Obj) {
  await stage.send("PUT", `/funnels/${s.funnel}/theme`, { theme_json: { looks: { info_card: looks } } });
}
beforeAll(async () => {
  stage = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  const first = await stage.section("Welcome", [text("welcome", "Welcome"), go_on("start")]);
  async function sample(n: number, name: string, props: Obj, height = false) {
    const card: Obj = makePart("part-card", n);
    card.props = props;
    card.children = [text("line", "Sample")];
    if (height) card.design_overrides = { size: { height: "medium" } };
    const section = await stage.section(name, [card, go_on()]);
    const { id, funnel } = await stage.funnel(name, first, [section]);
    return { section, quote: id, funnel, qid: String(card.question_id) };
  }
  // Old props.width, not a look. Compare the CSS cap even when the phone is narrower than the cap.
  equal = await sample(1, "Same width", { width: "m" });
  different = await sample(2, "Wider underneath", { width: "m" });
  typing = await sample(3, "Spacing", { width: "m" });
  drag = await sample(4, "Height", { padding: "none" }, true);
  plain = await sample(5, "Design alone", {});
  await theme(equal, { [key]: 420 });
  await theme(different, { [key]: 500 });
}, 60_000);
afterAll(async () => { await stage?.close(); });

// Like dyn-t239-pieces.answers, pass the request to the in-memory admin router. route.fetch
// would bypass the stage. Gate only this Card and role (Timing and other parts can also plan).
interface Gate {
  width?: number; latch: Promise<void>; open: () => void; ready: boolean; released: boolean; delivered: boolean; error: string;
  held(): Promise<void>; release(): Promise<void>;
}
async function plans(page: Page, sample: Sample) {
  function hold(width?: number): Gate {
    let open!: () => void;
    const latch = new Promise<void>(done => { open = done; });
    const gate: Gate = {
      width, latch, open, ready: false, released: false, delivered: false, error: "",
      async held() {
        await expect.poll(() => gate.error || gate.ready, { timeout: 10_000,
          message: width === undefined ? "opening Card plan" : "Card width plan " + width }).toBe(true);
      },
      async release() {
        await gate.held();
        gate.released = true;
        open();
        await expect.poll(() => gate.error || gate.delivered, { message: "browser received the held plan" }).toBe(true);
      },
    };
    gates.push(gate);
    return gate;
  }
  const gates: Gate[] = [];
  await page.route("**/api/admin/leadgen/looks/plan", async route => {
    const request = route.request(), body = request.postDataJSON();
    const gate = body.scope === "part" && body.targetId === sample.section &&
      body.part?.questionId === sample.qid && body.role === "info_card" &&
      gates.find(g => !g.released && (g.width === undefined ? !body.changes : body.changes?.[key] === g.width));
    if (!gate) return route.fallback();
    try {
      const res = await stage.ask(new URL(request.url()).pathname, {
        method: request.method(), headers: request.headers(), body: request.postData(),
      });
      const bytes = await res.text(), data = JSON.parse(bytes);
      if (!res.ok || data.refused?.length || !(body.changes ? data.node : data.model)) {
        gate.error = `plan ${res.status}: ${bytes.slice(0, 250)}`;
      }
      gate.ready = true;
      await gate.latch;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
      const response = await request.response();
      if (!response || await response.finished()) throw Error("Plan did not finish");
      gate.delivered = true;
    } catch (error) { gate.error = String(error); }
  });
  return { hold, close() { for (const g of gates) g.open(); } };
}
type Hold = Awaited<ReturnType<typeof plans>>["hold"];

async function unfold(style: Locator) {
  await style.evaluate(async (tab: any) => {
    const doc = tab.ownerDocument, win = doc.defaultView;
    await doc.fonts.ready;
    const closed = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold],[data-look-tab-toggle])';
    const folds = () => [...tab.querySelectorAll(closed)].filter(e => e.checkVisibility() && e.offsetHeight);
    for (let pass = 0; pass < 12; pass++) {
      for (const fold of folds()) if (fold.matches(closed)) fold.click();
      await new Promise<void>(done => win.requestAnimationFrame(() => win.requestAnimationFrame(() => done())));
      if (!folds().length) return;
    }
    throw Error("Style fold stayed closed");
  });
}

async function ready(style: Locator) {
  if (!await style.isVisible()) {
    await style.locator('xpath=ancestor::*[@data-insp-entry]').locator('[data-insp-tab-btn="Style"]').click();
  }
  await chooseElement(style, "info_card");
  await style.locator(widthRow).waitFor({ state: "attached" });
  await unfold(style);
  await settle(style.page());
}

async function openStyle(page: Page, s: Sample, width: number) {
  await page.goto(editSection(s.section, s.quote), { timeout: 15_000 });
  const part = `.lg-card-panel[data-question-id="${s.qid}"]`;
  const frame = await canvas(page, width, part);
  const panel = page.locator('.studio-cell-inspector [data-insp-entry="part-card"]:visible');
  const layer = `[data-outline-qid="${s.qid}"]`;
  const selected = async () => await panel.isVisible() && await page.locator(layer + "[data-outline-selected]").count() > 0;
  await expect.poll(async () => {
    if (!await selected()) await page.locator(layer + " [data-outline-row]").first().evaluate((e: any) => e.click());
    return selected();
  }, { message: "Card inspector" }).toBe(true);
  await panel.locator('[data-insp-tab-btn="Style"]').click();
  const style = panel.locator('[data-insp-tab="Style"]');
  await style.waitFor();
  return { frame, part, style, row: style.locator(widthRow) };
}

type View = Awaited<ReturnType<typeof openStyle>> & {
  page: Page; hold: Hold; opening?: ReturnType<Hold>; sample: Sample;
};

async function run(width: number, sample: Sample, work: (v: View) => Promise<void>, lateOpen = false) {
  const page = await editor(stage, width);
  page.setDefaultTimeout(8_000);
  const routes = await plans(page, sample);
  try {
    const opening = lateOpen ? routes.hold() : undefined;
    const view = await openStyle(page, sample, width);
    if (opening) { await opening.held(); await unfold(view.style); }
    else await ready(view.style);
    await work({ ...view, page, sample, hold: routes.hold, opening });
  } finally {
    routes.close();
    try {
      expect.soft(page.said, "page errors").toEqual([]);
      const widths = await page.evaluate(() => {
        const w = globalThis as any, d = w.document;
        const panel = d.querySelector(".studio-cell-inspector");
        return [d.documentElement.scrollWidth - w.innerWidth, panel.scrollWidth - panel.clientWidth];
      });
      expect.soft(widths[0]!, "page overflow").toBeLessThanOrEqual(0);
      expect.soft(widths[1]!, "inspector overflow").toBeLessThanOrEqual(0);
    } finally { await page.context().close(); }
  }
}

// Let independent observations run even when today's editor misses a required state.
async function check(name: string, work: () => Promise<unknown>) {
  try { await work(); }
  catch (error) { expect.soft(error, name).toBeUndefined(); }
}

async function accepted(page: Page) {
  await page.waitForFunction(() => {
    const w = globalThis as any;
    return !w.__LG_INSPECTOR__.studio.waiting().length &&
      w.document.querySelector('[data-insp-entry="part-card"]:not([hidden]) select[data-here-role]:enabled');
  });
  await settle(page);
}

function drawn({ frame, part }: { frame: Frame; part: string }) {
  return frame.locator(part).evaluate((el: any) => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return { cap: css.maxWidth, height: Math.round(el.getBoundingClientRect().height), min: css.minHeight };
  });
}

async function cap(v: View, want: string) {
  await expect.poll(async () => (await drawn(v)).cap, { timeout: 4_000, message: "canvas max-width" }).toBe(want);
}

type Paint = {
  time: number; picked: string; word: string; mark: boolean; reset: boolean;
  height: number; scroll: number[]; cap: string; grey: string;
};

// Read the visible bar OR its narrow list. The exact editor below the bar carries
// the number/unit or the inherited word. Never read a hidden chip as the word.
async function watch(v: View) {
  await v.row.evaluate((row: any) => row.scrollIntoView({ block: "center", behavior: "instant" }));
  await settle(v.page);
  await v.page.evaluate(({ widthRow, part }) => {
    const w = globalThis as any, doc = w.document;
    const visible = (el: any) => el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.offsetHeight;
    function choice(box: any) {
      const nodes = [...box.querySelectorAll('select,button[aria-pressed=true]')].filter(visible);
      return nodes.map(el => (el.tagName === "SELECT" ? el.selectedOptions[0]?.textContent : el.textContent)?.trim()).join("|");
    }
    function read(): Paint {
      const row = doc.querySelector('[data-insp-entry="part-card"]:not([hidden]) [data-insp-tab="Style"] ' + widthRow);
      const bar = row?.querySelector(':scope > [data-look-control=chips]'), exact = row?.querySelector("[data-look-input]");
      const number = exact?.querySelector('input[type=number]');
      const value = visible(number) ? number.value || number.placeholder : "";
      const unit = exact && choice(exact);
      const colour = exact && [...exact.querySelectorAll("select,button[aria-pressed=true]")].find(visible);
      const scroll = [w.scrollY];
      for (let el = row?.parentElement; el && el !== doc.body; el = el.parentElement) {
        if (/auto|scroll/.test(w.getComputedStyle(el).overflowY)) scroll.push(el.scrollTop);
      }
      const canvas = doc.querySelector("#lg-studio-canvas-frame")?.contentDocument;
      const card = canvas?.querySelector(part);
      const button = row?.querySelector(":scope > [data-look-reset]");
      return {
        time: w.performance.now(), picked: bar ? choice(bar) : "(missing)",
        word: value ? value + " " + unit : unit ?? "(missing)",
        mark: !!visible(row?.querySelector(":scope > [data-here-dot]")),
        reset: !!visible(button) && !button.disabled,
        height: visible(row) ? row.getBoundingClientRect().height : 0, scroll,
        cap: card?.offsetHeight ? canvas.defaultView.getComputedStyle(card).maxWidth : "(missing)",
        grey: colour ? w.getComputedStyle(colour).color : "",
      };
    }
    const tape = w.t320 = { read, frames: [] as Paint[], before: read(), recording: false, stop };
    // Arm in capture, before Studio handles the press. A list change can dispatch a nested chip click.
    const start = (event: any) => {
      if (tape.recording || !event.target.closest(widthRow) ||
        !event.target.closest('[data-look-control=chips],[data-look-reset]')) return;
      tape.recording = true;
      w.requestAnimationFrame(tick);
    };
    function tick() {
      if (!tape.recording) return;
      tape.frames.push(read());
      w.requestAnimationFrame(tick);
    }
    doc.addEventListener("click", start, true);
    doc.addEventListener("change", start, true);
    function stop() {
      tape.recording = false;
      doc.removeEventListener("click", start, true);
      doc.removeEventListener("change", start, true);
    }
  }, { widthRow, part: v.part });
}

const face = (page: Page): Promise<Paint> => page.evaluate(() => (globalThis as any).t320.read());
async function heldFrames(page: Page) {
  await page.waitForFunction(() => (globalThis as any).t320.frames.length >= 2);
  return page.evaluate(() => (globalThis as any).t320.frames.length) as Promise<number>;
}
async function finish(page: Page, duration = 0): Promise<{ before: Paint; frames: Paint[] }> {
  // Start the tail only after the real reply has arrived AND the editor has settled.
  return page.evaluate(async ms => {
    const w = globalThis as any, tape = w.t320, end = w.performance.now() + ms;
    if (!tape.recording) throw Error("No press recorded");
    while (!tape.frames.length || tape.frames.at(-1).time < end) {
      await new Promise<void>(done => w.requestAnimationFrame(() => done()));
    }
    tape.stop();
    return { before: tape.before, frames: tape.frames };
  }, duration);
}

const pick = (v: View, word: string) => studioControl(v.row.locator(chips)).pick(word);
const wrong = (frames: Paint[], valid: (f: Paint) => boolean, why: string) =>
  expect.soft(frames.find(f => !valid(f)), why).toBeUndefined();

async function pressSmall(v: View) {
  const plan = v.hold(320);
  await watch(v);
  await pick(v, "Small");
  await plan.held();
  await heldFrames(v.page);
  return plan;
}

// Red today: a saved equal width gets a presence dot and a mapped press can
// wait for the plan to draw. Green to keep: immediate selection and stable geometry.
async function flicker(v: View) {
  const { page } = v;
  await cap(v, "420px");
  const plan = await pressSmall(v);
  await check("Small reaches the canvas before the reply", () => cap(v, "320px"));
  const held = await heldFrames(page);
  await plan.release();
  await accepted(page);
  await cap(v, "320px");
  const { before, frames } = await finish(page, 500);
  expect.soft(before).toMatchObject({ picked: "Medium", word: "420 px", mark: false });
  expect.soft(before.height).toBeGreaterThan(0);
  wrong(frames, f => f.picked === "Small", "Small from the first painted picture");
  wrong(frames, f => ["", "420 px", "320 px"].includes(f.word), "no third word");
  wrong(frames.slice(0, held), f => !f.mark, "no difference claimed before the reply");
  wrong(frames, f => f.height === before.height && JSON.stringify(f.scroll) === JSON.stringify(before.scroll),
    "row height and scroll positions stay put");
  const flips = frames.filter((f, i) => f.mark !== (i ? frames[i - 1]! : before).mark);
  expect.soft(flips.length, "mark flickered").toBeLessThanOrEqual(1);
  wrong(frames.slice(0, held), f => !f.reset || before.reset, "no new Reset claim before the reply");
  const resolved = frames.findIndex(f => f.mark);
  if (resolved >= 0) wrong(frames.slice(resolved), f => f.reset && f.word === "320 px", "mark, word and Reset agree");
  expect.soft(frames.at(-1)).toMatchObject({ picked: "Small", word: "320 px", mark: true, reset: true, cap: "320px" });

  // Two actual choices, with a different winning word and mark. A can finish
  // before B is sent (serialized today). Don't wait for B's request to free A.
  const a = v.hold(420), b = v.hold(500);
  await pick(v, "Medium");
  await a.held();
  await watch(v);
  await pick(v, "Large");
  await check("latest choice on canvas while both answers are held", () => cap(v, "500px"));
  const waiting = await heldFrames(page);
  await a.release();
  await b.held();
  await settle(page);
  await b.release();
  await accepted(page);
  await cap(v, "500px");
  const race = await finish(page);
  wrong(race.frames, f => f.picked === "Large", "A never replaces B");
  const prior = race.frames[waiting - 1]!;
  wrong(race.frames.slice(waiting), f => f.cap !== "420px" && (!prior.mark || f.mark) && (!prior.reset || f.reset),
    "late equal Medium cannot repaint the canvas or clear Large's mark or Reset");
  const large = race.frames.findIndex(f => f.word === "500 px");
  if (large >= 0) wrong(race.frames.slice(large), f => f.word === "500 px", "no stale exact word");
  expect.soft(race.frames.at(-1)).toMatchObject({ picked: "Large", word: "500 px", mark: true, reset: true });
}

const numberField = (style: Locator, side: string) =>
  style.locator(`[data-look-key="box.pad.${side}"] [data-look-input] input[type=number]`);

async function grey(style: Locator) {
  return Promise.all(["left", "right"].map(side => numberField(style, side).evaluateAll((fields: any[]) => {
    const field = fields.find(el => el.checkVisibility() && el.offsetHeight);
    return field && field.value === "" ? field.placeholder : null;
  })));
}

async function typeAcross(v: View, gate: ReturnType<Hold>, field: Locator, want: string[]) {
  const { page, style } = v;
  await gate.held();
  await field.click();
  await settle(page);
  await page.keyboard.type("13");
  await page.keyboard.press("ArrowLeft");
  // Number inputs have no selectionStart. Insert a real digit at 1|3 after
  // the reply, without calling locator.press (which could refocus the input).
  const input = await field.elementHandle();
  if (!input) throw Error("Missing number field");
  await input.evaluate((el: any) => {
    el.addEventListener("blur", () => { el.lostFocus = true; }, { once: true });
  });
  const editing = () => input.evaluate((el: any) => ({
    focused: el.ownerDocument.activeElement === el && !el.lostFocus && el.checkVisibility(), text: el.value,
  }));
  expect(await editing()).toEqual({ focused: true, text: "13" });
  expect(await grey(style)).not.toEqual(want);
  await gate.release();
  await check("both grey hints arrive before blur", async () => {
    await expect.poll(() => grey(style), { timeout: 4_000 }).toEqual(want);
  });
  expect.soft(await editing()).toEqual({ focused: true, text: "13" });
  await page.keyboard.type("2");
  expect.soft(await editing(), "insertion at the preserved caret").toEqual({ focused: true, text: "123" });
  // Leave the field as we found it. A blur can unblock today's deferred read.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await input.evaluate((el: any) => el.blur());
}

// Red today: idlePanel defers the whole read/edit until blur. Green to keep:
// no lost focus, overwritten text or displaced caret in either number field.
async function cursor(v: View) {
  const { style, page, sample } = v;
  const first = style.locator('[data-insp-control="part-card/style/exact-height"] input[type=number]');
  await typeAcross(v, v.opening!, first, ["11", "13"]);
  await ready(style);
  await expect.poll(() => grey(style)).toEqual(["11", "13"]);

  // Change only the synthetic funnel under the open draft. Unchanged placeholders
  // would pass even if Studio discarded this entire answer.
  await theme(sample, { "box.pad.left": 17, "box.pad.right": 19 });
  const edit = v.hold(320);
  await pick(v, "Small");
  await edit.held();
  await settle(page);
  await typeAcross(v, edit, numberField(style, "top"), ["17", "19"]);
  await accepted(page);
  await cap(v, "320px");
}

async function undoOnce(v: View) {
  const button = v.page.locator(undo);
  expect(await button.isEnabled()).toBe(true);
  // The same topbar action lives in the overflow menu on the phone.
  await button.evaluate((el: any) => { el.ownerDocument.activeElement?.blur(); el.click(); });
  await accepted(v.page);
  await ready(v.style);
  expect.soft(await button.isDisabled(), "no extra history step").toBe(true);
  expect.soft(await v.page.locator('[data-studio-topbar] [data-studio-act="redo"]').isEnabled()).toBe(true);
}

async function dragCard(v: View) {
  const { page, frame, sample, opening } = v;
  const grip = frame.locator(`[data-m04-height-handle="${sample.qid}"]`);
  await grip.hover();
  const box = await grip.boundingBox();
  if (!box) throw Error("No bottom-edge grip");
  const scale = await page.locator("#lg-studio-canvas-frame").evaluate((el: any) => el.getBoundingClientRect().width / el.offsetWidth);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const trace = await page.evaluateHandle((part: string) => {
    const w = globalThis as any, heights: number[] = [];
    let id: number;
    function record() {
      const el = w.document.querySelector("#lg-studio-canvas-frame").contentDocument.querySelector(part);
      heights.push(el ? Math.round(el.getBoundingClientRect().height) : 0);
      id = w.requestAnimationFrame(record);
    }
    record();
    return () => { w.cancelAnimationFrame(id); return heights; };
  }, v.part);
  await page.mouse.move(x, y);
  await page.mouse.down();
  let px = 0;
  try {
    for (const delta of [32, 64, 100]) {
      await page.mouse.move(x, y + delta * scale, { steps: 4 });
      await expect.poll(async () => (await drawn(v)).height).toBeGreaterThan(52 + delta - 6);
      if (delta === 32) {
        // The first real read completes while the hand is still on the grip.
        await opening!.release();
        await v.style.locator("select[data-here-role]:enabled").waitFor({ state: "attached" });
      }
      await settle(page);
    }
    const heights = await trace.evaluate(stop => stop());
    expect.soft(heights, "no snap back on any frame").toEqual([...heights].sort((a, b) => a - b));
    px = (await drawn(v)).height;
    expect.soft(Math.abs(px - 152), "100 canvas pixels on the four-pixel grid").toBeLessThanOrEqual(4);
    expect.soft(heights.at(-1)).toBe(px);
  } finally { await page.mouse.up(); }
  return px;
}

// Green today: the grip previews and commits Custom, one Undo of the drag
// restores Medium. Red: the original height can lack Reset. Reset must expose
// Auto, and Undo must still restore Medium directly, without stopping at Custom.
async function dragging(v: View) {
  const { style, page } = v;
  const row = style.locator(heightRow), height = studioControl(row.locator('[data-insp-widget-slot="r6-m04"]'));
  expect(await height.selected()).toEqual(["Medium"]);
  expect(await page.locator(undo).isDisabled()).toBe(true);
  await expect.poll(async () => (await drawn(v)).height).toBe(52);
  const px = await dragCard(v);
  await ready(style);
  await expect.poll(() => height.selected()).toEqual(["Custom"]);
  await expect.poll(async () => (await row.locator("[data-m04-height-note]:visible").innerText()).trim()).toBe(px + " px");
  // Exclude the temporary !important preview installed under the pointer.
  await expect.poll(() => v.frame.locator(v.part).evaluate((el: any) =>
    el.style.getPropertyPriority("min-height") || Math.round(el.getBoundingClientRect().height))).toBe(px);
  await check("Reset on the dragged height exposes Auto", async () => {
    await row.locator(reset).click({ timeout: 4_000 });
    await expect.poll(() => height.selected()).toEqual(["Auto"]);
    await expect.poll(async () => (await drawn(v)).height).toBeLessThan(52);
    expect.soft(await row.locator("[data-m04-height-note]").isVisible()).toBe(false);
    expect.soft(await row.locator(reset).isVisible()).toBe(false);
  });
  await undoOnce(v);
  await expect.poll(() => height.selected(), { timeout: 4_000, message: "one Undo restores Medium" }).toEqual(["Medium"]);
  await expect.poll(async () => (await drawn(v)).height).toBe(52);
}

// Red today: Reset can clear the selection to a blank/Own, then Undo can
// resurrect pending Small. Keep the working Reset press and stale-reply guard.
async function resetBetween(v: View) {
  const { page, row } = v;
  expect(await page.locator(undo).isDisabled()).toBe(true);
  await cap(v, "420px");
  const plan = await pressSmall(v);
  expect.soft((await face(page)).picked).toBe("Small");
  const prior = await heldFrames(page);
  await row.locator(reset).click();
  await settle(page);
  const held = await heldFrames(page);
  await plan.release();
  await accepted(page);
  await cap(v, "500px");
  const { frames } = await finish(page);
  expect.soft(held).toBeGreaterThan(prior);
  wrong(frames.slice(0, prior), f => f.picked === "Small" && f.reset, "Small and a usable Reset while pending");
  wrong(frames.slice(0, held), f => ["Small", ""].includes(f.picked) && ["420 px", "320 px", ""].includes(f.word)
    && ["420px", "320px"].includes(f.cap),
    "no invented Reset answer while held");
  wrong(frames, f => ["Small", "", "Large"].includes(f.picked) && f.height > 0, "no unrelated selection or missing row");
  wrong(frames.slice(held), f => ["", "320 px", "420 px"].includes(f.word) || /^(?:Theme: )?500(?: px)?$/.test(f.word),
    "no third answer during Reset");
  const below = frames.findIndex(f => f.picked === "Large");
  if (below >= 0) wrong(frames.slice(below), f => f.picked === "Large" && !f.mark && !f.reset, "no stale Small after Reset");
  const last = frames.at(-1)!;
  expect.soft(last).toMatchObject({ picked: "Large", mark: false, reset: false, cap: "500px" });
  expect.soft(last.word).toMatch(/^(?:Theme: )?500(?: px)?$/);
  await undoOnce(v);
  await expect.poll(() => face(page), { timeout: 4_000 }).toMatchObject({
    picked: "Medium", word: "420 px", mark: true, reset: true, cap: "420px",
  });
}

// Green today throughout: design alone has no inherited width hint. A real
// change and Reset must preserve the original word, grey and drawing exactly.
async function asToday(v: View) {
  const { page } = v;
  await cap(v, "100%");
  const plan = await pressSmall(v);
  await plan.release();
  await accepted(page);
  await cap(v, "320px");
  const { before, frames } = await finish(page);
  expect(before).toMatchObject({ mark: false, reset: false });
  expect(before.word).toBe("Not set");
  expect(before.grey).not.toBe("");
  expect(frames.at(-1)).toMatchObject({ picked: "Small", word: "320 px", mark: true, reset: true });
  await v.row.locator(reset).click();
  await accepted(page);
  await cap(v, "100%");
  await expect.poll(() => face(page)).toMatchObject({
    picked: before.picked, word: before.word, grey: before.grey, mark: false, reset: false, cap: before.cap,
  });
}

for (const width of [390, 1280]) {
  it.skipIf(!hasSqlite)(`${width}px FLICKER`, () => run(width, equal, flicker), 180_000);
  it.skipIf(!hasSqlite)(`${width}px CURSOR`, async () => {
    await theme(typing, { "box.pad.left": 11, "box.pad.right": 13 });
    await run(width, typing, cursor, true);
  }, 180_000);
  it.skipIf(!hasSqlite)(`${width}px DRAGGING`, () => run(width, drag, dragging, true), 180_000);
  it.skipIf(!hasSqlite)(`${width}px RESET BETWEEN`, () => run(width, different, resetBetween), 180_000);
  it.skipIf(!hasSqlite)(`${width}px AS TODAY`, () => run(width, plain, asToday), 180_000);
}
