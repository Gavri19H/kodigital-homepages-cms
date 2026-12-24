// One small screen in the four places, with a progress style, its hide list and the vertical position of every screen.
import { drawFourPlaces, lookFixture } from "./dyn-look-places";
import { PLACES, setup } from "./dyn-look-check7-pages";

export { PLACES };
const parts = [{ type: "ContinueButton", question_id: "q_b1", props: { label: "Continue" } }];

export async function drawPlaces(o: { progress: object; centred?: boolean; hideOn?: string[];
  steps?: { label: string; screens: string[] }[]; counter?: object; back?: object }) {
  const { db } = await setup();
  const rows = db.prepare("SELECT id, design_overrides_json AS v FROM leadgen_sections").all() as { id: number; v: string | null }[];
  // As the editor saves it (widgets/flow-settings.ts collectProgress): with named steps in their own list.
  const settings = { ...((o.counter || (o.hideOn && !o.steps)) && { counter: { hide_on: [], ...(o.hideOn && { bar_hide_on: o.hideOn }), ...o.counter } }),
    ...(o.steps && { sections: { segments: o.steps, hide_on: o.hideOn ?? [], hide_unmapped: false } }) };
  db.prepare("UPDATE leadgen_sections SET design_overrides_json=?").run(o.centred ? '{"verticalAlign":"center"}' : null);
  try {
    return await drawFourPlaces(lookFixture({ parts, quoteAreas: [{ area: "progress", settings }],
      frame: { header: { enabled: true }, progress: { position: "under_header", width: "content", ...o.progress }, back: o.back ?? { position: "below_card" } } }), 390);
  } finally {
    for (const { id, v } of rows) db.prepare("UPDATE leadgen_sections SET design_overrides_json=? WHERE id=?").run(v, id);
  }
}
