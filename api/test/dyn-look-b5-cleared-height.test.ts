import { chooseElement, openParents } from "./helpers/part-style";
// B5, card 007 (REQUESTS rows 2880 (3), 2933, 2934): heights of the answers that are cleared again must never block Save.
// Expected values, from: S0, row 2933 ("where Save is blocked ... breaks the goal itself"); l2/choice-look.ts: an answer layout
// without a setting is no answer layout, so nothing of it may be stored. The steps are card 007's own, way B (w1-tests-3, 24 Dec):
// a Multi-select with both heights stored as 67, both cleared one after the other, then Save. In the real editor, 390 and 1280.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

let editor: Editor;
beforeAll(async () => {
  editor = await startEditor();
  editor.page.setDefaultTimeout(60_000);
  editor.page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
}, 300_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

async function type(entry: string, name: string, value: string) {
  const field = `[data-insp-control^="${entry}/"][data-insp-control$="/${name}"]`;
  const row = editor.page.locator(field).filter({ has: editor.page.locator("input") }).first();
  const style = editor.page.locator(`[data-insp-entry="${entry}"]:visible [data-insp-tab="Style"]`);
  if (!await style.isVisible()) await editor.tab("Style");
  // T362: Answer card folds empty shortcuts into the look. Answer text
  // releases the original choice_look fields, including an empty minimum.
  await chooseElement(style, "answer_text");
  await openParents(row);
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
  it(`${entry}: both heights stored, both cleared: Save works, ${width}`, async () => {
    store(entry, { min_height: 67, card_height: 67 });
    await editor.open(entry, width);
    await type(entry, "exact-card-height", "");
    await type(entry, "minimum-answer-height", "");
    await editor.save();
    expect(layout(entry)).toBeUndefined();
  }, 240_000);
  it(`${entry}: one height typed, saved, cleared: Save works, ${width}`, async () => {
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
for (const width of [1280, 390]) it(`card 007's own settings, both heights cleared: Save works, ${width}`, async () => {
  const entry = "part-multi-select";
  editor.setPart(entry, card007(editor.part(entry)));
  await editor.open(entry, width);
  await type(entry, "exact-card-height", "");
  await type(entry, "minimum-answer-height", "");
  await editor.save();
  expect(layout(entry)).toBeUndefined();
}, 240_000);
for (const width of [1280, 390]) it(`card 007's own settings, a height typed, saved, cleared: Save works, ${width}`, async () => {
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
