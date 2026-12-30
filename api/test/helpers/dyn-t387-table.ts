// T387: the sixteen settings of the question parts. One file per part and width, each with a world of its own.
import { afterAll, beforeAll, describe, it } from "vitest";
import { Session, type Setting } from "./dyn-t387-settings";

const animation = "animation/when-the-";
const valid = [animation + "answer-is-valid", "answer_motion.valid",
  { None: "none", "Tick appears": "tick_appears" }, "tick_appears", "tick"] as const;
const wrong = [animation + "answer-is-wrong", "answer_motion.wrong",
  { None: "none", Shake: "shake" }, "shake", "shake"] as const;
const look = ["style/look", "field_appearance.look",
  { "Label above": "above", "Label inside": "inside", "Box only": "box", Underline: "underline" },
  "inside", "field"] as const;
const phoneLook = [look[0], look[1], { ...look[2], "Label above": "label_above", "Label inside": "label_inside" },
  "label_inside", "field"] as const;
const layout = ["style/layout", "input_look.name_layout",
  { "Side by side": "side_by_side", Stacked: "stacked" }, "stacked", "layout"] as const;
const lookup = [animation + "lookup-fills-the-boxes", "answer_motion.lookup_fills_boxes",
  { None: "none", "Fill in one by one": "one_by_one", Fade: "fade" }, "one_by_one", "fill"] as const;
function row(key: string, part: string, [id, path, choices, older, measure]:
  typeof valid | typeof wrong | typeof look | typeof phoneLook | typeof layout | typeof lookup): Setting {
  return { name: "T387." + key, part: "part-" + part, control: "part-" + part + "/" + id,
    path: "props.dyn." + path, choices, older, measure };
}
export const table = [
  row("1-1 P04:B359", "name", valid),
  row("1-2 P04:B360", "name", wrong),
  row("1-3 P05:CAT-36", "name", look),
  row("1-4 P03:B348", "name", layout),
  row("2-5 P04:B028", "address", wrong),
  row("2-6 P05:CAT-02", "address", look),
  row("2-7 P04:B027", "address", lookup),
  row("3-8 P04:B400", "phone", valid),
  row("3-9 P04:B401", "phone", wrong),
  row("3-10 P05:CAT-38", "phone", phoneLook),
  row("4-11 P04:B615", "zip", valid),
  row("4-12 P04:B616", "zip", wrong),
  row("4-13 P05:CAT-61", "zip", look),
  row("5-14 P04:B041", "amount", valid),
  row("5-15 P04:B042", "amount", wrong),
  row("5-16 P05:CAT-03", "amount", valid),
];
/** All rows of one part at one width. */
export const t387 = (part: string, width: 390 | 1280) => describe.sequential(width + "px", () => {
  const rows = table.filter(r => r.part === "part-" + part);
  let session: Session | undefined;
  let problem: unknown;
  beforeAll(async () => {
    try { session = await Session.start(rows); } catch (error) { problem = error; }
  }, 600_000);
  afterAll(async () => { await session?.close(); }, 60_000);
  for (const row of rows) it(row.name + " " + width, async () => {
    if (!session) throw Error(row.name + " pressed=setup stored=? canvas=? visitor=? " + String(problem).split("\n")[0]);
    await session.exercise(row, width);
  }, 600_000);
});
