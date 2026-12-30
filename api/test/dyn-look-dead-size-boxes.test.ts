// The Style panel opens on one element of a part. Where that element draws no words, its rows "Text size" and "Scale"
// were stored and changed nothing, and on answers as cards the fields that do size and colour the answers were hidden
// because of the card's own rows. No row that changes nothing may be on show, every size box on show has to change
// something the canvas draws, and a number stored earlier in such a row stays in reach: shown, reset, undone.
// In a list with circles or tick boxes the card's text size is the size of that mark, so there the rows stay.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { miniDocument } from "./helpers/mini-dom";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";

const LIMIT = 240_000, TYPED = 21, EXACT = "/style/exact-answer-text-size", NAMED = "/style/answer-text-size", COLOUR = "/style/more-style/answer-text-colour";
/** The element each part's panel opens on. */
const WORDLESS = [["part-multi-select", "answer_card"], ["part-picture-answers", "answer_card"], ["part-slider", "slider"],
  ["part-picture", "picture"], ["part-in-page-progress", "slot"]] as const;
const TRACK = ["part-in-page-progress", "progress_track"] as const;
const WORDLESS_ROLES = [...WORDLESS, TRACK] as const;
const WORDED = [["part-choice", "answer_card"], ["part-yes-no", "answer_card"], ["part-button", "button"],
  ["part-question-group", "group_box"]] as const;
const CARDS = [["part-multi-select", "Alpha one"], ["part-picture-answers", "Beta one"]] as const;
/** Lists with a mark before each answer: the part's kind, the stored look, its first answer. */
const LISTS = [["part-multi-select", "list_circles", "Gamma one"], ["part-multi-select", "list_ticks", "Delta one"],
  ["part-picture-answers", "list_circles", "Epsilon one"]] as const;
const SIZES = ["text.size", "text.scale"];

function progressRows(values: Record<string, number | string>) {
  const doc = miniDocument(`<div data-builder-studio><div data-insp-entry="part-in-page-progress">
    <div data-insp-tab="Style"></div><div data-insp-tab="Animation"></div><div id="tabs"></div></div></div>`);
  const panel = partPanel(doc, {}), host = doc.querySelector("#tabs")!;
  const role = "progress_track", changes: Record<string, unknown> = {};
  const model = lookPanelRole(role);
  model.tabs = model.tabs.map(tab => ({ ...tab, presets: [], keys: tab.keys.filter(k =>
    SIZES.includes(k.key) || k.key === "size.height") })).filter(tab => tab.keys.length);
  hereTabs(host, { role, model, view: { values, grey: {}, dots: Object.keys(values) },
    onRedraw: panel.sync, onChange(key, value) { changes[key] = value; } }, lookTabs);
  // The mini DOM exposes data attributes only through getAttribute.
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => Object.assign(create(tag), { dataset: {} });
  for (const el of doc.querySelectorAll("div")) Object.assign(el, { parentElement: el.parentNode,
    dataset: { inspEntry: el.getAttribute("data-insp-entry"), inspTab: el.getAttribute("data-insp-tab"),
      lookKey: el.getAttribute("data-look-key"), lookEditing: el.getAttribute("data-look-editing") } });
  panel.arrange(doc.querySelector("[data-insp-entry]"), host, { role, model, values, own: true });
  const row = (key: string) => doc.querySelector(`[data-insp-tab="Style"] [data-look-key="${key}"]`);
  return { row, changes };
}

it.each(["text.size", "text.scale"])("Progress phone-only %s has Reset on either width", key => {
  for (const desktop of [false, true]) {
    const phone = key + "@phone";
    const { row, changes } = progressRows({ [phone]: key === "text.size" ? 23 : 1.2 });
    if (desktop) row(key)!.querySelector("[data-look-desktop]")!.click();
    const reset = row(key)!.querySelector("[data-look-reset]")!;
    expect(reset.hidden).toBe(false);
    reset.click();
    expect(changes).toEqual({ [phone]: null });
    expect(!!row(key)).toBe(false);
  }
});

it.each(["", "@desktop"])("Progress track Reset removes the idle row for text.size%s and keeps height", suffix => {
  const key = "text.size" + suffix;
  const { row, changes } = progressRows({ [key]: 25, "size.height": "12px" });
  if (suffix) row("text.size")!.querySelector("[data-look-desktop]")!.click();
  const reset = row("text.size")!.querySelector("[data-look-reset]")!;
  expect(reset.hidden).toBe(false);
  reset.click();
  expect(changes).toEqual({ [key]: null });
  expect(!!row("text.size")).toBe(false);
  expect(!!row("size.height"), "track height is still editable").toBe(true);
  const height = row("size.height")!.querySelector('input[type="number"]')!;
  expect(height.value).toBe("12");
  height.value = "19";
  height.fire("change");
  expect(changes["size.height"]).toBe("19px");
});
/** Not a list: a button's padding and the tick after a pick are sized by the card's text; a number stored for phones only is kept. */
const STAY = [["part-multi-select", SIZES, { multi_style: { buttons: true } }, undefined], ["part-picture-answers", SIZES, { answer_motion: { picked: "tick_draws" } }, undefined],
  ["part-multi-select", ["text.size"], {}, { answer_card: { "text.size@phone": 23 } }], ["part-slider", ["text.size"], undefined, { slider: { "text.size@phone": 23 } }]] as const;
const EDITOR = `https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`;
const qid = (kind: string) => "q_" + kind.slice(5).replace(/-/g, "_");
const screens: Obj[] = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")).screens;

/** Without styles, sizes and movement of its own. */
const bare = (x: any): any => Array.isArray(x) ? x.map(bare) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x)
  .filter(([k]) => !/^(design_overrides|layout|look|motion|answer_motion|text_motion)$|_px$/.test(k)).map(([k, v]) => [k, bare(v)])) : x;
function part(kind: string, look?: Obj, id = qid(kind)): Obj {
  const all: Obj[] = screens.find(s => s.entry === kind)!.section.content_json.components;
  const node = bare(all.find(c => c.type !== "QuestionHeadline")!);
  node.question_id = id;
  if (node.internal_field) node.internal_field = id + "_field";
  const words = CARDS.find(([k]) => k === kind)?.[1];
  if (words) node.choices[0].label = words;
  if (node.choices) node.props = {};
  // The group's text size is the size of a tick box's words in it.
  if (kind === "part-question-group") node.children[0].props = { dyn: { tick_box: { must_tick: true } } };
  return look ? { ...node, look } : node;
}

/** Runs in the editor: opens the folds of the Style tab, lists what is on show from top to bottom; `mark` = one box to use. */
const read = (mark: string | null) => {
  const d = (globalThis as any).document, seen = (e: any) => e.checkVisibility() && e.getClientRects().length > 0;
  const panel = [...d.querySelectorAll("[data-builder-studio] [data-insp-entry]")].find(seen) as any;
  if (!panel) return null;
  const here = panel.querySelector("[data-here-role]"), role = here?.tagName === "SELECT" ? here : here?.querySelector("select");
  const tab = [...panel.querySelectorAll('[data-insp-tab="Style"]')].find(seen) as any;
  if (!tab || !role) return null;
  tab.querySelectorAll("details:not([open])").forEach((x: any) => { x.open = true; });
  d.querySelectorAll("[data-test-box]").forEach((e: any) => e.removeAttribute("data-test-box"));
  const words = (e: any) => (e?.innerText ?? "").replace(/\s+/g, " ").trim(), top = (e: any) => e.getBoundingClientRect().top;
  const id = (e: any) => e.dataset.lookKey ?? e.dataset.inspControl;
  const fold = (e: any) => words(e.closest("details")?.querySelector("summary"));
  const rows = [...tab.querySelectorAll("[data-look-key],[data-insp-control]")].filter(seen).sort((a: any, b: any) => top(a) - top(b));
  const boxes = [...tab.querySelectorAll('input[type="number"]')].filter(seen).map((e: any) => {
    const row = e.closest("[data-look-key],[data-insp-control]"), name = row ? id(row) : "";
    if (name === mark && !tab.querySelector("[data-test-box]")) e.setAttribute("data-test-box", "");
    return { id: name as string, says: `${name} ${words(row).slice(0, 60)} ${e.getAttribute("aria-label") ?? ""}`, value: e.value as string, unit: words(row).split(" ").at(-1), min: e.min, max: e.max };
  });
  const works = (e: any) => [...e.querySelectorAll("input,select,textarea,button")].some(seen);
  const bare = [...tab.querySelectorAll("details")].filter((e: any) => seen(e) && !works(e)).map((e: any) => "fold " + words(e))
    .concat(rows.filter((e: any) => !works(e)).map((e: any) => "row " + id(e)),
      [...tab.querySelectorAll("*")].filter((e: any) => seen(e) && !e.children.length && /^(text size|scale)$/i.test(words(e)) && !e.closest("select")
        && !works(e.closest("[data-look-key],[data-insp-control],[data-look-preset]") ?? e)).map((e: any) => "caption " + words(e)));
  return { bare: bare as string[], entry: panel.dataset.inspEntry as string, role: role.value as string, looks: tab.querySelectorAll("[data-look-key]").length,
    rows: rows.map((e: any) => ({ id: id(e) as string, fold: fold(e) as string })), boxes };
};
type Panel = NonNullable<ReturnType<typeof read>>;
/** Boxes for the size of words, numbers and icons; places, frames and corners are other rows. */
const sizes = (p: Panel) => p.boxes.filter(b => !/^(place|state|size|box)\./.test(b.id) && /size|scale/i.test(b.says));
/** The rows of the open element that size words. */
const own = (p: Panel) => p.rows.map(r => r.id).filter(id => id === "text.size" || id === "text.scale");

/** Runs in a drawing: every word and number with its text size, every icon and picture with its box. */
const drawn = () => {
  const w = globalThis as any, out: string[] = [];
  for (const e of w.document.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(e.tagName) || !e.checkVisibility()) continue;
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data.trim()).join(" ").trim(), r = e.getBoundingClientRect();
    if (own) out.push(`${own}: ${w.getComputedStyle(e).fontSize}`);
    else if (/^(svg|img)$/i.test(e.tagName)) out.push(`${e.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return out.length ? out : null;
};
const sizeOf = (words: string) => {
  const w = globalThis as any, walk = w.document.createTreeWalker(w.document.body, 4);
  for (let n; (n = walk.nextNode());) if (n.data.trim() === words && n.parentElement.checkVisibility())
    return { px: Math.round(parseFloat(w.getComputedStyle(n.parentElement).fontSize) * 100) / 100, wide: w.innerWidth as number };
  return null;
};

const colourOf = (words: string) => {
  const w = globalThis as any, walk = w.document.createTreeWalker(w.document.body, 4);
  for (let n; (n = walk.nextNode());) if (n.data.trim() === words && n.parentElement.checkVisibility()) return w.getComputedStyle(n.parentElement).color as string;
  return null;
};

/** How wide the mark before the answer with these words is. */
const markOf = (words: string) => {
  const w = globalThis as any, walk = w.document.createTreeWalker(w.document.body, 4);
  for (let n; (n = walk.nextNode());) if (n.data.trim() === words && n.parentElement.checkVisibility())
    return Math.round(parseFloat(w.getComputedStyle(n.parentElement.closest("button"), "::before").width));
  return null;
};

function studio(parts: () => Obj[], older = false) {
  let both: Both, loaded = false;
  const now = (mark: string | null = null) => both.editor.evaluate(read, mark).catch(() => null);
  const frame = async () => (await both.editor.$("#lg-studio-canvas-frame").catch(() => null))?.contentFrame().catch(() => null);
  const canvas = async <T, A>(fn: (a: A) => T, a: A): Promise<T | null> => await (await frame())?.evaluate(fn as never, a as never).catch(() => null) as T | null ?? null;
  /** Whether the canvas comes to draw something else than `was`. */
  const changes = (was: string, timeout = 10_000) => expect.poll(async () => JSON.stringify(await canvas(drawn, 0) ?? JSON.parse(was)), { timeout, interval: 150 }).not.toBe(was).then(() => true, () => false);
  /** Three equal readings, one after the other: a canvas that loads draws first without the funnel's look. */
  async function rest() {
    let last = "", held = 0;
    await expect.poll(async () => { const seen = JSON.stringify(await canvas(drawn, 0)); held = seen !== "null" && seen === last ? held + 1 : 0; last = seen; return held > 1; }, { timeout: 30_000, interval: 350, message: "the canvas comes to rest" }).toBe(true);
    return last;
  }
  async function load() {
    await both.editor.goto(EDITOR, { waitUntil: "commit" });
    await both.editor.locator("#lg-studio-canvas-frame").waitFor();
    await rest();
    loaded = true;
  }
  /** Picks the part, opens its Style tab and every fold; the panel once its rows have come and stand still. */
  async function pick(kind: string, role: string, id = qid(kind)): Promise<Panel> {
    if (!loaded) await load();
    let last = "", p: Panel | null = null;
    // Two parts of one kind have the same panel, so the part is picked in any case.
    let picked = false;
    await expect.poll(async () => {
      if (!picked || p?.entry !== kind) {
        await both.editor.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
        await both.editor.locator('.studio-cell-inspector [data-insp-tab-btn="Style"]').filter({ visible: true }).first().evaluate((e: any) => e.click()).catch(() => {});
        picked = true;
      }
      p = await now();
      const before = last;
      last = JSON.stringify(p);
      return p?.entry === kind && p.looks > 0 && last === before;
    }, { timeout: 45_000, interval: 400, message: kind + ": the panel stands open" }).toBe(true);
    if (role === TRACK[1] && p!.role === "slot") {
      const picker = both.editor.locator('.studio-cell-inspector select[data-here-role]').filter({ visible: true });
      await picker.selectOption(role);
      await expect.poll(async () => {
        p = await now();
        return await picker.isEnabled() && p?.role === role && p.rows.some(r => r.id === "size.height");
      }, { timeout: 15_000, message: "Progress track is ready" }).toBe(true);
    }
    expect(p!.role, "the element the panel opens on").toBe(role);
    return p!;
  }
  async function type(id: string, value: string) {
    expect((await now(id))?.boxes.map(b => b.id), "the box to type in").toContain(id);
    const box = both.editor.locator("[data-test-box]");
    await box.click({ clickCount: 3 });
    if (value) await both.editor.keyboard.type(value); else await both.editor.keyboard.press("Delete");
    await both.editor.keyboard.press("Tab");
  }
  const look = (kind: string): Obj => {
    const row = both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
    return JSON.parse(row.content_json).components.find((c: Obj) => c.question_id === qid(kind)).look ?? {};
  };
  async function save() {
    const p = both.editor, button = p.locator("#lg-section-save");
    await expect.poll(() => button.isEnabled(), { timeout: 15_000, message: "Save turns on" }).toBe(true);
    // The editor loads itself again after a save.
    const again = p.waitForEvent("domcontentloaded", { timeout: 30_000 }).catch(() => null);
    const sent = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/" + SEC.a), { timeout: 30_000 });
    await button.click();
    const all = p.locator("[data-insp-save-all]");
    await Promise.race([sent, all.waitFor().then(() => all.click())]);
    expect((await sent).status(), "the save").toBe(200);
    await again;
  }
  beforeAll(async () => {
    both = await startBoth();
    both.editor.setDefaultTimeout(45_000);
    // The part Button is the screen's own way on.
    const all = parts();
    // `older`: a list look that today's editor no longer offers for the part.
    await both[older ? "stored" : "show"](all.some(c => c.type === "ContinueButton") ? all : [...all, next()]);
  }, LIMIT);
  afterAll(async () => { await both?.stop(); });
  return { get both() { return both; }, now, canvas, changes, rest, load, pick, type, look, save };
}

describe("as the panel opens", () => {
  const s = studio(() => [...WORDLESS, ...WORDED].map(([kind]) => part(kind)));

  /** Types into each size box on show and empties it again: the boxes that changed nothing drawn. */
  async function idle(boxes: Panel["boxes"]) {
    const none: string[] = [], was = await s.rest();
    for (const box of boxes) {
      const value = /scale/i.test(box.says) ? 1.7 : Math.min(Number(box.max) || 33, 33);
      await s.type(box.id, String(value));
      if (!await s.changes(was)) none.push(box.id);
      await s.type(box.id, box.value);
      await expect.poll(async () => JSON.stringify(await s.canvas(drawn, 0)), { timeout: 15_000, message: box.id + " emptied again" }).toBe(was);
    }
    return none;
  }

  it.each(WORDLESS_ROLES)("%s: no row for the words of %s, and every size box works", async (kind, role) => {
    const p = await s.pick(kind, role);
    expect({ rows: own(p), bare: p.bare }).toEqual({ rows: [], bare: [] });
    expect(await idle(sizes(p)), "boxes that change nothing").toEqual([]);
  }, LIMIT);

  it.each(WORDED)("%s: %s keeps its text size, and it works", async (kind, role) => {
    const p = await s.pick(kind, role);
    expect(own(p)).toEqual(["text.size", "text.scale"]);
    expect(await idle(p.boxes.filter(b => own(p).some(id => id === b.id))), "boxes that change nothing").toEqual([]);
    if (kind !== "part-question-group") return;
    await s.type("text.size", "29");
    // The Yes/No part above has a "Yes" too, so the group's is the only one that is 29.
    await expect.poll(async () => (await s.canvas(drawn, 0))?.filter(one => one === "Yes: 29px").length, { timeout: 15_000, message: "the words of the tick box" }).toBe(1);
  }, LIMIT);

  it.each(CARDS)("%s: one px box for the answers, in Size, directly below Answer text size", async kind => {
    const p = await s.pick(kind, "answer_card"), at = p.rows.findIndex(r => r.id === kind + NAMED);
    expect(at, "Answer text size is on show").toBeGreaterThan(-1);
    expect(p.rows[at + 1], "the row below it").toEqual({ id: kind + EXACT, fold: "Size" });
    expect(sizes(p).filter(b => b.id === "text.size" || /text-size$/.test(b.id)).map(b => b.id)).toEqual([kind + EXACT]);
  }, LIMIT);

  it("part-multi-select: the card's rows that work are still there", async () => {
    const rows = (await s.pick("part-multi-select", "answer_card")).rows.map(r => r.id);
    expect(rows).toEqual(expect.arrayContaining(["text.font", "text.case", "text.italic", "text.decoration", "text.balance", "text.weight"]));
  }, LIMIT);
});

describe.each(WIDTHS)("browser Progress track at %ipx", width => {
  const [kind, role] = TRACK;
  const s = studio(() => [part(kind, {
    slot: { "text.size@phone": 17 }, progress_track: { "text.size@phone": 23, "text.scale@phone": 1.2 },
  })], true);
  it("clears both phone rows in one Save and keeps the slot", async () => {
    const editor = s.both.editor;
    await editor.setViewportSize({ width, height: 1000 });
    await s.pick(kind, "slot");
    expect(own(await s.pick(kind, role)).sort()).toEqual([...SIZES].sort());
    for (const key of SIZES) {
      const row = editor.locator(`.studio-cell-inspector [data-insp-tab="Style"] [data-look-key="${key}"]`);
      const reset = row.locator("[data-look-reset]");
      await expect.poll(() => reset.isVisible(), { message: key + " Reset" }).toBe(true);
      await reset.click();
      await expect.poll(() => row.count(), { message: key + " removed" }).toBe(0);
    }
    await s.save();
    for (const key of SIZES) expect(s.look(kind)[role]?.[key + "@phone"]).toBeUndefined();
    expect(s.look(kind).slot["text.size@phone"]).toBe(17);
    expect(own(await s.pick(kind, role))).toEqual([]);
  }, LIMIT);
});

describe("answers as a list with a mark", () => {
  const plain = "q_plain", id = (i: number) => "q_list_" + i;
  const s = studio(() => [...LISTS.map(([kind, look, words], i) => {
    const node = part(kind, undefined, id(i));
    node.choices[0].label = words;
    node.props = { dyn: { choice_look: { look } } };
    return node;
  }), part("part-multi-select", undefined, plain), ...STAY.map(([kind, , dyn, look], i) => {
    const node = part(kind, look, "q_stay_" + i);
    if (dyn) node.props = { dyn };
    return node;
  })], true);

  it.each(STAY.map((one, i) => [...one, i] as const))("%s: %o stay with %o %o", async (kind, rows, _, __, i) => {
    const p = await s.pick(kind, kind === "part-slider" ? "slider" : "answer_card", "q_stay_" + i);
    expect(own(p)).toEqual(rows);
    if (kind !== "part-slider") expect(p.rows.map(r => r.id)).toContain(kind + EXACT);
  }, LIMIT);

  it.each(LISTS.map((list, i) => [...list, i] as const))("%s, %s: Text size stays and sizes the mark", async (kind, _, words, i) => {
    expect(own(await s.pick(kind, "answer_card", id(i)))).toEqual(["text.size", "text.scale"]);
    await s.rest();
    const was = await s.canvas(markOf, words);
    expect(was, "the mark is drawn").toBeGreaterThan(5);
    expect(was).toBeLessThan(29);
    await s.type("text.size", "29");
    await expect.poll(() => s.canvas(markOf, words), { timeout: 15_000, message: "the mark" }).toBe(29);
  }, LIMIT);

  it.each(LISTS.map((list, i) => [...list, i] as const))("%s, %s: the answers' own size and colour are on show", async (kind, _, __, i) => {
    expect((await s.pick(kind, "answer_card", id(i))).rows.map(r => r.id)).toEqual(expect.arrayContaining([kind + EXACT, kind + COLOUR]));
  }, LIMIT);

  it("another look picked brings the rows and takes them away once the part is picked again", async () => {
    const kind = "part-multi-select";
    expect(own(await s.pick(kind, "answer_card", plain)), "as it opens").toEqual([]);
    for (const [look, rows] of [["List with circles", ["text.size", "text.scale"]], ["Pills", []], ["List with tick boxes", ["text.size", "text.scale"]], ["Picture on the right", []]] as const) {
      // The panel shows the looks as a dropdown list here.
      await s.both.editor.locator(`[data-insp-control="${kind}/style/look"] select`).filter({ visible: true }).first().selectOption({ label: look });
      // The open panel isn't drawn again when its Look changes: the rows follow once the part is picked again.
      await s.pick(kind, "answer_card", id(1));
      await s.pick(kind, "answer_card", plain);
      await expect.poll(async () => { const p = await s.now(); return p && own(p); }, { timeout: 15_000, message: look }).toEqual(rows);
      await expect.poll(async () => (await s.now())?.rows.map(r => r.id), { timeout: 15_000, message: look }).toContain(kind + EXACT);
    }
  }, LIMIT);

  it("a number typed first is kept when the look changes, and draws again in the list", async () => {
    const [kind, , words] = LISTS[0], size = async () => (await s.now())?.boxes.find(b => b.id === "text.size")?.value;
    const change = async (look: string) => {
      await s.both.editor.locator(`[data-insp-control="${kind}/style/look"] select`).filter({ visible: true }).first().selectOption({ label: look });
      await s.pick(kind, "answer_card", plain);
      await s.pick(kind, "answer_card", id(0));
    };
    await s.pick(kind, "answer_card", id(0));
    await s.type("text.size", "31");
    await expect.poll(() => s.canvas(markOf, words), { timeout: 15_000, message: "the mark, typed" }).toBe(31);
    await change("Pills");
    await expect.poll(size, { timeout: 15_000, message: "the row stands with its number, so it can be reset" }).toBe("31");
    await expect.poll(async () => await s.canvas(markOf, words) ?? 31, { timeout: 15_000, message: "no mark as pills" }).not.toBe(31);
    await change("List with circles");
    await expect.poll(size, { timeout: 15_000, message: "the number, back in the list" }).toBe("31");
    await expect.poll(() => s.canvas(markOf, words), { timeout: 15_000, message: "the mark, back in the list" }).toBe(31);
  }, LIMIT);
});

describe("an exact size for the answers", () => {
  const s = studio(() => CARDS.map(([kind]) => part(kind)));
  const visitor = async (words: string) => { const px = []; for (const w of WIDTHS) px.push((await s.both.measure("page", w, sizeOf, words)).px); return px; };
  async function canvas(words: string, want: number) {
    const px: (number | undefined)[] = [];
    for (const width of WIDTHS) {
      await s.both.editor.locator(`[data-canvas-viewport="${width < 1000 ? "mobile" : "desktop"}"]`).first().evaluate((e: any) => e.getAttribute("aria-pressed") === "true" || e.click());
      let last: number | undefined;
      await expect.poll(async () => { const seen = await s.canvas(sizeOf, words); return last = seen?.wide === width ? seen.px : last; }, { timeout: 15_000, interval: 200 }).toBe(want).catch(() => {});
      px.push(last);
    }
    return px;
  }
  it.each(CARDS)("%s: 21 is stored and drawn, after Save and after a reload", async (kind, words) => {
    await s.pick(kind, "answer_card");
    expect(await canvas(words, 16)).toEqual([16, 16]);
    expect(await visitor(words)).toEqual([16, 16]);
    await s.type(kind + EXACT, String(TYPED));
    expect(await canvas(words, TYPED), "the canvas").toEqual([TYPED, TYPED]);
    await s.save();
    expect(s.look(kind)).toEqual({ answer_text: { "text.size": TYPED } });
    expect(await visitor(words), "the visitor's page").toEqual([TYPED, TYPED]);
    await s.load();
    const p = await s.pick(kind, "answer_card");
    expect(p.boxes.find(b => b.id === kind + EXACT)?.value, "the box after a reload").toBe(String(TYPED));
    expect(await canvas(words, TYPED), "the canvas after a reload").toEqual([TYPED, TYPED]);
  }, LIMIT);

  it("part-multi-select: a colour chosen in Answer text colour is stored and drawn", async () => {
    const [kind, words] = CARDS[0], p = await s.pick(kind, "answer_card"), was = await s.canvas(colourOf, words);
    expect(was).toMatch(/^rgb/);
    expect(p.rows.map(r => r.id)).toContain(kind + COLOUR);
    await s.both.editor.locator(`[data-insp-control="${kind + COLOUR}"] select`).first().evaluate((e: any) => {
      e.value = [...e.options].find((o: any) => /accent/i.test(o.textContent)).value;
      e.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
    });
    await expect.poll(async () => await s.canvas(colourOf, words) ?? was, { timeout: 15_000, message: "the canvas" }).not.toBe(was);
    const now = await s.canvas(colourOf, words);
    await s.save();
    expect(s.look(kind).answer_text?.["text.colour"]).toBeTruthy();
    expect(s.look(kind).answer_card).toBeUndefined();
    for (const w of WIDTHS) expect(await s.both.measure("page", w, colourOf, words), `the visitor's page at ${w}`).toBe(now);
  }, LIMIT);
});

describe.each([["its own", "text.size", 23], ["only a desktop", "text.size@desktop", 25]] as const)("%s text size stored earlier", (_, key, px) => {
  const s = studio(() => WORDLESS.map(([kind, role]) => part(kind, {
    [role]: { [key]: px }, ...(kind === TRACK[0] ? { progress_track: { [key]: px } } : {}),
  })));
  const row = () => s.both.editor.locator('.studio-cell-inspector [data-look-key="text.size"]').filter({ visible: true });
  /** The number the row shows; null = no row on show. */
  async function shown() {
    if (!(await s.now()) || !await row().count()) return null;
    const desktop = row().locator("[data-look-desktop]").first();
    if (key.endsWith("@desktop") && await desktop.getAttribute("aria-pressed") !== "true") await desktop.click();
    return row().locator('input[type="number"]').first().inputValue();
  }
  it.each(WORDLESS_ROLES)("%s: the row of %s stands, Reset clears it, Undo brings it back", async (kind, role) => {
    const p = await s.pick(kind, role);
    expect(await shown(), "the stored number").toBe(String(px));
    await row().locator("[data-look-reset]").first().click({ timeout: 10_000 });
    if (role === TRACK[1]) await expect.poll(() => row().count(), { message: "the empty track row leaves" }).toBe(0);
    await expect.poll(async () => await shown() || "none", { message: "after Reset" }).toBe("none");
    await s.both.editor.locator('[data-studio-act="undo"]').first().evaluate((e: any) => e.click()); // it stands in a menu
    await s.pick(kind, role);
    await expect.poll(shown, { timeout: 15_000, message: "after Undo" }).toBe(String(px));
    if (role === "answer_card") expect(p.rows.map(r => r.id), "the answers' own fields beside it").toEqual(expect.arrayContaining([kind + EXACT, kind + COLOUR]));
  }, LIMIT);
  it("a Reset that is saved leaves nothing stored, and the other parts keep theirs", async () => {
    const [kind, role] = WORDLESS[0];
    await s.pick(kind, role);
    expect(await shown()).toBe(String(px));
    await row().locator("[data-look-reset]").first().click();
    await s.save();
    expect(s.look(kind)[role]?.[key]).toBeUndefined();
    // A save also moves older fields of a part into its look (In-page progress), so only the number is compared.
    for (const [other, element] of WORDLESS_ROLES.slice(1)) expect(s.look(other)[element]?.[key], other).toBe(px);
  }, LIMIT);
});
