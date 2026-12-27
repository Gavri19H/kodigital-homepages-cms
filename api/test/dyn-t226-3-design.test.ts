import { describe, it } from "vitest";
import { animation, openEditor, timing, readRow, readLine, visit, world } from "./helpers/dyn-t226-page";
import { picture } from "./helpers/cms-design";

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`Design panel-timing-starts ${width}`, async () => {
    const w = await world(["part-button"], width === 390);
    try {
      const one = w.parts.get("part-button")!, p = await openEditor(w.s, one, width);
      await animation(p, one.q); console.log("LINE", JSON.stringify(await readLine(p)));
      await picture(p as never, "panel-animation");
      await timing(p); console.log("ROW", JSON.stringify(await readRow(p)));
      await picture(p as never, "panel-timing-starts");
      const v = await visit(w, one, width); delete v.png; console.log("VISIT", JSON.stringify(v));
    } finally { await w.close(); }
  }, 240_000);
});
