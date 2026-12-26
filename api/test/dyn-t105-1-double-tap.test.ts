// T105: one press moves one screen on, and two quick answers both count. Written from the page alone (tasks/T105-tester.md),
// before any product code was read. A real browser on the real visitor routes; the funnels are made by the admin's own routes.
// Readings: "Text line (name)" is one line of text with the screen's name, which is the section's (required) headline too;
// 'On tap: Go to the next screen' is the button as it comes, nothing stored; "Red" in Then = the visitor stands on Red a good
// second later and never saw another screen. A pair counts only when the browser itself made two trusted clicks about 80 ms
// apart, the first on the first screen's control and the second on the next screen's; otherwise a fresh visit tries again.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { T, WIDTHS, type Visit, after, backToWelcome, cut, middle, once, open, pair, pause, places, plain, same, say, shared, start, stop, toRed, toTea, told, withoutButton } from "./helpers/dyn-t105-visit";

beforeAll(start, 120_000);
afterAll(stop, 60_000);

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
    const one = v.page.keyboard.press(key); await pause(80); await Promise.all([one, v.page.keyboard.press(key)]);
  }), T);
  it("Continue twice on Blue, an answer of Tea under the finger", async () => {
    const all = await places(plain, width), answers = [["Yes", all.Tea![0]], ["No", all["Tea No"]![0]]] as const;
    const under = answers.flatMap(([label, box]) => { const c = box && cut(all.Blue![0]!, box); return c ? [{ label, at: middle(c) }] : []; })[0];
    if (!under) { console.log(`SEEN answer under the finger ${width}: no answer of Tea lies under Blue's Continue: ${say(all)}`); return; }
    await tell(`answer "${under.label}" under the finger`, async (v) => { await toRed(v); await v.walk("Continue", "Blue"); await pause(1100); await v.twice(under.at, under.at); });
  }, T);
});
