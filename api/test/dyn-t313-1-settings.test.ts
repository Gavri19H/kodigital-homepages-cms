// T313.1/2. Each tuple keeps its order number and map key even when two keys
// exercise the same control. Values are in panel order, null means omission.
import { afterAll, beforeAll, describe, it } from "vitest";
import { Session, type Setting } from "./helpers/dyn-t313-settings";

const media = "style/pictures-and-icons-on-the-answers/";
const motion = "animation/when-an-answer-is-";
const table: Setting[] = [];
for (const [part, cases] of [
  ["choice", [
    "1-3 P02:ST-062", "1-4 P02:U085", "1-7 P04:U098", "1-8 P03:U077",
    "1-9 P03:B103", "1-11 P05:CAT-12", "1-16 P03:B107", "1-19 P03:U078",
    "1-20 P02:B104", "1-21 P03:U089", "1-22 P03:U087", "1-25 P04:B108", "1-26 P04:B109",
  ]],
  ["multi-select", [
    "1-27 P02:U257", "1-28 P04:U271", "1-29 P03:U247", "1-30 P03:U258",
    "1-32 P05:CAT-35", "1-36 P03:U248", "1-38 P03:U261", "1-39 P03:U259",
    "1-42 P04:U272", "1-43 P04:U273",
  ]],
  ["picture-answers", [
    "2-44 P02:U289", "2-45 P04:U310", "2-46 P03:U280", "2-48 P05:CAT-39",
    "2-54 P05:U297", "2-56 P03:U281", "2-58 P02:U300", "2-59 P03:U292",
    "2-60 P02:U296", "2-61 P03:U290", "2-65 P04:U311", "2-66 P04:U312",
  ]],
] as const) {
  const picture = part === "picture-answers";
  const first = part === "choice" ? 1 : picture ? 7 : 4;
  // CAT is a part inventory, not a setting id. Exercise the previously untried
  // control identified in the order for that part, alongside its named rows.
  const add = (offset: number, keys: string, measure: Setting["measure"], id: string,
    path: string, choices: Setting["choices"], older: Setting["older"]) => {
    for (const key of keys.split(" ")) {
      const name = cases.find(c => c.endsWith(":" + key));
      if (name) table.push({ name: "T313." + name, part, piece: first + offset, measure,
        control: "part-" + part + "/" + id, path, choices, older });
    }
  };
  const dyn = "props.dyn.", look = dyn + "choice_look.", images = dyn + "answer_media.";
  add(0, "ST-062 U085 U257 U289", "align", "style/answer-text", "props.choice_text.align",
    { Left: "left", Centre: "center", Right: "right" }, "right");
  add(0, "B103 U258", "circle", "style/circle-side", look + "circle_side", { Left: null, Right: "right" }, "right");
  add(0, "CAT-12 CAT-35", "diameter", "style/circle-size", look + "circle_size", { "18": 18, "26": 26, "": null }, 22);
  add(0, "CAT-39", "band", "style/band-colour-when-picked", "dyn.card_look.selected_band",
    { accent: "accent", brand_primary: "brand_primary", "Same as the band": null }, "accent");
  add(0, "U297", "label", "style/label-style", "dyn.card_look.label",
    { Plain: "plain", Pill: "pill", Band: "band" }, "pill");
  add(0, "U296", "shape", "style/picture-shape", "dyn.card_look.picture",
    { Square: "square", Rounded: "rounded", Round: "round", Raised: "round_pop" }, "rounded");
  add(1, "U077 U247 U280", "columns", "style/answers-per-row", "design_overrides.columns",
    { "1": 1, "2": 2, "3": 3, "4": 4, "5": 5 }, 2);
  add(1, "U078 U248 U281", "phones", "style/on-phones", look + "phone_cols",
    { "Same as above": null, "1 per row": 1, "2 per row": 2 }, 2);
  add(1, "U087 U259 U290", "place", media + "place", images + "place",
    { Left: "left", Right: "right", Top: "top", Background: "background" }, "right");
  add(1, "U089 U261 U292", "edge", media + "picture-reaches-the-card-edge", images + "bleed",
    { Off: null, On: true }, true);
  add(2, "B104 U300", "fit", (picture ? "style/" : media) + "picture-fit",
    picture ? "props.image_fit" : dyn + "answer_style.fit",
    { "Fill and crop": picture ? "cover" : null, "Show whole picture": "contain" }, "contain");
  add(2, "U098 U271 U310", "reveal", "animation/answers-come-in", dyn + "limit.reveal",
    { "All together": null, "One after another": "one_by_one" }, "one_by_one");
  add(2, "B107", "gap", "animation/gap-between-answers", dyn + "limit.gap_s",
    { "0.2": 0.2, "0.7": 0.7, "": null }, 0.5);
  add(2, "B108 U272 U311", "picked", motion + "picked", dyn + "answer_motion.picked",
    { None: "none", Pop: "pop", "Tick draws in": "tick_draws",
      [picture ? "Zoom the photo" : "Glow"]: picture ? "zoom_the_photo" : "glow" }, "pop");
  add(2, "B109 U273 U312", "wrong", "animation/when-the-answer-is-wrong", dyn + "answer_motion.wrong",
    { None: "none", Shake: "shake" }, "shake");
  if (cases.some(c => !table.some(row => row.name === "T313." + c))) throw Error("Incomplete T313 table for " + part);
}

for (let piece = 1; piece <= 9; piece++) describe.sequential("piece " + piece, () => {
  const rows = table.filter(r => r.piece === piece);
  let session: Session | undefined;
  let problem: unknown;
  beforeAll(async () => {
    try { session = await Session.start(rows[0]!.part); } catch (error) { problem = error; }
  }, 240_000);
  afterAll(async () => { await session?.close(); }, 60_000);
  for (const row of rows) for (const width of [390, 1280]) {
    it(row.name + " " + width, async () => {
      if (!session) throw Error(row.name + " pressed=setup stored=? canvas=? visitor=? " + String(problem).split("\n")[0]);
      await session.exercise(row, width);
    }, 150_000);
  }
});
