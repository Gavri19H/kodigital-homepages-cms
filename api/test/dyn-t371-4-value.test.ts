import { describe } from "vitest";
import type { Tab } from "./helpers/t39-stage";
import { answerBox, choices, dot, edit, entry, name, same, settle, show } from "./helpers/dyn-t359-a";
import { visible } from "./helpers/dyn-t359-b";
import { history } from "./helpers/dyn-t359-e";
import { refresh, row, travel, type Trial } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

type Field = "label" | "value";

async function answerField(p: Tab, i: number, field: Field) {
  const label = answerBox(p, i);
  if (field === "label") return label;
  await label.click(); await settle(p);
  const values = entry(p).locator('[data-choice-field="value"]');
  const input = await values.count() === 1 ? values : values.nth(i);
  await show(p, input);
  return input.filter({ visible: true });
}

async function read(p: Tab, field: Field) {
  await choices(p);
  const labels = visible(entry(p), '[data-choice-field="label"]');
  same("two answers", await labels.count(), 2);
  const pair = [];
  for (const i of [0, 1]) pair.push(await (await answerField(p, i, field)).inputValue());
  return pair;
}

async function change(p: Tab, field: Field, i: number, text: string) {
  const input = await answerField(p, i, field);
  await input.fill(text); await input.blur(); await settle(p);
}

async function undoAnswer(t: Trial, key: string, field: Field, otherIndex: number, redo: boolean) {
  const { p } = t;
  const [first, second, mine, theirs] = field === "value"
    ? ["car", "train", "road", "rail"] as const
    : ["Car", "Train", "Bus", "Tram"] as const;
  const original = [first, second], local = [mine, second];
  const both = otherIndex === 0 ? [theirs, second] : [mine, theirs];
  const undone = otherIndex === 0 ? both : [first, theirs];
  const stored = () => t.parts().find(x => x.question_id === "choice")!.choices
    .map((x: Record<Field, string>) => x[field]);
  const state = async () => ({
    shown: await read(p, field), stored: stored(),
    name: await name(p).inputValue(), storedName: t.section().section_name
  });
  const expected = (shown: string[], store = shown) => ({
    shown, stored: store, name: "Pond", storedName: "Pond"
  });

  same("initial answers", [await read(p, field), stored()], [original, original]);
  await change(p, field, 0, mine); await t.confirm();
  same("Car saved here", stored(), local);
  await t.other(async q => {
    same("other window reads Car", await read(q, field), local);
    await change(q, field, otherIndex, theirs);
  }, async q => same("other window after Save", await read(q, field), both));
  same("after other Save", stored(), both);
  await edit(p, { name: "Pond" }); await t.confirm();
  same("after saving name", await state(), expected(both));

  await history(p, "Undo");
  const indicator = await dot(p, otherIndex === 1);
  const afterUndo = await state();
  await picture(p, key);
  same("Undo " + field, { ...afterUndo, indicator },
    { ...expected(undone, both), indicator: "" });
  if (redo) {
    await history(p, "Redo");
    same("Redo " + field, [await dot(p, false), await state()], ["", expected(both)]);
  } else if (otherIndex === 1) {
    await t.confirm();
    same("saved Undo", await state(), expected(undone));
  }
  await refresh(p);
  same("after reload", await state(), expected(redo ? both : undone));
}

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const [key, title, field, index, redo] of [
    ["T371.2-3", "Undo Car's saved value keeps Train's rail", "value", 1, false],
    ["T371.2-3-redo", "Redo restores road and keeps rail", "value", 1, true],
    ["T371.2-4", "Undo Bus keeps Tram", "label", 1, false],
    ["T371.2-5", "Undo keeps the other window's rail on Car", "value", 0, false],
    ["T371.2-5-label", "Undo keeps the other window's Tram on Car", "label", 0, false],
  ] as const) {
    row(key, width, title, s => travel(s, 2), t => undoAnswer(t, key, field, index, redo));
  }
});
