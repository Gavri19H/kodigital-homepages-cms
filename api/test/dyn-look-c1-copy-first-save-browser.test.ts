// A chart with a colour per bar (red, none, green), duplicated in the real editor and changed before the copy's first save.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Page } from "playwright";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { openAsold } from "./helpers/dyn-look-p05-asold";

type Obj = Record<string, any>;
const COLOUR = MAP_ROWS.find(r => r.control === "part-bars-chart/style/colour")!;
let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

/** The chart stored as the product stores it: the three colours in the look. */
function chart(node: Obj): Obj {
  const items = [1, 2, 3].map(n => ({ label: `Bar ${n}`, value: { num: 20 * n } })), plain = { ...node, props: { ...node.props, bars: { ...node.props.bars, items }, dyn: {} } } as Obj;
  delete plain.look;
  const opened = { ...plain, props: { ...plain.props, bars: { ...plain.props.bars, items: items.map((item, i) => ({ ...item, ...(i !== 1 && { colour: i ? "success" : "error" }) })) }, dyn: { chart: { bar_colour: "per_bar" } } } };
  return (writePartEdits({ components: [opened] }, partLookEdits({ components: [plain] }, { components: [opened] }, undefined, true)) as Obj).components[0];
}
const colours = (components: Obj[], id: string) => (partReadBack({ components }) as Obj).components.find((n: Obj) => n.question_id === id).props.bars.items.map((i: Obj) => i.colour ?? "theme");

/** The part that is changed and judged: the one duplicated last. */
let copy = "";
async function duplicate(page: Page): Promise<string> {
  const ids = () => page.locator("[data-outline-qid]").evaluateAll(all => [...new Set((all as any[]).map(e => e.getAttribute("data-outline-qid") as string))]);
  const before = await ids(), menu = page.locator("details:has([data-outline-act=duplicate])").first();
  await menu.evaluate(e => { (e as any).open = true; });
  await page.locator("[data-outline-act=duplicate]").first().click();
  await expect.poll(async () => (await ids()).length).toBe(before.length + 1);
  copy = (await ids()).find(id => !before.includes(id))!;
  await page.locator(`[data-outline-qid="${copy}"]`).first().click();
  return copy;
}

type Change = (page: Page) => Promise<void>;
const lists = (page: Page) => proof.press.rowOn(page, COLOUR.control).locator("select");
const deleteFirst: Change = async page => {
  const remove = page.getByRole("button", { name: "Remove item 1", exact: true });
  for (const tab of await page.locator("[data-insp-tab-btn]:visible").all()) { if (await remove.isVisible()) break; await tab.click(); await page.evaluate("document.querySelectorAll('[data-insp-entry] details').forEach(d => d.open = true)"); }
  await remove.click();
};
const twice: Change = async page => { await duplicate(page); await themeFirst(page); };
const themeFirst: Change = async page => { await lists(page).first().selectOption(""); };

it.each([390, 1280].flatMap(width => ([["its first bar deleted", deleteFirst, ["theme", "success"]], ["its first bar put back to Theme colour", themeFirst, ["theme", "theme", "success"]],
  ["a copy of its own, put back to Theme colour", twice, ["theme", "theme", "success"]]] as [string, Change, string[]][])
  .map(([name, change, want]) => ({ width, name, change, want }))))("at $width: a copy with $name is stored and shown so", async ({ width, change, want }) => {
  const { world: w, press } = proof, start = structuredClone(w.read(COLOUR.entry)), content = JSON.parse(String(start.section.content_json));
  const i = content.components.findIndex((n: Obj) => n.props?.kind === "bars"), qid = String(content.components[i].question_id);
  content.components[i] = chart(content.components[i]);
  start.section.content_json = JSON.stringify(content);
  await w.stored(COLOUR.entry, start, async () => {
    expect(colours(content.components, qid)).toEqual(["error", "theme", "success"]);
    const page = await press.openControl(COLOUR, w.read(COLOUR.entry), qid);
    await page.setViewportSize({ width, height: 2000 });
    let canvas: Obj = {}; // what the canvas was asked to draw last
    page.on("request", r => { if (r.url().endsWith("/sections/preview") && r.postData()) canvas = JSON.parse(r.postData()!); });
    await duplicate(page);
    await change(page);
    await expect.poll(() => typeof canvas.part_copies?.[copy]?.from, { message: "the canvas is told of the copy", timeout: 10_000 }).toBe("string");
    const loaded = page.waitForEvent("load");
    loaded.catch(() => {});
    const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), page.locator("#lg-section-save").first().click()]);
    expect(reply.status(), await reply.text().catch(() => "")).toBe(200);
    await loaded;
    const after = w.read(COLOUR.entry), parts = JSON.parse(String(after.section.content_json)).components as Obj[];
    expect(colours(parts, copy), "stored in the copy").toEqual(want);
    expect(colours(parts, qid), "the original").toEqual(["error", "theme", "success"]);
    expect(JSON.stringify(after.section)).not.toContain("part_copies");
    const again = await press.openControl(COLOUR, after, copy);
    expect(await lists(again).evaluateAll(all => (all as any[]).map(e => e.value || "theme")), "the panel after a reload").toEqual(want);
  });
}, 90_000);
