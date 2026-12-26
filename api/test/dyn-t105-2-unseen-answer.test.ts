// T105.2: one tap never answers a question nobody saw. After a trusted press on a Continue, a second one within 400 ms and
// 40 px that hits an answer of ANOTHER screen is stopped, as a second Continue is. Blind, from the table alone.
// Readings: "nothing picked" = no choice marked, no input ticked (a hidden one too) and no answer kept by the page;
// "one second later" is counted from the pair. A pair counts only when the browser made two trusted clicks about 80 ms
// apart, the first on Blue's Continue and the second on Tea's Yes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { after, cut, goOn, makeScreens, middle, open, pair, pause, places, plain, same, say, shared, start, stop, T, toRed, toTea, WIDTHS, type Box, type Funnel, type Name, type Visit, type Width } from "./helpers/dyn-t105-visit";

beforeAll(start, 120_000);
afterAll(stop, 60_000);

const toBlue = async (v: Visit) => { await toRed(v); await v.walk("Continue", "Blue"); await pause(1100); };
const CONTINUES = ["1x Blue continue_click", "1x Red continue_click", "1x Welcome continue_click"], WAY = ["Welcome", "Red", "Blue", "Tea"];
const NOTHING = { marks: [], ticked: [], kept: [] };
const blueThenTea = (row: string, width: Width, then?: (v: Visit) => Promise<void>) => pair(row, plain, width, "Blue", "Tea", toBlue, () => same(plain, width, "Blue", "Tea"), then);

describe.each(WIDTHS)("T105.2 at %i", (width) => {
  it("set-up: a Yes that is picked is seen as picked", async () => {
    const v = await open(plain, width);
    try {
      await toTea(v); await v.walk("Yes", "Cake"); await v.walk("Back", "Tea");
      const picked = await v.picked();
      expect(picked, say(picked)).toEqual({ marks: ["Yes"], ticked: [], kept: ['tea="true"'] });
    } finally { await v.ctx.close(); }
  }, T);
  it("row 1: two taps where Blue's Continue and Tea's Yes lie give Tea, nothing picked, no answer recorded, one Continue for Blue", async () => {
    const seen = await blueThenTea("T105.2-1", width);
    expect(seen, say(seen)).toMatchObject({ stands: "Tea", trail: WAY, picked: NOTHING, counted: CONTINUES });
  }, T);
  it("row 2: Yes one second after that gives Cake and one Yes for Tea", async () => {
    const seen = await blueThenTea("T105.2-2", width, async (v) => v.tap(await shared(plain, width, "Blue", "Tea")));
    expect(seen, say(seen)).toMatchObject({ stands: "Cake", trail: [...WAY, "Cake"], picked: { kept: ['tea="true"'] }, counted: ["1x Blue continue_click", "1x Red continue_click", "1x Tea answer_click true", "1x Welcome continue_click"] });
  }, T);
  it("row 3: a reload after that leaves Tea, nothing picked", async () => {
    const seen = await blueThenTea("T105.2-3", width, async (v) => { await v.page.reload(); await v.until("Tea").catch(() => {}); });
    expect(seen, say(seen)).toMatchObject({ stands: "Tea", trail: ["Tea"], picked: NOTHING });
    expect(seen.counted.filter((l) => l.includes("Tea")), say(seen)).toEqual([]);
  }, T);
  it("row 4: Yes twice, Tea then Cake, still gives End and one Yes for each", async () => {
    const seen = await pair("T105.2-4", plain, width, "Tea", "Cake", async (v) => { await toTea(v); await pause(1100); }, () => same(plain, width, "Tea", "Cake"));
    expect(seen.stands, say(seen)).toBe("End");
    expect(seen.counted.filter((l) => l.includes("answer_click")), say(seen)).toEqual(["1x Cake answer_click true", "1x Tea answer_click true"]);
  }, T);
});

/* ---------- outside the table: what happens, no demand ---------- */

const choices = ["Oak", "Elm", "Ash"].map((label) => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }));
const question = (type: string, key: string, answer_type: string, more: object = {}) => ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required: true, props: { label: key + "?", auto_advance: false }, ...more });
const ASKS: Array<[Name, object]> = [["Single", question("ButtonAnswerGroup", "single", "enum", { choices })], ["Many", question("MultiChoiceCardGroup", "many", "array", { choices })], ["Box", question("FreeTextQuestion", "box", "string")]];
const made: Partial<Record<Name, Promise<Funnel>>> = {};

describe.each(WIDTHS)("T105.2 seen beside the table at %i", (width) => {
  it.each(ASKS)("Continue twice on Welcome, with %s under the finger", async (name, part) => {
    const funnel = await (made[name] ??= makeScreens("t105-" + name.toLowerCase(), [{ name: "Welcome", parts: [goOn] }, { name, parts: [part, goOn] }, { name: "End", parts: [goOn] }]));
    const v = await open(funnel, width);
    let spot;
    try {
      const go = await v.box("Continue");
      await v.walk("Continue", name); await pause(500);
      const all = await v.page.evaluate(`[...document.querySelectorAll("[data-lg-choice],input:not([type=hidden]),textarea")].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect()).map(r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }))`) as Box[];
      spot = all.map((b) => cut(go, b)).find((b) => b !== null);
      if (!spot) { console.log(`SEEN ${name} ${width}: nothing of it lies under Welcome's Continue: ${say(all)}`); return; }
    } finally { await v.ctx.close(); }
    const w = await open(funnel, width);
    try {
      await w.twice(middle(spot), middle(spot));
      const now = await after(w);
      await w.picture(`beside-${name}`);
      const focus = await w.page.evaluate("document.activeElement.tagName + ' ' + (document.activeElement.type || '')");
      console.log(`SEEN ${name} ${width}: ${say({ ...now, focus, counted: await w.count() })}`);
    } finally { await w.ctx.close(); }
  }, T);
  it("three quick taps on one spot: Welcome, Red, Blue", async () => {
    await places(plain, width);
    const at = await shared(plain, width, "Welcome", "Red"), v = await open(plain, width);
    try {
      const taps = [];
      for (let i = 0; i < 3; i++) { taps.push(v.tap(at)); await pause(80); }
      await Promise.all(taps);
      const now = await after(v);
      await v.picture("beside-three");
      console.log(`SEEN three taps ${width}: ${say({ ...now, counted: await v.count() })}`);
    } finally { await v.ctx.close(); }
  }, T);
});
