// C1 · Lost work (S0-0075): a headline that counts up stopped counting after any save. "Count up from", its time and "Several numbers" are kept
// in the part's own field, which is also the switch; the save moved them into the look and took the emptied field, and so the switch, away.
// Now they stay in the field. Values an earlier save moved come back at the next one. A switch that is missing stays off.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const TITLE = "Save 120 dollars and 45 minutes", EDITOR = "https://editor.invalid/admin/leadgen", VISITOR = "https://visitor.example/lg";
const VALUES = { from: 40, seconds: 3, in_turn: true };
const MOVED = { "motion.count.from": 40, "motion.count.duration_ms": 3000, "motion.count.in_turn": true };
/** What the save of a theme asks for. */
const THEME = { name: "Counts", roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
const head = (dyn?: Obj, look?: Obj, id = "q_head"): Obj => ({ type: "QuestionHeadline", question_id: id, props: { text: TITLE, ...(dyn && { dyn }) }, ...(look && { look: { headline: look } }) });

let both: Both;
beforeAll(async () => { both = await startBoth(); await both.page.addInitScript(watch); }, 120_000);
afterAll(async () => { await both?.stop(); });

const raw = () => (both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json as string;
const parts = () => JSON.parse(raw()).components as Obj[];
/** Straight into the record: what an earlier version of the save left there. */
const put = (...components: Obj[]) => both.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [...components, next()] }), SEC.a);
const looks = (theme?: Obj) => both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", ...(theme && { looks: { headline: theme } }) }), FUNNEL);
const send = async (content: unknown) => {
  const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: content });
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
};
/** Another setting of the headline, changed by a save of the whole screen. */
const otherSetting = () => { const content = JSON.parse(raw()); content.components[0].props.text = TITLE + "!"; return send(content); };

describe("the record", () => {
  it.each([["all three", VALUES], ["from alone", { from: 40 }], ["the time alone", { seconds: 3 }], ["one after another alone", { in_turn: true }], ["nothing chosen", {}]])("stays as it was: %s", async (_name, count_up) => {
    put(head());
    await send({ components: [head({ count_up }), next()] });
    expect(parts()[0]).toEqual(head({ count_up }));
    await otherSetting();
    expect(parts()[0]!.props.dyn).toEqual({ count_up });
    expect(parts()[0]!.look).toBeUndefined();
  });
  it("values an earlier save moved come back, beside the look's other values", async () => {
    put(head({ count_up: {} }, { ...MOVED, "text.weight": 500 }));
    await otherSetting();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: VALUES });
    expect(parts()[0]!.look).toEqual({ headline: { "text.weight": 500 } });
  });
  it("a value typed in the same save wins over the one that was moved", async () => {
    put(head({ count_up: {} }, MOVED));
    await send({ components: [head({ count_up: { from: 7 } }, MOVED), next()] });
    expect(parts()[0]).toEqual(head({ count_up: { ...VALUES, from: 7 } }));
  });
  it("without the switch nothing is switched on, and the values wait in the look", async () => {
    put(head(undefined, MOVED));
    await otherSetting();
    expect(parts()[0]!.props.dyn).toBeUndefined();
    expect(parts()[0]!.look).toEqual({ headline: MOVED });
    const shown = await call(both.db, "GET", `/api/admin/leadgen/sections/${SEC.a}?look_view=1`);
    expect((shown.json as Obj).content_json.components[0].props.dyn?.count_up, "the editor shows it off").toBeUndefined();
    // A person switches it on again: the values are there.
    const content = JSON.parse(raw());
    content.components[0].props.dyn = { count_up: {} };
    await send(content);
    expect(parts()[0]!.props.dyn).toEqual({ count_up: VALUES });
  });
  it.each([["count up from", { "motion.count.from": 9 }, { from: 9 }], ["count up from, emptied", { "motion.count.from": null }, {}]])("the Looks panel, %s: the switch stays on", async (_name, changes, count_up) => {
    put(head({ count_up: { from: 40 } }));
    const plan = planLookSave({ scope: "part", targetId: SEC.a, rows: MAP_ROWS, role: "headline", changes, current: { section: { content_json: JSON.parse(raw()) }, nodePath: [0] } } as never);
    await send((JSON.parse(JSON.stringify(lookSaveRequests(plan)[0]!.body)) as Obj).content_json);
    expect(parts()[0]).toEqual(head({ count_up }));
  });
  it("a headline that never counted is stored to the letter as it was sent, also beside one that does", async () => {
    const plain = head(undefined, { "text.weight": 500 }, "q_plain"), sent = { components: [head({ count_up: VALUES }), plain, next()] };
    put(head(), plain);
    await send(sent);
    expect(raw()).toBe(JSON.stringify(sent));
  });
});

/** Every text the title shows, from the first frame on. */
const watch = () => {
  const w = globalThis as any, seen = w.__counts = [] as [number, string][];
  const read = () => {
    const el = w.document.querySelector('[data-question-id="q_head"]'), now = el && (el.querySelector("h1,h2,h3") ?? el).textContent.trim();
    if (now && el.dataset.lgCountup && seen.at(-1)?.[1] !== now) seen.push([w.performance.now(), now]);
    w.requestAnimationFrame(read);
  };
  w.requestAnimationFrame(read);
};
/** The visitor's page: the numbers the title went through, and how long it took. */
async function visit(width: number) {
  const { page } = both;
  await page.setViewportSize({ width, height: 844 });
  await page.goto("about:blank");
  await page.goto(VISITOR);
  await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  const attribute = () => page.locator('[data-question-id="q_head"]').first().getAttribute("data-lg-countup");
  if (await page.evaluate(() => (globalThis as any).document.querySelector("#lg-config").textContent.includes('"count_up"'))) await expect.poll(attribute, { timeout: 20_000 }).toBe("done");
  const list = await page.evaluate(() => (globalThis as any).__counts as [number, string][]);
  const numbers = list.map(([, words]) => (words.match(/\d+/g) ?? []).map(Number));
  return { first: numbers[0]?.[0], last: list.at(-1)?.[1], seconds: list.length ? (list.at(-1)![0] - list[0]![0]) / 1000 : 0,
    together: numbers.some(n => n.length > 1 && n[0]! < 120) }; // one after another: the second number's words come when the first is done
}
async function counted(from: number, seconds: number) {
  for (const width of WIDTHS) {
    const seen = await visit(width);
    expect(seen.first, `${width}: the first number`).toBe(from);
    expect(seen.last, `${width}: it ends on the title`).toMatch(/^Save 120 dollars and 45 minutes/);
    expect(Math.abs(seen.seconds - seconds), `${width}: it took ${seen.seconds} s`).toBeLessThan(0.3);
    expect(seen.together, `${width}: one after another`).toBe(false);
  }
}

const A = "part-headline/animation/", box = (id: string) => both.editor.locator(`[data-insp-control="${id}"]`).first();
async function open(width: number) {
  const { editor } = both;
  await editor.setViewportSize({ width, height: 1000 });
  await editor.goto("about:blank");
  await editor.goto(`${EDITOR}/sections/${SEC.a}/edit?quote_id=61`);
  await editor.locator("#lg-studio-canvas-frame").waitFor({ state: "attached" });
  // Pressed by script: on a narrow window Layers stands behind its own tab.
  await expect.poll(async () => {
    await editor.locator('[data-outline-qid="q_head"] [data-outline-row]').first().evaluate((e: any) => e.click());
    return editor.locator('[data-insp-entry="part-headline"]:not([hidden])').count();
  }, { timeout: 10_000 }).toBeGreaterThan(0);
}
const press = (id: string, option: string) => box(id).locator(`[data-insp-option="${option}"]`).first().evaluate((e: any) => e.click());
const type = (id: string, value: string) => box(id).locator("input").first().evaluate((el: any, v) => {
  el.value = v;
  for (const name of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(name, { bubbles: true }));
}, value);
const toggle = (on: boolean) => box(A + "count-up-when-shown").locator("input").first().evaluate((el: any, v) => { if (el.checked !== v) el.click(); }, on);
const shown = async () => ({ on: await box(A + "count-up-when-shown").locator("input").first().isChecked(), from: await box(A + "count-up-from").locator("input").first().inputValue(),
  seconds: await box(A + "count-up-time").locator("input").first().inputValue(),
  several: await box(A + "several-numbers").locator('[aria-pressed="true"]').first().getAttribute("data-insp-option") });
async function save() {
  // The editor loads itself again after a save.
  const { editor } = both, sent = editor.waitForResponse(r => r.request().method() === "PATCH"), loaded = editor.waitForEvent("load"), all = editor.locator("[data-insp-save-all]:visible");
  for (const wait of [sent, loaded]) wait.catch(() => {});
  await editor.locator("#lg-section-save").first().evaluate((e: any) => e.click());
  await Promise.race([sent, all.waitFor().then(() => all.click())]).catch(() => {});
  const res = await sent;
  expect(res.status(), (await res.text().catch(() => "")).slice(0, 300)).toBe(200);
  await loaded;
}
const ON = { on: true, from: "40", seconds: "3", several: "Count one after another" };

describe.each(WIDTHS)("pressed in the editor at %i", width => {
  it("switched on and set, saved, loaded, saved again with another setting changed: it counts on the page each time", async () => {
    looks();
    put(head());
    await open(width);
    await toggle(true);
    await type(A + "count-up-from", "40");
    await type(A + "count-up-time", "3");
    await press(A + "several-numbers", "Count one after another");
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: VALUES });
    await counted(40, 3);
    await open(width);
    expect(await shown()).toEqual(ON);
    await press("part-headline/style/weight", "Regular");
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: VALUES });
    expect(parts()[0]!.look).toEqual({ headline: { "text.weight": 400 } });
    await counted(40, 3);
    await open(width);
    expect(await shown()).toEqual(ON);
  }, 180_000);

  it("one after another taken back and the start number emptied: the rest stays, and it still counts; switched off, it does not", async () => {
    looks();
    put(head({ count_up: VALUES, motion: { delay_s: 0.2, start: "delay" } }, { "text.weight": 700 }));
    await open(width);
    await type(A + "count-up-from", "");
    await press(A + "several-numbers", "Count together");
    await save();
    expect(parts()[0]!.props.dyn.count_up).toEqual({ seconds: 3, in_turn: false });
    expect(parts()[0]!.look.headline["text.weight"]).toBe(700);
    const seen = await visit(1280);
    expect([seen.first, seen.together]).toEqual([0, true]);
    await open(width);
    await toggle(false);
    await save();
    expect(parts()[0]!.props.dyn?.count_up).toBeUndefined();
    expect(JSON.stringify(parts()[0]!.look)).not.toContain("motion.count");
    expect((await visit(1280)).seconds).toBe(0);
  }, 180_000);

  it("values that were moved are shown, and are back in place after the next save", async () => {
    looks();
    put(head({ count_up: {} }, MOVED));
    await open(width);
    expect(await shown()).toEqual(ON);
    await press("part-headline/style/weight", "Regular");
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: VALUES });
    expect(parts()[0]!.look).toEqual({ headline: { "text.weight": 400 } });
    await counted(40, 3);
  }, 180_000);

  it("a headline whose switch is missing is shown off, stays off, and does not count", async () => {
    looks();
    put(head(undefined, MOVED));
    await open(width);
    expect((await shown()).on).toBe(false);
    await press("part-headline/style/weight", "Regular");
    await save();
    expect(parts()[0]!.props.dyn?.count_up).toBeUndefined();
    expect(parts()[0]!.look).toEqual({ headline: { ...MOVED, "text.weight": 400 } });
    for (const at of WIDTHS) expect((await visit(at)).seconds).toBe(0);
  }, 180_000);

  it.each([
    ["nothing more pressed: they come back", async () => {}, VALUES],
    ["the usual values typed and pressed: those are stored", async () => { await type(A + "count-up-from", "0"); await type(A + "count-up-time", "1.5"); await press(A + "several-numbers", "Count together"); }, { from: 0, seconds: 1.5, in_turn: false }],
    ["both boxes emptied: the usual values", async () => { await type(A + "count-up-from", ""); await type(A + "count-up-time", ""); }, { from: 0, seconds: 1.5, in_turn: true }],
  ])("the switch is missing: the boxes show the values that wait; switched on, %s", async (_name, change, count_up) => {
    looks();
    put(head(undefined, MOVED));
    await open(width);
    expect(await shown()).toEqual({ ...ON, on: false });
    await toggle(true);
    await change();
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up });
    expect(parts()[0]!.look).toBeUndefined();
    await open(width);
    expect(await shown()).toEqual({ on: true, from: String(count_up.from), seconds: String(count_up.seconds), several: count_up.in_turn ? ON.several : "Count together" });
  }, 180_000);

  it("the funnel's own values: a counting headline without its own takes them, its own win, and a save copies nothing", async () => {
    looks({ "motion.count.from": 30, "motion.count.duration_ms": 2000, "motion.count.in_turn": true });
    put(head({ count_up: {} }));
    await counted(30, 2);
    await open(width);
    await press("part-headline/style/weight", "Regular");
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: {} });
    expect(parts()[0]!.look).toEqual({ headline: { "text.weight": 400 } });
    await counted(30, 2);
    put(head({ count_up: { from: 40 } }));
    await otherSetting();
    await counted(40, 2);
    looks();
  }, 180_000);

  it("a saved theme's values: the same", async () => {
    const id = await both.theme({ ...THEME, name: "Counts " + width, looks: { headline: { "motion.count.from": 30, "motion.count.duration_ms": 2000, "motion.count.in_turn": true } } });
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", theme_id: id }), FUNNEL);
    put(head({ count_up: { from: 40 } }));
    await open(width);
    await press("part-headline/style/weight", "Regular");
    await save();
    expect(parts()[0]!.props.dyn).toEqual({ count_up: { from: 40 } });
    await counted(40, 2);
    looks();
  }, 180_000);
});
