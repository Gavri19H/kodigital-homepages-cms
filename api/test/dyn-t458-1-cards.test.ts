// Reuse B5 card 007 cleared-height fixtures and card 009 canvas/visitor geometry.
import "../src/admin/leadgen/inspector/binder";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { judge, labels, twice, picture } from "./helpers/cms-design";
import { requireNone } from "./helpers/dyn-t458-release";
// B5, card 009 (REQUESTS rows 2908, 2933, 2934, 2995, 2999): "Pull up over the part above" beside "Space above and below" of the part before.
// The editor's phone and the visitor page, side by side, at 390 and 1280.
// Expected values, from: S0, row 2933: the editor shows what the page shows; the control's own words, l3/container.ts "Pull up
// over the part above": the part lies over the one before it by the picked step (l3/options.ts: --lg-space-<step>).
import { mkdirSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { closePages, part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const packs = new Map<string, string>([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS]]);
const HOOK = "window.__LG_DYN__ && window.__LG_DYN__.register('b5', { boot(engine) { window.b5Engine = engine; } });";
describe("piece 6", () => {
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => { await browser?.close(); await closePages(); });

const withDyn = (node: Obj, dyn: Obj): Obj => ({ ...node, props: { ...node.props, dyn: { ...node.props?.dyn, ...dyn } } });
const ABOVE = "Words above the card", INSIDE = "Words inside the card";

/** The test funnel opens this screen for returning visitors only; that rule is taken off, as in helpers/dyn-look-p05-draw.ts. */
const visitorPage = (html: string) => html.replace(/(<script[^>]*id="lg-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, close: string) => {
  const config = JSON.parse(json);
  for (const screen of config.dyn?.quote?.flow?.screens ?? []) if (screen.show_when) {
    const rule = JSON.stringify(screen.show_when);
    for (const part of config.sections.find((s: Obj) => s.section_public_id === screen.section)?.components ?? []) if (JSON.stringify(part.conditional) === rule) delete part.conditional;
    delete screen.show_when;
  }
  return open + JSON.stringify(config).replaceAll("<", "\\u003c") + close;
}).replace("</body>", '<script defer src="/b5-hook.js"></script></body>');

/** How far the second part lies over the first one in px (negative = a gap). */
async function overlap(html: string, visitor: boolean, width: number, picture: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  try {
    await page.route("**/*", route => {
      const name = new URL(route.request().url()).pathname, file = name.split("/").pop()!;
      if (name === "/") return route.fulfill({ contentType: "text/html", body: visitor ? visitorPage(html) : html });
      const script = file === "b5-hook.js" ? HOOK : packs.get(file) ?? [...packs].find(([f]) => file.endsWith(".__HASH__.js") && f.startsWith(file.replace("__HASH__.js", "")))?.[1];
      if (script !== undefined) return route.fulfill({ contentType: "text/javascript", body: script });
      return /^(fetch|xhr|ping)$/.test(route.request().resourceType()) ? undefined : route.fulfill({ status: 404, body: "" });
    });
    await page.goto("https://b5.invalid/", { waitUntil: "load" });
    if (visitor) await page.evaluate(words => {
      const e = (globalThis as any).b5Engine;
      const index = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.textContent.includes(words));
      if (index < 0) throw new Error("the screen with the card is not on the visitor page");
      e.goTo(index);
    }, INSIDE);
    await page.waitForTimeout(1_200);
    const out = await page.evaluate(([above, inside]) => {
      const d = (globalThis as any).document;
      const leaf = (words: string) => [...d.querySelectorAll("p,div,span")].filter((el: any) => el.textContent.trim() === words && el.getClientRects().length).at(-1) as any;
      const one = leaf(above), words = leaf(inside), two = words?.closest(".lg-card-panel");
      if (!one || !two) return null;
      two.scrollIntoView({ block: "center" });
      const box = two.getBoundingClientRect();
      // `inside`: from the nearest box around both parts, for a pulled part that has nothing above it.
      let around = two.parentElement; while (!around.contains(one)) around = around.parentElement;
      return { over: Math.round(one.getBoundingClientRect().bottom - box.top), inside: Math.round(box.top - around.getBoundingClientRect().top) };
    }, [ABOVE, INSIDE] as const);
    if (process.env.B5_PICTURES) { mkdirSync(process.env.B5_PICTURES, { recursive: true }); await page.screenshot({ path: `${process.env.B5_PICTURES}/${picture}-${width}-${visitor ? "page" : "editor"}.png` }); }
    return out;
  } finally { await page.close(); }
}

const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const words = text(1, ABOVE), card: Obj = { ...part("part-card", 2) as Obj, children: [text(3, INSIDE)] };
const space = (node: Obj, step: string) => withDyn(node, { spacing: { space_above_below: step } });
const pull = (step: string, node = card) => withDyn(node, { pull_up: { step } });
const group = (serial: number, children: Obj[], props: Obj = {}): Obj => { const node = part("part-group", serial) as Obj; return { ...node, props: { ...node.props, ...props }, children }; };
const row = (node: Obj) => ({ ...node, layout: { ...node.layout, row: "row_b5" } });
const last = text(9, "Words after it");
const cases: [string, Obj[]][] = [
  ["nothing set above", [words, pull("lg")]],
  ...["sm", "md", "lg"].flatMap((step): [string, Obj[]][] => [
    [`Space above and below None above, pull-up ${step}`, [space(words, "none"), pull(step)]],
    [`Space above and below Medium above, pull-up ${step}`, [space(words, "m"), pull(step)]]]),
  // P01's points (row 2995) and S0's extra cases (row 2999).
  ["own space Large on the pulled part", [space(words, "m"), space(pull("lg"), "l")]],
  ["pulled part first, space below it", [pull("lg"), space(words, "m")]],
  ["pulled card in a Group with other spaced joints", [group(4, [words, pull("lg"), space(last, "none")])]],
];
// Here the editor draws the joint itself otherwise than the page, also without any pull-up: it doesn't take away the margin
// or gap that faces a part with its own space. So only the way the pull-up moves the card is compared (own row to S0).
const joints: [string, Obj[]][] = [
  ["pulled card with a width of its own", [space(words, "none"), { ...pull("lg"), layout: { width: "m" } }]],
  ["own space None on the pulled part", [words, space(pull("lg"), "none")]],
  ["pulled card in a Group", [group(4, [space(words, "none"), pull("lg"), last])]],
  ["pulled card first in a Group, space above the Group", [space(words, "none"), group(4, [pull("lg"), last])]],
  ["pulled card first in a Group with a setting of its own", [space(words, "none"), withDyn(group(4, [pull("lg"), last]), { limit: { max: 3 } })]],
  ["pulled card in a row, space above the row", [space(words, "none"), row(pull("lg")), row(last)]],
];
/** The same parts without the pull-up. */
const flat = (parts: Obj[]): Obj[] => parts.map(node => {
  const { pull_up: _out, ...dyn } = node.props?.dyn ?? {};
  return { ...node, props: { ...node.props, dyn }, ...(node.children && { children: flat(node.children) }) };
});
async function both(parts: Obj[], width: number, file: string) {
  const docs = await drawFourPlaces(lookFixture({ parts }), width);
  const editor = await overlap(docs.canvas, false, width, file), page = await overlap(docs.page, true, width, file);
  expect(editor, "both parts are drawn in the editor").not.toBeNull();
  expect(page, "both parts are drawn on the page").not.toBeNull();
  return { editor: editor!, page: page! };
}
for (const [name, parts] of cases) for (const width of WIDTHS) {
  it(`T458.3-13 order:165 009 ${name} page as the editor ${width}`, async () => {
    const { editor, page } = await both(parts, width, name.replace(/\W+/g, "-"));
    console.log("B5", name, width, JSON.stringify({ editor, page }));
    expect(page).toEqual(editor);
  }, 240_000);
}
for (const [name, parts] of joints) for (const width of WIDTHS) {
  it(`T458.3-13 order:165 009 ${name} pull-up displacement ${width}`, async () => {
    const file = name.replace(/\W+/g, "-"), now = await both(parts, width, file), without = await both(flat(parts), width, file + "-without");
    const moved = { editor: now.editor.over - without.editor.over, page: now.page.over - without.page.over };
    console.log("B5", name, width, JSON.stringify({ editor: now.editor.over, page: now.page.over, without: [without.editor.over, without.page.over], moved }));
    expect(moved.page).toBe(moved.editor);
  }, 240_000);
}

});

describe("piece 5", () => {
let editor: Editor;
beforeAll(async () => {
  editor = await startEditor();
  
  editor.page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
}, 300_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

async function type(entry: string, name: string, value: string) {
  const field = `[data-insp-control^="${entry}/"][data-insp-control$="/${name}"]`;
  const row = editor.page.locator(field).filter({ has: editor.page.locator("input") }).first();
  const tab = await row.evaluate(el => (el as any).closest("[data-insp-tab]")?.getAttribute("data-insp-tab"));
  if (tab) await editor.tab(tab);
  for (const closed = editor.page.locator(`details:not([open]):has(${field}) > summary:visible`); await closed.count(); ) await closed.first().click();
  const input = row.locator("input").first();
  await input.fill(value);
  await input.press("Tab");
}
const layout = (entry: string) => (editor.part(entry) as any).props?.dyn?.choice_look;
/** The part of the fixture with this answer layout and nothing else in the group. */
function store(entry: string, choice_look?: object) {
  const part = editor.part(entry) as any;
  part.props = { ...part.props, dyn: { ...part.props?.dyn, choice_look } };
  if (!choice_look) delete part.props.dyn.choice_look;
  if (!Object.keys(part.props.dyn).length) delete part.props.dyn;
  editor.setPart(entry, part);
}

for (const entry of ["part-multi-select", "part-choice"]) for (const width of [1280, 390]) {
  it(`T458.3-13 order:165 007 ${entry}: both heights stored, both cleared: Save works, ${width}`, async () => {
    store(entry, { min_height: 67, card_height: 67 });
    await editor.open(entry, width);
    await type(entry, "exact-card-height", "");
    await type(entry, "minimum-answer-height", "");
    await editor.save();
    expect(layout(entry)).toBeUndefined();
  }, 240_000);
  it(`T458.3-13 order:165 007 ${entry}: one height typed, saved, cleared: Save works, ${width}`, async () => {
    store(entry);
    await editor.open(entry, width);
    await type(entry, "minimum-answer-height", "67");
    await editor.save();
    expect(layout(entry)).toEqual({ min_height: 67 });
    await editor.open(entry, width);
    await type(entry, "minimum-answer-height", "");
    await editor.save();
    expect(layout(entry)).toBeUndefined();
  }, 240_000);
}

/** The settings of card 007's own Multi-select: a look of its own, emojis at the left, one answer per row; neutral words. */
const card007 = (part: any) => {
  const values = ["option_1", "option_2", "option_3", "option_4", "option_5"];
  return { ...part, required: true, answer_type: "array",
    choices: values.map((value, i) => ({ label: `Answer ${i + 1}`, value, analytics_id: value })),
    props: { min: 1, choice_text: { align: "left" }, dyn: { answer_order: { order: "as_listed" }, answer_motion: { picked: "tick_draws" }, motion: { enter: "fade_up" },
      choice_look: { min_height: 67, card_height: 67 }, answer_media: { place: "left", size: "s", items: Object.fromEntries(values.map(value => [value, { kind: "emoji", emoji: "⭐" }])) } } },
    design_overrides: { columns: 1, size: {} },
    look: { answer_list: { "place.gap": 8 }, answer_card: { "box.border.colour": "border", "box.border.style": "solid", "box.shadow.x": 0, "box.shadow.y": 2, "box.shadow.blur": 10,
      "box.shadow.spread": 0, "box.shadow.colour": "#1C2F4D1F", "box.corners.all": 18, "size.min_height": 52 }, answer_text: { "text.weight": 600, "text.size": 15 } } };
};
for (const width of [1280, 390]) it(`T458.3-13 order:165 007 card 007's own settings, both heights cleared: Save works, ${width}`, async () => {
  const entry = "part-multi-select";
  editor.setPart(entry, card007(editor.part(entry)));
  await editor.open(entry, width);
  await type(entry, "exact-card-height", "");
  await type(entry, "minimum-answer-height", "");
  await editor.save();
  expect(layout(entry)).toBeUndefined();
}, 240_000);
for (const width of [1280, 390]) it(`T458.3-13 order:165 007 card 007's own settings, a height typed, saved, cleared: Save works, ${width}`, async () => {
  const entry = "part-multi-select", node = card007(editor.part(entry));
  delete (node.props.dyn as any).choice_look;
  editor.setPart(entry, node);
  await editor.open(entry, width);
  await type(entry, "minimum-answer-height", "67");
  await editor.save();
  expect(layout(entry)).toEqual({ min_height: 67 });
  await editor.open(entry, width);
  await type(entry, "minimum-answer-height", "");
  await editor.save();
  expect(layout(entry)).toBeUndefined();
}, 240_000);

for (const width of [390, 1280]) {
  it(`T458.3-13 order:165 007 longest answer saved and redrawn ${width}`, async () => {
    const entry = "part-multi-select";
    const seed = card007(editor.part(entry));
    seed.choices[0]!.label = "I would like to learn more about all the available options before deciding";
    editor.setPart(entry, seed);
    await editor.open(entry, width);
    await type(entry, "exact-card-height", "96");
    await editor.save();
    await editor.open(entry, width);
    const stored = layout(entry);
    const field = editor.page.locator("[data-insp-control$='/exact-card-height']").filter({ has: editor.page.locator("input") }).first();
    const tab = await field.evaluate(el => (el as any).closest("[data-insp-tab]")?.getAttribute("data-insp-tab"));
    if (tab) await editor.tab(tab);
    for (const closed = editor.page.locator("details:not([open]):has([data-insp-control$='/exact-card-height']) > summary:visible"); await closed.count();) await closed.first().click();

    const shown = await editor.page.locator("[data-insp-control$='/exact-card-height'] input:visible").first().inputValue();
    requireNone("Set exact card height and reload", stored?.card_height === 96 && shown === "96" ? [] :
      [JSON.stringify(stored) + " shown " + shown], "96 stored and shown");
  }, 240_000);
  it(`T458.3-13 order:165 009 card width words ${width}`, async () => {
    await editor.open("part-card", width);
    const page = editor.page;
    const row = page.locator("[data-insp-entry='part-card'] [data-insp-tab]").filter({ hasText: /bleed|edge to edge/i }).first();
    const tab = await row.getAttribute("data-insp-tab");
    if (tab) await editor.tab(tab);
    for (const summary of await row.locator("details:not([open]) > summary").all()) if (await summary.isVisible()) await summary.click();
    const words = await row.innerText();
    requireNone("Open card width", /edge.to.edge/i.test(words) ? [] : [words], "Edge to edge in plain words");
  }, 240_000);
  it(`T458.3-13 order:165 007 longest answer panel design ${width}`, async () => {
    const entry = "part-multi-select";
    const part = card007(editor.part(entry));
    part.choices[0]!.label = "I would like to learn more about all the available options before deciding";
    editor.setPart(entry, part);
    await editor.open(entry, width);
    await type(entry, "exact-card-height", "96");
    const root = "[data-insp-entry='" + entry + "']";
    const issues = [...await judge(editor.page, { root, panelSpacing: true }), ...twice(await labels(editor.page, root))];
    await picture(editor.page, "T458-007-" + width);
    requireNone("Open answer style", issues.map(i => i.rule + " " + i.says), "approved CMS design");
  }, 240_000);
}
});
