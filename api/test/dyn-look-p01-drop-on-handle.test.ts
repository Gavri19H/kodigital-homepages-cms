// S0's order of 25 December (REQUESTS 4502): a part let go on a resize handle of the chosen part lands beside the part under the handle, not
// at the end of the screen; let go on the blank canvas it still goes to the end. The real editor, a real mouse.
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { part } from "./helpers/dyn-look-p05-draw";

const LONG = "Tell us the best address for your plan and we will send it there today";
const FIRST = "First words", SECOND = "Second words";
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const devices = [["mobile", 390], ["desktop", 1280]] as const;

describe("a part let go on a mark of the selection", () => {
  let editor: Editor, card: string, choice: string;
  const one = text(1, FIRST), two = text(2, SECOND);
  const first = one.question_id, second = two.question_id;
  const screens: Record<string, Obj> = {};
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.setDefaultTimeout(60_000);
    // T118 places the grip centres 4px OUTSIDE the part. A tall answer
    // group has live grips on both edges. Its card's padding gives both
    // grips a real drop target even at their centres.
    const answers = part("part-choice", 4) as Obj;
    answers.design_overrides = { columns: 1, size: { height: "large" } };
    card = editor.part("part-card").question_id;
    choice = answers.question_id;
    const target = { type: "CardPanel", question_id: card, props: { padding: "m" }, children: [answers] };
    // Keep the original Email screen for the two blank-canvas drops.
    for (const entry of ["part-card", "part-email"]) {
      const row = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[entry]!) as Obj;
      const content = JSON.parse(row.content_json);
      const [headline, original] = content.components;
      screens[entry] = { ...content, components: [headline, entry === "part-card" ? target : original, one, two, text(3, LONG)] };
    }
  }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  async function open(device: string, window: number, entry: "part-card" | "part-email"): Promise<Frame> {
    editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(screens[entry]), editor.ids.sections[entry]!);
    await editor.open(entry, window);
    await editor.page.locator(`[data-canvas-viewport="${device}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    await expect.poll(() => frame.evaluate(words => (globalThis as any).document.body?.textContent.includes(words), LONG)
      .catch(() => false), { timeout: 60_000 }).toBe(true);
    await editor.page.waitForTimeout(1500); // the editor draws again after the button
    return frame;
  }
  const canvas = () => editor.page.locator("#lg-studio-canvas-frame").evaluate((el: any) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, scale: r.width / el.offsetWidth }; });
  /** Where something in the canvas is on the operator's screen; it is brought into view first. */
  async function at(frame: Frame, selector: string) {
    await frame.locator(selector).first().evaluate((el: any) => el.scrollIntoView({ block: "center" }));
    const box = await frame.locator(selector).first().evaluate((el: any) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const c = await canvas();
    return { left: c.left + box.x * c.scale, top: c.top + box.y * c.scale, width: box.w * c.scale, height: box.h * c.scale, own: box, scale: c.scale, canvas: c };
  }
  const press = async (x: number, y: number, to: [number, number]) => {
    await editor.page.mouse.move(x, y);
    await editor.page.mouse.down();
    await editor.page.mouse.move((x + to[0]) / 2, (y + to[1]) / 2, { steps: 4 });
    await editor.page.mouse.move(...to, { steps: 4 });
    await editor.page.mouse.up();
    await editor.page.waitForTimeout(800);
  };
  const order = async () => editor.page.locator("[data-outline-qid]").evaluateAll((rows: any[]) => rows.map(row => row.getAttribute("data-outline-qid")));
  const ids = async () => (await order()).filter((id: string) => [card, choice, first, second].includes(id));
  /** What lies on top at this point of the canvas: a mark of the selection, a part, or nothing. */
  const top = (frame: Frame, x: number, y: number) => frame.evaluate(([x, y]) => {
    const el = (globalThis as any).document.elementFromPoint(x, y);
    return el?.closest("[data-selection-chrome],[data-m04-height-handle]") ? "mark" : el?.closest("[data-question-id]") ? "part" : el ? "blank" : "outside";
  }, [x, y] as const);

  it.each(devices.flatMap(([device]) => (["top", "bottom"] as const).map(edge => [device, edge] as const)))("%s: let go on the %s handle of the chosen part", async (device, edge) => {
    const frame = await open(device, 1440, "part-card");
    await editor.page.locator(`[data-outline-qid="${choice}"] > [data-outline-row]`).click();
    // The middle grip stays in the vertical reorder zone of the card.
    const handles = frame.locator(`[data-field-resize-handle="${choice}"][data-fr-wside=""][data-fr-hside="${edge}"]:visible`);
    await handles.first().waitFor();
    expect(await ids()).toEqual([card, choice, first, second]);
    const from = await at(frame, `[data-question-id="${second}"]`);
    const target = () => handles.evaluateAll((nodes: any[]) => {
      for (const el of nodes) {
        const h = el.getBoundingClientRect(), x = h.left + h.width / 2, y = h.top + h.height / 2;
        const [mark, ...below] = el.ownerDocument.elementsFromPoint(x, y);
        const host = below.find((e: any) => !e.closest("[data-selection-chrome],[data-m04-height-handle]"));
        if (mark === el) return { x, y, under: host?.closest("[data-question-id]")?.getAttribute("data-question-id") };
      }
      return null;
    });
    await expect.poll(target).not.toBeNull();
    const seen = (await target())!;
    expect(await top(frame, seen.x, seen.y), "the handle lies there, or this case says nothing").toBe("mark");
    expect(seen.under).toBe(card);
    await press(from.left + from.width / 2, from.top + from.height / 2, [from.canvas.left + seen.x * from.scale, from.canvas.top + seen.y * from.scale]);
    expect(await ids()).toEqual(edge === "top" ? [second, card, choice, first] : [card, choice, second, first]);
  }, 180_000);

  it.each(devices.map(([device]) => device))("%s: let go on the blank canvas goes to the end", async device => {
    const frame = await open(device, 1440, "part-email"), from = await at(frame, `[data-question-id="${first}"]`);
    const y = await frame.evaluate(() => { const d = (globalThis as any).document; return Math.max(...[...d.querySelectorAll("[data-question-id]")].map((e: any) => e.getBoundingClientRect().bottom)) + 12; });
    expect(await top(frame, from.own.x + from.own.w / 2, y), "nothing lies there, or this case says nothing").toBe("blank");
    await press(from.left + from.width / 2, from.top + from.height / 2, [from.left + from.width / 2, from.canvas.top + y * from.scale]);
    expect((await order()).filter((id: string) => id).at(-1)).toBe(first);
  }, 180_000);
});
