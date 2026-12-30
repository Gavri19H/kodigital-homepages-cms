// A fold-out whose title and answer lie directly inside it (made with "Inside the selected group"): the editor's canvas
// draws the title settings as the visitor's page does. The visitor's page is the measure, never a number written here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { holds, next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { onGitHub } from "./github-limits";

const title = (id: string): Obj => text(id, "Title " + id, { role: "heading" });
const answer = (id: string): Obj => text(id, "Answer " + id);
const SHAPES: Record<string, (id: string) => Obj[]> = {
  "title and answer directly inside": id => [title(id + "_t"), { type: "HelperText", question_id: id + "_b", props: { text: `Answer ${id}_b` } }],
  "a picture, then title and answer": id => [{ type: "ImageBlock", question_id: id + "_p", props: { source: "media", logoMediaId: "2026/12/07/ridge.webp", alt: "Ridge" } }, title(id + "_t"), answer(id + "_b")],
  "two items by + Add item": id => [1, 2].map(n => holds("Stack", `${id}_i${n}`, [title(`${id}_t${n}`), answer(`${id}_b${n}`)])),
  "the answer is a text part too": id => [title(id + "_t"), answer(id + "_b")],
};
const SETTINGS: Record<string, Obj> = {
  "Exact title size 29": { title_size_px: 29 },
  "Title size S": { title_size: "small" }, "Title size M": { title_size: "medium" }, "Title size L": { title_size: "large" },
  "Title weight Light": { title_weight: "light" },
};
const shapes = Object.keys(SHAPES), settings = Object.keys(SETTINGS);
const CASES = shapes.flatMap((shape, s) => settings.map((setting, n) => ({ shape, setting, id: `q_f${s}_${n}`, plain: `q_f${s}_plain` })));
const fold = (id: string, shape: string, details?: Obj): Obj =>
  holds("Stack", id, SHAPES[shape]!(id), { dyn: { show_as: { mode: "collapsible" }, ...(details && { display_details: details }) } });

type Words = { words: string; size: string; weight: string };
/** Every text of every fold-out, by the fold-out's id; the id is taken out of the words, so that two fold-outs compare. */
const read = (ids: string[]): Record<string, Words[]> | null => {
  const w = globalThis as any, d = w.document, all: Record<string, Words[]> = {};
  for (const id of ids) {
    const host = d.querySelector(`[data-question-id="${id}"]`) ?? d.querySelector(`[data-lg-dyn-id="${id}"]`);
    if (!host) return null;
    const list: Words[] = [], walk = d.createTreeWalker(host, 4);
    for (let n; (n = walk.nextNode());) {
      const el = n.parentElement, look = w.getComputedStyle(el);
      if (n.data.trim() && !/^(STYLE|SCRIPT)$/.test(el.tagName)) list.push({ words: n.data.trim().replace(id, "").replace("_", ""), size: look.fontSize, weight: look.fontWeight });
    }
    if (list.length < 2) return null;
    all[id] = list;
  }
  return all;
};
const titles = (list: Words[]) => list.filter(x => x.words.startsWith("Title")), answers = (list: Words[]) => list.filter(x => x.words.startsWith("Answer"));

let both: Both;
const sent: string[] = [];
beforeAll(async () => {
  both = await startBoth();
  both.page.on("response", r => { void r.text().then(body => sent.push(body), () => {}); });
}, 60_000);
afterAll(() => both?.stop());

const inCanvas = async (ids: string[]) =>
  await (await (await both.editor.$("#lg-studio-canvas-frame"))?.contentFrame())?.evaluate(read, ids).catch(() => null) ?? null;
/** The canvas paints after it draws: it gets time to reach `want`. What it shows at the end is returned, right or wrong. */
async function canvasAt(want: unknown, ids: string[]) {
  await expect.poll(() => inCanvas(ids), { timeout: onGitHub() ? 20_000 : 5000 }).toEqual(want).catch(() => {});
  return (await inCanvas(ids))!;
}
type Seen = Record<number, { visitor: Record<string, Words[]>; canvas: Record<string, Words[]> }>;
async function look(ids: string[]): Promise<Seen> {
  const seen: Seen = {};
  for (const width of WIDTHS) {
    const visitor = await both.measure("page", width, read, ids);
    await both.measure("canvas", width, read, ids);
    seen[width] = { visitor, canvas: await canvasAt(visitor, ids) };
  }
  return seen;
}
// One screen holds every shape with every setting, so the whole table costs one drawing per place and width.
const ids = [...shapes.map((_, s) => `q_f${s}_plain`), ...CASES.map(c => c.id)];
const screen = (on: boolean) => [...shapes.map((shape, s) => fold(`q_f${s}_plain`, shape)), ...CASES.map(c => fold(c.id, c.shape, on ? SETTINGS[c.setting] : undefined)), next()];
let first: Promise<Seen> | undefined, second: Promise<Seen> | undefined;
const withSettings = () => first ??= both.show(screen(true)).then(() => look(ids));
const takenOut = () => second ??= withSettings().then(() => both.show(screen(false))).then(() => look(ids));

describe("title settings of a fold-out: canvas and visitor's page", () => {
  it.each(CASES)("$shape: $setting", async ({ id, plain }) => {
    const seen = await withSettings();
    for (const width of WIDTHS) {
      const { visitor, canvas } = seen[width]!;
      const before = titles(visitor[plain]!), after = titles(visitor[id]!);
      expect(after.length, "titles on the visitor's page").toBeGreaterThan(0);
      after.forEach((x, i) => expect(x, `${width}: the setting reaches title ${i + 1} on the visitor's page`).not.toEqual(before[i]));
      expect.soft(answers(visitor[id]!), `${width}: the answers on the visitor's page`).toEqual(answers(visitor[plain]!));
      expect.soft(answers(canvas[id]!), `${width}: the answers on the canvas`).toEqual(answers(canvas[plain]!));
      expect.soft(canvas[id], `${width}: canvas as the visitor's page`).toEqual(visitor[id]);
    }
  }, 150_000);

  it.each(shapes.map((shape, s) => ({ shape, s })))("$shape: without a setting, and with it taken out again", async ({ s }) => {
    const seen = await withSettings(), after = await takenOut(), plain = `q_f${s}_plain`;
    for (const width of WIDTHS) {
      expect.soft(seen[width]!.canvas[plain], `${width}: no setting`).toEqual(seen[width]!.visitor[plain]);
      for (const c of CASES.filter(x => x.plain === plain)) for (const place of ["visitor", "canvas"] as const)
        expect.soft(after[width]![place][c.id], `${width}: ${place}, ${c.setting} taken out`).toEqual(seen[width]![place][plain]);
    }
  }, 150_000);

  it("the visitor gets none of the canvas's drawing code", async () => {
    await withSettings();
    expect(sent.some(body => body.includes("data-lg-fold-toggle")), "the visitor's scripts were read").toBe(true);
    expect(sent.filter(body => body.includes("studio-layout-node"))).toEqual([]);
  }, 150_000);

  it("by hand: Exact title size typed, emptied, typed again, saved and opened again", async () => {
    const id = "q_fold", p = both.editor, panel = p.locator(".studio-cell-inspector"), control = '[data-insp-control="part-foldout/style/exact-title-size"]';
    const part = (details?: Obj) => [fold(id, shapes[0]!, details), next()];
    // What the visitor gets with 29 stored is the measure for the canvas before anything is saved by hand.
    await both.show(part({ title_size_px: 29 }));
    const want = await both.measure("page", 1280, read, [id]);
    await both.show(part());
    const plain = await both.measure("page", 1280, read, [id]);
    expect(titles(want[id]!)).not.toEqual(titles(plain[id]!));
    await both.measure("canvas", 1280, read, [id]);
    await p.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
    await panel.locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().evaluate((e: any) => e.click());
    const box = panel.locator(control + " input").first();
    await box.waitFor({ state: "attached" });
    await panel.locator("details:not([open])").evaluateAll((all: any[], sel) => all.forEach(e => { if (e.querySelector(sel)) e.open = true; }), control);
    const type = async (value: string) => { await box.click({ clickCount: 3 }); await p.keyboard.press("Backspace"); if (value) await p.keyboard.type(value); await p.keyboard.press("Tab"); };
    await type("29");
    expect.soft(await canvasAt(want, [id]), "typed").toEqual(want);
    await type("");
    expect.soft(await canvasAt(plain, [id]), "emptied").toEqual(plain);
    await type("29");
    expect.soft(await canvasAt(want, [id]), "typed again").toEqual(want);
    const save = p.locator("#lg-section-save"), all = p.locator("[data-insp-save-all]");
    await expect.poll(() => save.isDisabled()).toBe(false);
    const again = p.waitForEvent("domcontentloaded", { timeout: 15_000 }).catch(() => null);
    const patch = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/" + SEC.a));
    await save.click();
    await Promise.race([patch, all.waitFor().then(() => all.click())]);
    expect((await patch).status()).toBe(200);
    await again;
    const seen = await look([id]);
    expect(seen[1280]!.visitor, "the visitor's page after Save").toEqual(want);
    for (const width of WIDTHS) expect.soft(seen[width]!.canvas, `${width}: opened again`).toEqual(seen[width]!.visitor);
  }, 200_000);
});
