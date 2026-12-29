// T355. Hold the read after the rejected frame PUT, then edit the still-open list.
import type { Route } from "playwright";
import { describe, expect, it } from "vitest";
import { dot, enter, go, inWorld, openFolds, stored, until, type World } from "./helpers/dyn-t127-page";
import { SETTINGS, control, use } from "./helpers/dyn-t355-2";
import { lines, pressSave } from "./helpers/dyn-t355-3";

const T = { timeout: 120_000 }, frame = /\/frame(\?.*)?$/;
type List = "images" | "free_text";
const entry = (list: List, id: string, words: string, plain: boolean) => list === "images"
  ? { id: "img_" + id, url: `https://pictures.example/${id}.png`, alt: words, slot: "above_section", size: "m", align: "left" }
  : { id: "ft_" + id, slot: "above_section", align: "left", blocks: [{ type: "paragraph", [plain ? "text" : "html"]: words }] };
const content = async (w: World, value: string) => use(w, await control(w, SETTINGS.content), value);
const field = (w: World, list: List, index: number) =>
  w.page.locator(list === "images" ? "[data-tplbox-list=images] [data-img-item-alt]" : "[data-tplbox-list=free_text] [data-ft-block-text]").nth(index);
function words(w: World, list: List) {
  return (w.row().frame as any)[list].map((e: any) => [e.id.slice(e.id.indexOf("_") + 1), e.alt ?? e.blocks[0].html ?? e.blocks[0].text]);
}

async function editDuringRead(w: World, list: List, leave: boolean, plain = false) {
  const write = async (first: string, added: boolean) => {
    const entries = [entry(list, "p1", first, plain), entry(list, "p2", "Second", plain)];
    if (added) entries.push(entry(list, "p3", "Added", plain));
    await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { ...w.row().frame as object, [list]: entries } });
  };
  await write("Original", false);
  await enter(w);
  await content(w, "820");
  await go(w, list === "images" ? "Layout Images" : "Layout Free text");
  await openFolds(w.page);
  await write("Theirs", true);
  if (plain) expect((w.row().frame as any).free_text[0].blocks[0].text).toBe("Theirs");
  let sent = false, held = false, release!: () => void;
  const gate = new Promise<void>(ok => { release = ok; });
  const wait = async (r: Route) => {
    if (r.request().method() === "PUT") sent = true;
    else if (sent && !held && r.request().method() === "GET") { held = true; await gate; }
    await r.fallback();
  };
  await w.page.route(frame, wait);
  const saving = pressSave(w);
  try {
    expect(await until(w.page, () => held, Boolean, 5000)).toBe(true);
    const edit = field(w, list, plain ? 1 : 0);
    await edit.fill("Mine");
    if (leave) await edit.blur();
  } finally {
    release();
    await saving;
    await w.page.unroute(frame, wait);
  }
  if (!leave) {
    await w.page.keyboard.press("Tab");
    await w.page.waitForTimeout(500);
    await pressSave(w);
  }
}

async function recover(w: World, list: List, leave: boolean, back?: string) {
  await editDuringRead(w, list, leave);
  expect((await lines(w)).join(" ")).toMatch(/changed in another tab/);
  expect(await dot(w)).toBe(true);
  expect(words(w, list)).toEqual([["p1", "Theirs"], ["p2", "Second"], ["p3", "Added"]]);
  const edit = field(w, list, 0);
  expect(await edit.inputValue()).toBe("Mine");
  if (back) { await edit.fill(back); await edit.blur(); }
  await content(w, "840");
  await pressSave(w);
  expect(await lines(w)).toEqual([]);
  expect(words(w, list)).toEqual([["p1", back ? "Theirs" : "Mine"], ["p2", "Second"], ["p3", "Added"]]);
  expect(Object.entries(stored(w)).some(([p, v]) => /max_width_px$/.test(p) && v === "840")).toBe(true);
  expect(await dot(w)).toBe(false);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  it("F1 takes back words typed while still in the field", T, () => inWorld(width, {}, w =>
    recover(w, width === 390 ? "images" : "free_text", false, width === 390 ? "Original" : "Theirs")));
  it("F1b takes back a picture description after leaving the field during the read", T, () =>
    inWorld(width, {}, w => recover(w, "images", true, "Original")));
  it("F1b a second Save confirms only the disputed entry after the warning", T, () =>
    inWorld(width, {}, w => recover(w, "images", true)));
  it("F2 keeps both edits when the panel reads plain text as HTML", T, () => inWorld(width, {}, async w => {
    await editDuringRead(w, "free_text", true, true);
    expect(await lines(w)).toEqual([]);
    await pressSave(w);
    expect(await lines(w)).toEqual([]);
    expect(words(w, "free_text")).toEqual([["p1", "Theirs"], ["p2", "Mine"], ["p3", "Added"]]);
    expect(await dot(w)).toBe(false);
  }));
});
