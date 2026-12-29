// T384. One independent T308 world per piece. Keep CSV identities even for
// whole-part cases, where several controls contribute to the same result.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./helpers/dyn-t308-page";
import { settings, exercise, type Session } from "./helpers/dyn-t384-settings";

for (let piece=1; piece<=19; piece++) {
  const category=[4,7,12,14];
  const group=piece<=15?piece:category[piece-16]!;
  const rows = settings.filter(row => row.piece === group);
  describe.sequential(`piece ${piece}`, () => {
    let w: World;
    beforeAll(async () => { w = await world([...new Set(rows.map(row => row.entry)), ...(group===8?["part-checkout"]:[])]); }, 120_000);
    afterAll(async () => { await w?.close(); }, 60_000);
    for (const width of category.includes(group)?[piece<=15?390:1280]:[390,1280]) {
      const session: Session = {};
      for (const row of rows) {
        it(`${row.id} ${width}`, async () => {
          await exercise(w, session, row, width);
        }, 600_000);
      }
    }
  });
}
