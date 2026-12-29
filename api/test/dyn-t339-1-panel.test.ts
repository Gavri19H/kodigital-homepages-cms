// S0 browser run. T308 measures Row width. Here the box carrying the part id is the one to measure.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveSection } from "./helpers/dyn-look-section-save";
import { canvas, expandStyle, openEditor, phone, quiet, reload, stillBox, style, visit, world,
  type Ed, type One, type Tab, type World } from "./helpers/dyn-t308-page";
import { change, stored } from "./helpers/dyn-t335-reacts";
import { studioControl } from "./helpers/part-style";
import { custom, edge, photoPixels, pixels, prepare, preset, widths, type WidthCase } from "./helpers/dyn-t339-width";

const devices = [390, 1280] as const;
const field = (p: Ed, c: WidthCase) => p.locator(`[data-insp-control="${c.id}"]`).filter({ visible: true });
const caption = (name: string) => name === custom ? "Custom" : name;

async function picked(p: Ed, c: WidthCase, name: string, px?: number) {
  await expandStyle(p);
  await expect.poll(() => studioControl(field(p, c)).selected()).toEqual([caption(name)]);
  if (px !== undefined) await expect.poll(() => field(p, c).locator("[data-r6-m05-note]:visible").innerText()).toContain(px + " px");
}

async function box(p: Tab, one: One, editor: boolean, name: string, px?: number) {
  const root = editor ? p.frameLocator(phone) : p;
  const rect = await root.locator(`[data-question-id="${one.q}"]:visible`).first().evaluate((el: any) => {
    const win = el.ownerDocument.defaultView;
    const bounds = (item: any) => {
      const r = item.getBoundingClientRect(), css = win.getComputedStyle(item);
      return [r.left + parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth),
        r.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth)];
    };
    const frame = el.closest(".lg-frame-slot,.lg-preview,#lg-funnel-root");
    const r = el.getBoundingClientRect();
    return { width: r.width, left: r.left, right: r.right, slot: bounds(el.parentElement), frame: bounds(frame),
      media: el.querySelector("img,video")?.getBoundingClientRect().width };
  });
  const [left, right] = name === edge ? rect.frame : rect.slot;
  const expected = Math.min(right - left, px ?? Infinity);
  expect(rect.width).toBeGreaterThan(0);
  expect(Math.abs(rect.width - expected), JSON.stringify({ name, px, editor, rect })).toBeLessThanOrEqual(1);
  expect(rect.left).toBeGreaterThanOrEqual(left - 1);
  expect(rect.right).toBeLessThanOrEqual(right + 1);
  if (one.entry === "part-picture") expect(Math.abs(rect.media - expected)).toBeLessThanOrEqual(1);
  return rect.width;
}

async function drag(p: Ed, one: One, c: WidthCase) {
  await canvas(p, one, "Phone");
  const frame = p.frameLocator(phone);
  const grip = frame.locator(`[data-field-resize-handle="${one.q}"][data-fr-wside="left"][data-fr-hside=""]:visible`).first();
  await grip.scrollIntoViewIfNeeded();
  const handle = await stillBox(grip);
  if (!handle) throw Error("No side edge for " + one.q);
  const width = await frame.locator(`[data-question-id="${one.q}"]:visible`).first().evaluate((el: any) => el.getBoundingClientRect().width);
  const scale = await p.locator(phone).evaluate((el: any) => el.getBoundingClientRect().width / el.offsetWidth);
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  try { await p.mouse.move(x + 48 * scale, y, { steps: 8 }); }
  finally { await p.mouse.up(); }
  await quiet(p);
  const note = await field(p, c).locator("[data-r6-m05-note]:visible").innerText();
  const px = Number(note.match(/(\d+) px/)?.[1]);
  expect(px % 4).toBe(0);
  expect(Math.abs(px - Math.max(200, width - 48))).toBeLessThanOrEqual(4);
  return px;
}

describe("T339.1 Width of a part", () => {
  let w: World;
  const cases = widths.filter(c => !process.env.T308_ONLY || process.env.T308_ONLY.split(",").includes(c.entry));
  beforeAll(async () => { w = await world([...new Set(cases.map(c => c.entry))]); }, 120_000);
  afterAll(async () => { await w?.close(); }, 30_000);

  it.each(cases)("$name", async c => {
    expect(w.failed.get(c.entry)).toBeUndefined();
    const one = w.parts.get(c.entry)!;
    await change(w, one, part => prepare(c, part));
    const first = await stored(w, one);
    const p = await openEditor(w.s, one, 1280);
    const visitors: Tab[] = [];
    try {
      for (const width of devices) visitors.push(await w.s.open(width, 844));
      await style(p, one.q);
      const row = field(p, c);
      const show = async (name: string, px?: number) => {
        if (!await row.count()) await style(p, one.q);
        const seen: number[] = [];
        for (const width of devices) {
          await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await canvas(p, one, width === 390 ? "Phone" : "Desktop");
          await picked(p, c, name, name === custom ? px : undefined);
          seen.push(await box(p, one, true, name, px));
        }
        return seen;
      };
      const start = await show("Full");
      expect(await row.locator("[data-look-reset]").count()).toBe(0);
      const save = async (name: string, px?: number, reset = false) => {
        const before = await show(name, px);
        await saveSection(p);
        const want = structuredClone(first);
        if (name === edge) want.props.dyn = { picture: { edge_to_edge: true } };
        else if (!reset) want.design_overrides.size.width = name === custom ? { custom_px: px } : preset[name as keyof typeof preset];
        expect(await stored(w, one)).toEqual(want);
        await reload(p);
        await style(p, one.q);
        const after = await show(name, px);
        for (const [j, width] of devices.entries()) {
          const v = visitors[j]!;
          await visit(v, one, width);
          const actual = await box(v, one, false, name, px);
          for (const other of [before[j]!, after[j]!]) expect(Math.abs(actual - other)).toBeLessThanOrEqual(1);
          if (name === "Full") expect(Math.abs(actual - start[j]!)).toBeLessThanOrEqual(1);
        }
      };
      const sizes = c.picture ? photoPixels : pixels;
      for (const name of [...Object.keys(sizes), ...(c.picture ? [edge] : []), custom, "Full"]) {
        await canvas(p, one, "Phone");
        const list = row.locator("select:visible");
        if (await list.count()) await list.selectOption({ label: caption(name) });
        else await row.locator(`[data-insp-option="${name}"]`).click();
        await quiet(p);
        await picked(p, c, name);
        const px = name === custom ? await drag(p, one, c) : sizes[name as keyof typeof sizes];
        await save(name, px);
      }
      // Reset from a saved drag. Undo must restore its pixels, then Redo must release only Width.
      await change(w, one, part => { part.design_overrides.size.width = { custom_px: 276 }; });
      await reload(p);
      await style(p, one.q);
      await show(custom, 276);
      await row.locator("[data-look-reset]").click();
      await quiet(p);
      await show("Full");
      for (const key of ["Control+z", "Control+Shift+z"]) {
        await p.evaluate("document.activeElement?.blur()");
        await p.keyboard.press(key);
        await quiet(p);
        if (key === "Control+z") await show(custom, 276);
      }
      await save("Full", undefined, true);
    } finally {
      await Promise.all([p, ...visitors].map(tab => tab.context().close()));
    }
  }, 360_000);
});
