// T455.3-13: Play in the editor follows the answer into the funnel it opens, screen by screen as the visitor's page does, and as
// ▶ Preview draws the same screens. Wanted values come from the order and from the visitor's own walk, never from Play.
import { afterAll, beforeAll, describe, it } from "vitest";
import { judge } from "./helpers/cms-design";
import { CASE, NOTHING, checks, closePreview, developerPlay, editSection, editor, go, looks, marks, noErrors, openStage, openTiming, pickFunnel, playing, pressPlay, previewStands, rests, shot, status, step, twoFunnels, visitor, walk,
  type Checks, type Obj, type Shot, type Stage, type World } from "./helpers/dyn-t455-e";

const LIMIT = 220_000, WIDTHS = [390, 1280] as const;
let s: Stage;
const worlds: Partial<Record<"newer" | "older", World>> = {};
beforeAll(async () => {
  s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  worlds.newer = await twoFunnels(s, "newer"); worlds.older = await twoFunnels(s, "older");
}, LIMIT);
afterAll(async () => { await s?.close(); });

const names = (shots: Shot[]) => shots.map(x => x.screen);
function same(c: Checks, where: string, saw: Shot[], page: Shot[]) {
  const both = saw.map((x, i) => looks(x, page[i]!));
  c.is(`${where}: look on every screen as on the visitor's page`, both.map(x => x[0]), both.map(x => x[1]));
  for (const key of ["words", "picked", "progress", "back"] as const) c.is(`${where}: ${key} on every screen as on the visitor's page`, saw.map(x => x[key]), page.map(x => x[key]));
}
// The first walk is the plain one; the second goes back, takes the other answer, and changes the answer twice, once without leaving the screen.
const PLAIN = ["Switch", "on"], CAME = ["GOAL", "B1", "B2"];
const LONG = ["Stay", "on", "back", "back", "Stay>Switch", "on", "back", "back", "Stay", "back", "Stay>Switch>Stay>Switch", "back", "on"];
const LONG_CAME = ["GOAL", "A1", "A2", "A1", "GOAL", "B1", "B2", "B1", "GOAL", "A1", "GOAL", "B1", "GOAL", "B1"];
// The answer changed twice before Continue, in a visit of its own: also where Back can't lead to the question.
// One visitor keeps one version: over Back and Continue, and when the answer is changed away and back, so that the server is asked anew.
const KEEPS = ["Switch", "back", "on", "on", "back", "back", "Stay", "back", "Switch"], kept = (first: string) => ["GOAL", first, "GOAL", first, "B2", first, "GOAL", "A1", "GOAL", first];
const TWICE = ["Stay>Switch>Stay>Switch", "on"];

describe("T455.3-13 Play follows the answer", () => {
  for (const width of WIDTHS) for (const engine of ["newer", "older"] as const) it(`${CASE} the same walk in Play, Preview and page, ${engine} engine ${width}`, async () => {
    const c = checks(width), w = worlds[engine]!;
    const v = await visitor(s, w.slug, width), plain = await walk(v, PLAIN);
    const v2 = await visitor(s, w.slug, width), long = await walk(v2, LONG);
    c.is("page: the answer opens Funnel B", names(plain), CAME);
    const v3 = await visitor(s, w.slug, width), twice = await walk(v3, TWICE);
    c.is("page: changed twice before Continue", names(twice), CAME);
    // The page is the measure. The older engine's page may have no Back on B's first screen: then Play must have none either.
    if (engine === "newer") c.is("page: other answer, Back, changed twice", names(long), LONG_CAME);
    else {
      c.is("page: other answer, Back to the question, then the answer that opens B", names(long).slice(0, 6), LONG_CAME.slice(0, 6));
      c.note("page: the whole long walk", names(long));
      if (names(long).includes("no Back on B1")) c.notHere("older engine: the visitor's page has no Back on B's first screen, so Back from B to the question can't be walked; Play is held against that");
    }
    c.is("page: the visitor's visit is heard by the same meter", v.sent.length > 0, true);
    await v.context().close(); await v2.context().close(); await v3.context().close();
    // Preview with Funnel B picked draws B's own frame: its measure is a visit that BEGINS in B (as for Play from B1, below).
    const wb = await twoFunnels(s, engine);
    await s.send("PUT", `/quotes/${wb.quote}/default-funnel`, { funnel_id: wb.B.funnel });
    const v4 = await visitor(s, wb.slug, width), begunInB = await walk(v4, ["Stay"]);
    await v4.context().close();
    c.note("page: a visit begun in B, its screens and B1's ground; B1's ground in a visit begun in A", [names(begunInB), begunInB[1]!.look.page, plain[1]!.look.page]);
    const p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      let start: () => Promise<Awaited<ReturnType<typeof playing>>>;
      try { await openTiming(p, w, w.goal, width); start = () => pressPlay(p); }
      catch (e) {
        c.is("the editor's Timing view opens with its Play", String(e).split("\n")[0], "open");
        start = async () => (await developerPlay(p, w.goal, w.quote, w.A.funnel, width)).frame;
      }
      const left = marks(s, p);
      const first = await walk(await start(), PLAIN);
      c.is("Play: the answer opens Funnel B", names(first), CAME);
      same(c, "Play, plain walk", first, plain);
      const second = await walk(await start(), LONG);
      c.is("Play: other answer, Back, changed twice", names(second), names(long));
      same(c, "Play, long walk", second, long);
      const third = await walk(await start(), TWICE);
      c.is("Play: changed twice before Continue", names(third), names(twice));
      same(c, "Play, changed twice", third, twice);
      await p.waitForTimeout(1500);
      c.is("Play stores and sends nothing: no lead, no visitor event, no partner request", left(), NOTHING);
      noErrors(c, "Play: no page error", p.said);
      // ▶ Preview shows the open screen alone. Each screen of the walk is held against the page; a press there leaves it standing.
      for (const [name, section, funnel, page, look] of [["GOAL", w.goal, w.A.funnel, plain[0]!, plain[0]!], ["A1", w.screens.A1!, w.A.funnel, long[1]!, long[1]!], ["B1", w.screens.B1!, w.B.funnel, plain[1]!, begunInB[1]!]] as const) {
        await go(p, editSection(section, w.quote)); await pickFunnel(p, funnel);
        const f = await previewStands(p, width, funnel), seen = await rests(f);
        c.is(`Preview of ${name}: words`, seen.words, page.words);
        c.is(`Preview of ${name}: look`, ...looks(seen, look));
        if (name === "GOAL") {
          const next = await step(f, "Switch");
          c.is("Preview of GOAL: the answer never opens a screen of Funnel A", /A\d/.test(next.screen), false);
          if (!/^B1$/.test(next.screen)) c.notHere(`Preview draws the open screen alone; after Switch and Continue it shows "${next.screen}"`);
        }
        await closePreview(p);
      }
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);

  for (const width of WIDTHS) it(`${CASE} Funnel B with an A/B version ${width}`, async () => {
    const c = checks(width), w = await twoFunnels(s, "newer");
    const made = await s.send("POST", `/variants/${w.B.variant}/fork`, { arm: { share_bp: 5000, start: true } }), second = String(made.public_id ?? made.variant?.public_id);
    await s.pages(second, [w.screens.B3!, w.screens.B2!]);
    const arms = s.db.prepare("SELECT status, traffic_allocation_bp AS share FROM leadgen_funnel_variants WHERE public_id IN (?, ?)").all(w.B.variant, second) as Obj[];
    c.is("Funnel B runs two versions, half each", arms.map(r => [r.status, r.share]), [["active", 5000], ["active", 5000]]);
    const labels = s.db.prepare("SELECT public_id, variant_label FROM leadgen_funnel_variants WHERE public_id IN (?, ?)").all(w.B.variant, second) as Obj[];
    const v = await visitor(s, w.slug, width), page = await walk(v, KEEPS);
    c.is("page: a version of Funnel B", /^(B1|B3)$/.test(page[1]!.screen), true);
    c.is("page: one version within one visit", names(page), kept(page[1]!.screen));
    await v.context().close();
    const p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      await openTiming(p, w, w.goal, width);
      const left = marks(s, p), came: string[] = [];
      for (let i = 0; i < 3; i++) {
        const run = names(await walk(await pressPlay(p), KEEPS)), first = run[1]!;
        came.push(first);
        c.is(`Play ${i + 1}: a version of Funnel B, not Funnel A`, /^(B1|B3)$/.test(first), true);
        c.is(`Play ${i + 1}: one version within one Play, over Back, Continue and a changed answer`, run, kept(first));
      }
      const label = labels.find(r => r.public_id === (came[0] === "B3" ? second : w.B.variant))?.variant_label;
      const said = await p.locator("[data-timing-bar]").innerText().catch(() => "");
      // The contract names no version for a funnel that isn't picked: what Play takes and what the bar says is written down.
      c.note("which version Play shows, and the words of its bar", { came, label, bar: said.replace(/\s+/g, " "), status: await status(p) });
      c.is("Play stores and sends nothing", left(), NOTHING);
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);

  for (const width of WIDTHS) it(`${CASE} Play started in the middle ${width}`, async () => {
    const c = checks(width), w = worlds.newer!;
    const v = await visitor(s, w.slug, width), a = await walk(v, ["Stay", "on"]);
    await v.context().close();
    // Play begun in B stands in B's own frame: its measure is a visit that BEGINS in B, where B is the funnel the quote opens with.
    const w2 = await twoFunnels(s, "newer");
    await s.send("PUT", `/quotes/${w2.quote}/default-funnel`, { funnel_id: w2.B.funnel });
    const v2 = await visitor(s, w2.slug, width), b = await walk(v2, ["Stay", "on"]);
    await v2.context().close();
    c.is("page: a visit that begins in Funnel B", names(b), CAME);
    c.is("set-up: the two funnels' grounds differ, so a Play in the other one's look is seen", a[1]!.look.page !== b[1]!.look.page, true);
    c.note("page: the ground of a visit begun in A and of one begun in B", [a[1]!.look.page, b[1]!.look.page]);
    const p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      for (const [from, funnel, page] of [["A1", w.A.funnel, a], ["B1", w.B.funnel, b]] as const) {
        await openTiming(p, w, w.screens[from]!, width, funnel);
        const left = marks(s, p), saw = await walk(await pressPlay(p), ["on"]);
        c.is(`Play from ${from}: goes on in its own funnel`, names(saw), names(page.slice(1)));
        c.is(`Play from ${from}: words`, saw.map(x => x.words), page.slice(1).map(x => x.words));
        const both = saw.map((x, i) => looks(x, page[i + 1]!));
        c.is(`Play from ${from}: look`, both.map(x => x[0]), both.map(x => x[1]));
        c.is(`Play from ${from}: stores and sends nothing`, left(), NOTHING);
      }
      // From the developer page: started on a screen in the middle, "from the start" still follows the answer.
      const d = await developerPlay(p, w.screens.A1!, w.quote, w.A.funnel, width);
      d.stop();
      await p.locator("[data-play-start]").first().evaluate((e: any) => e.click());
      await p.waitForTimeout(1500);
      c.is("Play from the start, opened on A1", names(await walk(await playing(p), PLAIN)), CAME);
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);

  for (const width of WIDTHS) it(`${CASE} an unsaved change while playing ${width}`, async () => {
    const c = checks(width), w = await twoFunnels(s, "newer"), OLD = "SCREEN GOAL of the start", NEW = "SCREEN GOAL changed, not saved";
    const p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      await openTiming(p, w, w.goal, width);
      const left = marks(s, p);
      c.is("Play before the change", (await walk(await pressPlay(p), ["Switch"])).map(x => x.screen), ["GOAL", "B1"]);
      await p.locator("[data-timing-close]").first().evaluate((e: any) => e.click());
      await p.locator('[data-outline-qid="h_goal"] [data-outline-row]').first().evaluate((e: any) => e.click());
      await p.waitForTimeout(600);
      const changed = await p.evaluate(({ was, now }) => {
        const g = globalThis as any, e = [...g.document.querySelectorAll(".studio-cell-inspector :is(input,textarea,[contenteditable=true],[contenteditable=''])")].find((x: any) => (x.value ?? x.innerText)?.trim() === was) as any;
        if (!e) return "no box with the words";
        e.focus();
        if (e.isContentEditable) { g.getSelection().selectAllChildren(e); g.document.execCommand("insertText", false, now); }
        else { Object.getOwnPropertyDescriptor(e.constructor.prototype, "value")!.set!.call(e, now); e.dispatchEvent(new g.Event("input", { bubbles: true })); e.dispatchEvent(new g.Event("change", { bubbles: true })); }
        e.blur(); return "changed";
      }, { was: OLD, now: NEW });
      c.is("the words are changed in the panel", changed, "changed");
      await p.waitForTimeout(900);
      const still = await p.locator(".studio-play-surface iframe").count() ? await playing(p).then(shot).then(x => x.words, () => "") : "closed";
      c.is("Play doesn't go on with the old words", still.includes(OLD), false);
      c.note("Play after a change while it runs", still);
      // The Timing view again, without a reload: the change is still only in this window.
      await p.locator("[data-outline-current-section]").first().evaluate((e: any) => e.click());
      await p.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').first().evaluate((e: any) => e.click());
      await p.locator("[data-timing-open]").first().evaluate((e: any) => e.click());
      const saw = await walk(await pressPlay(p), ["Switch", "on", "back", "back", "Stay"]);
      c.is("Play with the unsaved change: the same way", names(saw), ["GOAL", "B1", "B2", "B1", "GOAL", "A1"]);
      c.is("Play shows the unsaved words", [saw[0]!.words.includes(NEW), saw[4]!.words.includes(NEW)], [true, true]);
      c.is("nothing is saved or sent by playing", left(), NOTHING);
      const v = await visitor(s, w.slug, width);
      c.is("the visitor still sees the saved words", (await rests(v)).words.includes(OLD), true);
      await v.context().close();
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);

  for (const width of WIDTHS) it(`${CASE} Play's own bar keeps the design rules ${width}`, async () => {
    const c = checks(width), w = worlds.newer!, p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      await openTiming(p, w, w.goal, width);
      const look = async () => (await judge(p, { root: "[data-timing-bar]", content: "[data-timing-name]" })).map(f => `${f.rule}: ${f.says}`.slice(0, 200));
      c.is("the bar before Play", await look(), []);
      await step(await pressPlay(p), "Switch");
      c.is("the bar while Funnel B plays", await look(), []);
      c.is("no sideways scrolling", await p.evaluate(() => (globalThis as any).document.documentElement.scrollWidth <= (globalThis as any).innerWidth), true);
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);

  for (const width of WIDTHS) it(`${CASE} the older editor opens as before ${width}`, async () => {
    const c = checks(width), w = worlds.older!, p = await editor(s, width);
    p.setDefaultTimeout(10_000);
    try {
      const left = marks(s, p), res = await p.goto(editSection(w.goal, w.quote) + "&inspector=1");
      await p.waitForLoadState("load"); await p.waitForTimeout(2500);
      c.is("it answers", res?.status(), 200);
      c.is("Save stands", await p.locator("#lg-section-save").count(), 1);
      c.is("the screen is drawn", (await Promise.all(p.frames().map(f => f.evaluate(() => (globalThis as any).document.body?.innerText ?? "").catch(() => "")))).some(t => t.includes("SCREEN GOAL")), true);
      c.is("no Play of the newer editor in it", await p.locator("[data-play-screen],[data-play-controls],[data-timing-play]").count(), 0);
      noErrors(c, "no page error", p.said);
      c.is("opening stores and sends nothing", left(), NOTHING);
    } finally { await p.context().close(); }
    c.done();
  }, LIMIT);
});
