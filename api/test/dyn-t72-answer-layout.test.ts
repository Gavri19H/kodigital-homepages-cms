// T72. Real editor and visitor routers over the same local store. No answer on
// the measured screen is pressed. Geometry is in the inner document's CSS px.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sectionControl } from "./dyn-section-control";
import { png } from "./helpers/media-browser";
import { EDITOR, editSection, yesNo } from "./helpers/t39-stage";
import {
  THEME, WIDTHS, canvas, closePreview, editor, go, go_on, openStage,
  pick, preview, stored, tab, tapNext, text, unfold, visitor,
  type Frame, type Locator, type Obj, type Stage, type Tab,
} from "./helpers/t41-stage";

type Layout = "list" | "card" | "grid";
type Look = "Stacked" | "Side by side";
const PIC = "part-picture-answers", YN = "part-yes-no";
const labels = [["I", "one", 70], ["Moon", "moon", 180]] as const;
interface Scene {
  section: string; id: string; funnel: string; theme: string; slug: string;
  layout: Layout; part: typeof PIC | typeof YN; width: number;
}
let s: Stage, p: Tab;
beforeAll(async () => {
  s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true });
}, 30000);
afterAll(async () => { await s?.close(); }, 30000);

const question = (a: Scene): Obj => stored(s, a.section).components.find((q: Obj) =>
  q.type === (a.part === PIC ? "ImageCardAnswerGrid" : "TwoButtonYesNo"));
const theme = async (a: Scene) => (await s.send("GET", "/themes/" + a.theme)).item;
const control = (id: string) => p.locator(`[data-insp-control="${id}"]:visible`).first();
// T115 folds secondary controls and mirrors long groups as a select.
async function selected(id: string) {
  await unfold(p, id);
  const list = control(id).locator("select[data-insp-list]:visible");
  if (await list.count()) return list.evaluate((e: any) => Array.from(e.selectedOptions, (o: any) => o.label));
  return control(id).locator('[data-insp-option][aria-pressed="true"]:visible')
    .evaluateAll((buttons: any[]) => buttons.map(b => b.getAttribute("data-insp-option")));
}
async function option(page: Tab, id: string, name: string) {
  await unfold(page, id);
  await sectionControl(control(id), name);
  await page.waitForTimeout(200);
}
async function fill(field: Locator, value: string) {
  // The list of answers can be drawn again by the press into the box: type like an operator, and look.
  await field.click();
  await p.waitForTimeout(150);
  await field.press("ControlOrMeta+a");
  await field.fill(value);
  expect(await field.inputValue()).toBe(value);
  await field.press("Tab");
}

async function selectFunnel(a: Scene) {
  const select = p.locator("[data-preview-in]");
  await select.locator(`option[value="${a.funnel}"]`).waitFor({ state: "attached" });
  if (await select.inputValue() !== a.funnel) await select.selectOption(a.funnel, { force: true });
  expect(await select.inputValue()).toBe(a.funnel);
  expect(await p.locator("[data-preview-frame]").isChecked()).toBe(true);
  await p.frameLocator("#lg-studio-canvas-frame").locator(`[data-funnel-id="${a.funnel}"]`).first().waitFor({ state: "attached" });
}
async function open(a: Scene, qid: string) {
  await go(p, editSection(a.section, a.id));
  await selectFunnel(a);
  await pick(p, qid);
}

// Capture the records before the editor applies its defaults.
async function reopen(a: Scene) {
  const before = question(a), saved = await theme(a);
  expect(before, a.slug + " stored section").toBeDefined();
  await open(a, before.question_id);
  await tab(p, "Style");
  expect(question(a)).toEqual(before);
  expect((await s.send("GET", "/funnels/" + a.funnel + "/theme")).theme.theme_id).toBe(a.theme);
  expect(saved.button_style.layout).toBe(a.layout);
  expect(await theme(a)).toEqual(saved);
}
async function persist(a: Scene, live: boolean, themeEdit = false) {
  const start = p.sent.length;
  // A clean save reloads after all owners have replied. A warning or lost
  // reply can keep us on this page, so also check the two records directly.
  const loaded = p.waitForEvent("load", { timeout: 6000 }).catch(() => null);
  await p.locator("#lg-section-save").click();
  if (live) await p.locator("[data-insp-save-all]:visible").first().click();
  await loaded;
  // Label style belongs to the theme: changed alone, only the theme is written.
  const paths = [...(live && themeEdit ? [] : ["/sections/" + a.section]), ...(themeEdit ? ["/themes/" + a.theme] : [])];
  const writes = p.sent.slice(start).filter(r => paths.some(path => r.path.split("?")[0]!.endsWith(path)));
  if (!paths.every(path => writes.some(r => r.path.includes(path) && r.status >= 200 && r.status < 300))) {
    const errors = await p.locator("#lg-section-error:visible, [role=alert]:visible").allTextContents();
    // No blind retry. Reopen and check both records even on partial failure.
    await reopen(a);
    throw Error("Incomplete save " + JSON.stringify({ paths, writes: writes.map(r => [r.path, r.status]), errors }));
  }
}

async function pictureContent() {
  const rows = control(PIC + "/content/answers").locator("[data-choice-row]");
  await rows.nth(1).waitFor();
  expect(await rows.count()).toBe(2);
  for (const [index, [label, value, colour]] of labels.entries()) {
    // Playwright's request interception omits the file bytes of a multipart
    // picker request. Upload to the real admin endpoint, then use its Image key.
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(png(300, 300, colour))], { type: "image/png" }), value + ".png");
    const res = await s.ask("/api/admin/media/upload", { method: "POST", body: form });
    const result = await res.json() as Obj;
    expect(res.status, JSON.stringify(result)).toBe(201);
    const row = rows.nth(index);
    const cell = (name: string) => row.locator(`[data-choice-field="${name}"]`);
    await fill(cell("label"), label);
    for (const [field, entry] of Object.entries({ imageMediaId: String(result.item.storage_key), image_alt: label,
      value, analytics_id: "pic_" + value, title: "" })) {
      // 41798223e puts secondary cells in More. T115 hides the redundant
      // Title cell even there. Keep the blank-title fixture and check it on disk too.
      const more = row.locator("[data-answer-more]");
      if (await more.getAttribute("open") === null) await more.locator(":scope > summary").click();
      if (field === "title") {
        expect(await cell(field).isVisible()).toBe(false);
        expect(await cell(field).inputValue()).toBe(entry);
      } else await fill(cell(field), entry);
    }
  }
}

async function fresh(a: Scene) {
  await open(a, "t_q");
  // Like the Layers helper, activate the same Add controls even when the
  // narrow editor has folded the other rail away.
  for (const selector of ['[data-rail-tab="add"]', `[data-part-id="${a.part}"]`]) {
    await p.locator(selector).first().evaluate((e: any) => e.click());
    await p.waitForTimeout(350);
  }
  await p.locator(`[data-insp-entry="${a.part}"]:visible`).first().waitFor();
  await tab(p, "Content");
  const edit = async (id: string, value: string) => {
    const key = a.part + "/" + id;
    await unfold(p, key); // T115 folds secondary Content settings.
    await fill(control(key).locator("input[data-insp-input]").first(), value);
  };
  if (a.part === PIC) await pictureContent();
  else {
    await edit("content/question-label", "Ready?");
    await edit("content/yes-label", "Yes");
    await edit("content/no-label", "No");
  }
  await edit("action/save-the-answer-as", a.part === PIC ? "picture" : "ready");
  await tab(p, "Style");
  if (a.part === PIC) {
    await option(p, PIC + "/style/answers-per-row", "2");
    await option(p, PIC + "/style/tile-size", "Fill the row");
    expect(await selected(PIC + "/style/look")).toEqual(["Photo with label bar"]);
    const look = PIC + "/style/look";
    // Plain tile is the list's equivalent of pressing the selected tile again.
    await option(p, look, await control(look).locator("select[data-insp-list]").isVisible() ? "Plain tile" : "Photo with label bar");
    await option(p, PIC + "/style/picture-shape", "Square");
    await option(p, PIC + "/style/label-style", "Pill");
  } else await option(p, YN + "/style/order", "No first");
  await persist(a, false, a.part === PIC);
}

async function make(width: number, layout: Layout, seed?: Look | "pictures"): Promise<Scene> {
  const name = [layout, seed ?? "fresh", width].join(" ");
  const slug = name.toLowerCase().replaceAll(" ", "-");
  const saved = await s.send("POST", "/themes", { name, ...THEME, button_style: { fill: "fill", layout } },
    { "X-Look-Version": "1" });
  const first = await s.section("Welcome " + name, [text("t_w", "Welcome"), go_on("b_w")]);
  const parts = [text("t_q", "Question")];
  if (seed && seed !== "pictures") {
    const q = yesNo("Ready?", "ready");
    Object.assign(q.props, { yesLabel: "Yes", noLabel: "No", dyn: { choice_look: {
      order: "no_first", look: seed === "Stacked" ? "stacked" : "side_by_side" } } });
    parts.push(q);
  }
  const section = await s.section("Question " + name, [...parts, go_on()]);
  const { id, funnel } = await s.funnel(name, first, [section]);
  const a: Scene = { id, funnel, section, slug, theme: saved.item.id, layout, width, part: seed === "pictures" ? PIC : YN };
  await s.send("PUT", "/funnels/" + funnel + "/theme", { theme_json: { theme_id: a.theme } });
  if (!seed || seed === "pictures") await fresh(a);
  expect(question(a)?.internal_field, slug).toBe(a.part === PIC ? "picture" : "ready");
  if (a.part === PIC) expect((await theme(a)).dyn?.card_look?.label).toBe("pill");
  s.link("one", id, slug);
  return a;
}
async function change(a: Scene, setting: string, value: string) {
  await option(p, a.part + "/style/" + setting, value);
  if (await p.locator("#lg-section-save").isEnabled()) await persist(a, true, setting === "label-style");
  await reopen(a);
}

async function playScreen(a: Scene) {
  await go(p, `${EDITOR}/admin/leadgen/developer?section=${a.section}&quote_id=${a.id}`);
  await selectFunnel(a);
  await p.locator(`[data-canvas-switch="${a.width === 390 ? "mobile" : "desktop"}"]`).first().evaluate((e: any) => e.click());
  await p.locator("[data-play-screen]").click();
  const inner = p.frameLocator(".studio-play-surface iframe").first().locator("iframe[srcdoc]").first();
  await inner.waitFor({ state: "attached" });
  const frame = await (await inner.elementHandle())!.contentFrame();
  if (!frame) throw Error("Play has no screen");
  return frame;
}

async function four(a: Scene, read: (doc: Frame, place: string) => Promise<void>) {
  const edit = await canvas(p, a.width);
  await edit.locator(`[data-funnel-id="${a.funnel}"] [data-lg-choice]`).first().waitFor();
  expect(await p.locator("[data-preview-in]").inputValue()).toBe(a.funnel);
  await read(edit, "canvas");
  try { await read(await preview(p, a.width), "Preview"); }
  finally { await closePreview(p); }
  await read(await playScreen(a), "Play");
  const v = await visitor(s, a.slug, a.width);
  try {
    await v.getByText("Welcome", { exact: true }).first().waitFor();
    await tapNext(v);
    await read(v.mainFrame(), "visitor");
  } finally { await v.context().close(); }
}

async function measure(doc: Frame, a: Scene, place: string) {
  const pictures = a.part === PIC;
  const pairs: [string, string][] = pictures ? [["I", "one"], ["Moon", "moon"]] : [["No", "false"], ["Yes", "true"]];
  const choices = doc.locator("button[data-lg-choice]:visible");
  await choices.nth(1).waitFor();
  // A frame may be replaced after the fonts arrive, or the screen may still
  // be moving. Require two identical readings from a fully drawn document.
  const read = () => doc.evaluate(async ({ pairs, pictures, width }) => {
    const w = globalThis as any, d = w.document;
    if (w.innerWidth !== width) throw Error("Expected " + width + "px, got " + w.innerWidth);
    const boxes = [];
    for (const [label, value] of pairs) {
      const buttons = [...d.querySelectorAll('button[data-lg-choice="' + value + '"]')]
        .filter(e => e.checkVisibility({ checkOpacity: true }) && e.getBoundingClientRect().width);
      if (buttons.length !== 1) throw Error(label + " has " + buttons.length + " visible buttons");
      const button = buttons[0], nodes = d.createTreeWalker(button, w.NodeFilter.SHOW_TEXT);
      let node;
      while ((node = nodes.nextNode()) && node.data.trim() !== label) { /* skip ticks and editor controls */ }
      if (!node) throw Error("Cannot find " + label + " in " + button.innerText);
      const img = pictures && button.querySelector("img");
      if (pictures) {
        if (!img || img.alt !== label || !img.naturalWidth || img.naturalHeight !== img.naturalWidth ||
          !img.getBoundingClientRect().width) throw Error("Missing or wrong square image for " + label);
        await img.decode();
      }
      await d.fonts.ready;
      const range = d.createRange(), start = node.data.indexOf(label);
      range.setStart(node, start);
      range.setEnd(node, start + label.length);
      const word = range.getBoundingClientRect();
      if (!word.width || !word.height) throw Error("No visible word for " + label);
      let box = node.parentElement;
      while (pictures && box !== button && w.getComputedStyle(box).backgroundColor === "rgba(0, 0, 0, 0)" &&
        w.getComputedStyle(box).backgroundImage === "none") box = box.parentElement;
      if (pictures && box === button) throw Error("No coloured label under " + label);
      const r = button.getBoundingClientRect(), c = w.getComputedStyle(button);
      const b = box.getBoundingClientRect(), style = w.getComputedStyle(box);
      const image = img && img.getBoundingClientRect();
      boxes.push({ label, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
        innerLeft: r.left + parseFloat(c.borderLeftWidth), innerRight: r.right - parseFloat(c.borderRightWidth),
        x: b.left, end: b.right, y: b.top, box: b.width, em: parseFloat(style.fontSize),
        radius: parseFloat(style.borderTopLeftRadius), padding: parseFloat(style.paddingRight),
        word: word.width, startWord: word.left, endWord: word.right,
        imageBottom: image.bottom, imageCentre: (image.left + image.right) / 2 });
    }
    return boxes;
  }, { pairs, pictures, width: a.width });
  let last = "";
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      const boxes = await read();
      if (last === JSON.stringify(boxes)) return boxes;
      last = JSON.stringify(boxes);
    } catch (error) { last = String(error); }
    await doc.waitForTimeout(250);
  }
  throw Error(a.slug + " " + place + " never settled: " + last);
}

async function showPictures(a: Scene, align: "Centre" | "Right" | "Left" | "Band", widths: Map<string, number>, first = false) {
  const q = question(a);
  expect(q.props.dyn.answer_media.tile_size).toBe("fill_row");
  expect(q.props.dyn.answer_style?.look).toBeUndefined();
  expect(q.props.dyn.choice_look?.look).toBeUndefined();
  expect(q.design_overrides?.columns ?? 2).toBe(2);
  expect(q.choices).toHaveLength(2);
  for (const [i, [label, value]] of labels.entries()) {
    expect(q.choices[i]).toMatchObject({ label, value, analytics_id: "pic_" + value, image_alt: label });
    expect(q.choices[i].title ?? "").toBe("");
  }
  const style = (await theme(a)).dyn.card_look;
  expect(style.picture ?? "square").toBe("square");
  expect(style.label).toBe(align === "Band" ? "band" : "pill");
  const saved = q.props.choice_text?.align;
  if (first) expect(saved).toBeUndefined();
  expect(saved ?? "center").toBe(align === "Centre" ? "center" : align === "Left" ? "left" : "right");
  await four(a, async (doc, place) => {
    const pair = await measure(doc, a, place);
    const near = (difference: number, what: string) =>
      expect.soft(Math.abs(difference), place + " " + what + " off by " + difference + "px").toBeLessThanOrEqual(1);
    for (const b of pair) {
      const key = place + " " + b.label;
      expect.soft(b.y, key + " under photo").toBeGreaterThanOrEqual(b.imageBottom - 1);
      if (align === "Band") {
        near(b.x - b.innerLeft, key + " band left edge");
        near(b.end - b.innerRight, key + " band right edge");
        near(b.end - b.endWord - b.padding, key + " right aligned word");
        expect.soft(b.end - b.endWord, key).toBeLessThan(b.startWord - b.x);
        continue;
      }
      expect.soft(b.radius, key + " rounded ends").toBeGreaterThan(0);
      expect.soft(b.box, key + " narrower than card").toBeLessThan(b.innerRight - b.innerLeft);
      near(b.startWord - b.x - b.em, key + " leading space");
      near(b.end - b.endWord - b.em, key + " trailing space");
      near((b.startWord + b.endWord - b.x - b.end) / 2, key + " centred word");
      if (align === "Centre") {
        near((b.x + b.end - b.innerLeft - b.innerRight) / 2, key + " card centre");
        near((b.x + b.end) / 2 - b.imageCentre, key + " picture centre");
      } else near(align === "Right" ? b.end - b.innerRight : b.x - b.innerLeft, key + " " + align);
      if (first) widths.set(key, b.box);
      else near(b.box - widths.get(key)!, key + " change from untouched width");
    }
    const [short, long] = [pair[0]!, pair[1]!];
    if (align !== "Band") near(long.box - short.box - long.word + short.word, "difference of widths");
  });
}

async function check(a: Scene, look: Look, saved: "absent" | "explicit" | "optional", draw = true) {
  const expected = look === "Stacked" ? "stacked" : "side_by_side";
  const q = question(a);
  expect(q.internal_field).toBe("ready");
  expect(q.props).toMatchObject({ label: "Ready?", yesLabel: "Yes", noLabel: "No" });
  const raw = q.props.dyn?.choice_look;
  const allowed = saved === "optional" ? [undefined, expected] : [saved === "absent" ? undefined : expected];
  expect.soft(allowed, a.slug + " stored Look").toContain(raw?.look);
  expect.soft(raw?.order, a.slug + " stored Order").toBe("no_first");
  expect.soft(await selected(YN + "/style/order"), a.slug + " Order").toEqual(["No first"]);
  expect.soft(await selected(YN + "/style/look"), a.slug + " Look").toEqual([look]);
  if (!draw) return;
  await four(a, async (doc, place) => {
    const pair = await measure(doc, a, place);
    const [no, yes] = [pair[0]!, pair[1]!];
    const where = a.slug + " " + place + " No at " + no.left + "," + no.top + " Yes at " + yes.left + "," + yes.top;
    if (look === "Stacked") {
      expect.soft(no.bottom, where).toBeLessThanOrEqual(yes.top);
      expect.soft(Math.abs(no.left - yes.left), where).toBeLessThanOrEqual(1);
    } else {
      expect.soft(no.right, where).toBeLessThanOrEqual(yes.left);
      expect.soft(Math.abs(no.top - yes.top), where).toBeLessThanOrEqual(1);
    }
  });
}

for (const width of WIDTHS) describe.sequential("T72 at " + width, () => {
  beforeAll(async () => { p = await editor(s, width); }, 30000);
  afterAll(async () => { await p?.context().close(); });
  const widths = new Map<string, number>();
  let picture: Scene;
  for (const [i, align] of (["Centre", "Right", "Left", "Centre", "Band"] as const).entries()) {
    it("T72.1." + (i + 1) + " " + align, async () => {
      if (!picture) {
        picture = await make(width, "grid", "pictures");
        await reopen(picture);
        if (i && align !== "Band") {
          await showPictures(picture, "Centre", widths, true);
          await reopen(picture);
        }
      } else await reopen(picture);
      if (align === "Band") {
        await change(picture, "answer-text", "Right");
        expect(question(picture).props.choice_text.align).toBe("right");
        await change(picture, "label-style", "Band");
      } else if (i) await change(picture, "answer-text", align);
      await showPictures(picture, align, widths, !i);
    }, 120000);
  }

  const freshByLayout = new Map<Layout, Scene>();
  async function initial(layout: Layout) {
    if (!freshByLayout.has(layout)) freshByLayout.set(layout, await make(width, layout));
    const a = freshByLayout.get(layout)!;
    await reopen(a);
    return a;
  }
  for (const layout of ["list", "card", "grid"] as const) {
    it("T72.2." + (layout === "list" ? 1 : 4) + " fresh " + layout, async () => {
      await check(await initial(layout), layout === "grid" ? "Side by side" : "Stacked", "absent");
    }, 90000);
  }
  for (const [layout, seed, row] of [["list", undefined, 2], ["list", "Stacked", 2], ["list", "Side by side", 3], ["card", undefined, 5]] as const) {
    it("T72.2." + row + " change " + layout + " " + (seed ?? "fresh"), async () => {
      const a = seed ? await make(width, layout, seed) : await initial(layout);
      if (seed) await reopen(a);
      await check(a, seed ?? "Stacked", seed ? "explicit" : "absent", false);
      const to = row === 3 ? "Stacked" : "Side by side";
      await change(a, "look", to);
      await check(a, to, row === 3 ? "optional" : "explicit");
    }, 90000);
  }
});
