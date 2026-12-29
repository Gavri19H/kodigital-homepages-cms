// B5, S0's order of 24 December (REQUESTS 3344, point 1): the section editor lays the page out at its real 390 or 1280 and
// scales it into the pane; "canvas = preview = page within 2 px". Its cases, in the real editor with a real mouse: a click
// picks the part under it, a part is dragged, resized by hand (let go inside the canvas and outside it), words are typed, a
// chosen part near the edge is in view; in a narrow and a wide window.
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { part } from "./helpers/dyn-look-p05-draw";

const LONG = "Tell us the best address for your plan and we will send it there today";
const FIRST = "First words", SECOND = "Second words";
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const devices = [["mobile", 390], ["desktop", 1280]] as const;
const windows = [1024, 1440] as const;
const all = devices.flatMap(([device, width]) => windows.map(window => [device, width, window] as const));

describe("the canvas lays the page out at its real width", () => {
  let editor: Editor, mail: string, first: string, second: string, screen: Obj;
  const stored = () => JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections["part-email"]!) as Obj).content_json) as Obj;
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.setDefaultTimeout(60_000);
    const content = stored(), one = text(1, FIRST), two = text(2, SECOND);
    mail = content.components[1].question_id; first = one.question_id; second = two.question_id;
    screen = { ...content, components: [content.components[0], content.components[1], one, two, text(3, LONG)] };
  }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  // Poll from the host. The canvas disallows scripts.
  const ready = (frame: Frame) => expect.poll(() => frame.evaluate(words =>
    (globalThis as any).document.body?.textContent.includes(words), LONG), { timeout: 60_000 }).toBe(true);

  async function open(device: string, window: number): Promise<Frame> {
    editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(screen), editor.ids.sections["part-email"]!);
    await editor.open("part-email", window);
    await editor.page.locator(`[data-canvas-viewport="${device}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    await ready(frame);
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

  it.each(all)("%s (%i), window %i: every part is as wide and as high as in the preview of the page, and the screen fits its pane", async (device, width, window) => {
    const frame = await open(device, window);
    const read = () => { const d = (globalThis as any).document; return { width: d.documentElement.clientWidth, parts: Object.fromEntries([...d.querySelectorAll("[data-question-id]")].map((el: any) => { const r = el.getBoundingClientRect(); return [el.getAttribute("data-question-id"), [r.left, r.width, r.height].map(Math.round)]; })) }; };
    const preview = await (await editor.page.waitForSelector("iframe.studio-preview-canvas", { state: "attached" })).contentFrame() as Frame;
    await ready(preview);
    const [shown, real] = [await frame.evaluate(read), await preview.evaluate(read)] as any[];
    expect(shown.width).toBe(width);
    expect(real.width).toBe(width);
    expect(Object.keys(shown.parts).length).toBeGreaterThan(3);
    for (const [id, box] of Object.entries(shown.parts) as [string, number[]][]) if (real.parts[id])
      box.forEach((value, i) => expect.soft(Math.abs(value - real.parts[id][i]), `${id} ${["left", "width", "height"][i]}: editor ${value}, preview ${real.parts[id][i]}`).toBeLessThanOrEqual(2));
    const c = await canvas(), pane = await editor.page.locator("#lg-studio-canvas").evaluate((el: any) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height, inner: el.clientWidth }; });
    expect.soft(c.left).toBeGreaterThanOrEqual(pane.left - 1);
    expect.soft(c.left + c.width).toBeLessThanOrEqual(pane.right + 1);
    expect.soft(Math.abs(c.width - Math.min(width, pane.inner)), "as large as the pane allows").toBeLessThanOrEqual(1);
    expect.soft(Math.abs(pane.height - c.height), "no empty stretch below the scaled screen").toBeLessThanOrEqual(60);
  }, 180_000);

  it.each(all)("%s (%i), window %i: a click picks the part under it", async (device, _width, window) => {
    const frame = await open(device, window);
    for (const id of [second, first]) {
      const box = await at(frame, `[data-question-id="${id}"]`);
      await editor.page.mouse.click(box.left + Math.min(20, box.width / 2), box.top + box.height / 2);
      await expect.poll(() => editor.page.locator("[data-outline-selected]").evaluateAll((rows: any[]) => rows.map(r => r.closest("[data-outline-qid]")?.getAttribute("data-outline-qid"))), { timeout: 10_000 }).toContain(id);
    }
  }, 180_000);

  it.each(all)("%s (%i), window %i: a part is dragged above another", async (device, _width, window) => {
    const frame = await open(device, window);
    const before = (await order()).filter((id: string) => [first, second].includes(id));
    expect(before).toEqual([first, second]);
    const above = await at(frame, `[data-question-id="${first}"]`), from = await at(frame, `[data-question-id="${second}"]`);
    const goal: [number, number] = [from.canvas.left + (above.own.x + above.own.w / 2) * from.scale, from.canvas.top + (above.own.y + 2) * from.scale];
    await press(from.left + from.width / 2, from.top + from.height / 2, goal);
    expect((await order()).filter((id: string) => [first, second].includes(id))).toEqual([second, first]);
  }, 180_000);

  it.each(all.flatMap(row => (["inside", "outside"] as const).map(where => [...row, where] as const)))("%s (%i), window %i: a field resized by its left handle, let go %s the canvas, gets the width that was drawn", async (device, _width, window, where) => {
    const frame = await open(device, window);
    const field = await at(frame, `[data-question-id="${mail}"]`);
    // As in T118, select on the canvas and grab the visible side grip.
    await editor.page.mouse.click(field.left + 12 * field.scale, field.top + field.height / 2);
    const grip = `[data-field-resize-handle="${mail}"][data-fr-wside="left"][data-fr-hside=""]:visible`;
    await frame.locator(grip).first().waitFor();
    const handle = await at(frame, grip);
    expect(await frame.locator(grip).first().evaluate((el: any) => {
      const r = el.getBoundingClientRect();
      return el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
    }), "the left handle can be grabbed").toBe(true);
    const startX = handle.left + handle.width / 2, startY = handle.top + handle.height / 2;
    // To the right makes it narrower; outside = above the canvas, at the same x.
    const dx = 40 * field.scale, y = where === "inside" ? startY : field.canvas.top - 12;
    await press(startX, startY, [startX + dx, Math.max(2, y)]);
    await editor.save();
    const size = stored().components.find((c: Obj) => c.question_id === mail)?.design_overrides?.size?.width;
    expect(size?.custom_px).toBeDefined();
    const wanted = Math.max(200, Math.min(600, field.own.w - 40));
    expect(Math.abs(size.custom_px - wanted), `stored ${size.custom_px}, drawn ${wanted}`).toBeLessThanOrEqual(8);
  }, 180_000);

  it.each(all)("%s (%i), window %i: the box around a chosen part lies on the part, and its bottom edge sets the height that was drawn, let go inside or outside", async (device, _width, window) => {
    const heights: number[] = [];
    for (const where of ["inside", "outside"]) {
      const frame = await open(device, window);
      const field = await at(frame, `[data-question-id="${mail}"]`);
      await editor.page.mouse.click(field.left + 12 * field.scale, field.top + field.height / 2);
      await frame.waitForSelector(`[data-m04-height-handle="${mail}"]`);
      const lies = await frame.evaluate(id => {
        // T118 surrounds the part with 4 px of space and a 2 px stroke
        // centred on that boundary, clamped at the viewport edges.
        const d = (globalThis as any).document;
        const r = d.querySelector(`[data-question-id="${id}"]`).getBoundingClientRect();
        const x = Math.max(2, r.left - 4), y = Math.max(2, r.top - 4);
        const expected = [x - 1, y - 1, Math.min(d.documentElement.clientWidth - 2, r.right + 4) - x + 2,
          Math.min(d.documentElement.clientHeight - 2, r.bottom + 4) - y + 2];
        const outline = d.querySelector("[data-selection-wrap] > [data-selection-chrome]:first-child").getBoundingClientRect();
        return Math.max(...[outline.left, outline.top, outline.width, outline.height].map((v, i) => Math.abs(v - expected[i]!)));
      }, mail);
      expect.soft(lies, "the nearest selection box is off by").toBeLessThanOrEqual(4);
      const handle = await at(frame, `[data-m04-height-handle="${mail}"]`), x = handle.left + handle.width / 2, y = handle.top + handle.height / 2;
      const start = await frame.locator(`[data-m04-height-handle="${mail}"]`).getAttribute("aria-valuenow");
      const under = [await editor.page.evaluate(([px, py]) => (globalThis as any).document.elementFromPoint(px, py)?.outerHTML.slice(0, 200), [x, y]),
        await frame.evaluate(([px, py]) => (globalThis as any).document.elementFromPoint(px, py)?.outerHTML.slice(0, 200), [handle.own.x + handle.own.w / 2, handle.own.y + handle.own.h / 2])];
      expect(under, "the handle can be grabbed").toEqual([expect.stringContaining("lg-studio-canvas-frame"), expect.stringContaining("data-m04-height-handle")]);
      // Outside = to the left of the canvas, at the same height.
      await press(x, y, [where === "inside" ? x : handle.canvas.left - 8, y + 40 * handle.scale]);
      await editor.save();
      const px = stored().components.find((c: Obj) => c.question_id === mail)?.design_overrides?.size?.height?.custom_px;
      expect(px, `${where}: a height is stored`).toBeDefined();
      expect.soft(Math.abs(px - (Number(start) + 40)), `${where}: stored ${px}, drawn ${Number(start) + 40}`).toBeLessThanOrEqual(8);
      heights.push(px);
    }
    expect(Math.abs(heights[0]! - heights[1]!), "inside and outside agree").toBeLessThanOrEqual(4);
  }, 240_000);

  it.each(all)("%s (%i), window %i: words typed on the canvas are stored", async (device, _width, window) => {
    const frame = await open(device, window);
    const box = await at(frame, `[data-question-id="${first}"]`);
    await editor.page.mouse.dblclick(box.left + box.width / 2, box.top + box.height / 2); // its edges belong to the width handles
    await frame.waitForSelector('[contenteditable="true"]');
    await editor.page.keyboard.press("ControlOrMeta+a");
    await editor.page.keyboard.type("Typed here");
    // A scripted outline click does not blur the frame's inline editor.
    await editor.page.keyboard.press("Enter");
    await frame.locator('[contenteditable="true"]').waitFor({ state: "hidden" });
    await editor.page.locator('[data-outline-qid] [data-outline-row]').first().evaluate((el: any) => el.click());
    await editor.page.waitForTimeout(800);
    await editor.save();
    expect(JSON.stringify(stored().components.find((c: Obj) => c.question_id === first))).toContain("Typed here");
  }, 180_000);
});
