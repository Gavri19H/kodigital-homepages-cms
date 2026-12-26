import { it } from "vitest";
import { picture } from "./helpers/cms-design";
import { byEdit, panel, pick, say, startWorld } from "./helpers/dyn-t117-editor";
for (const width of [390, 1280]) it(`probe ${width}`, { timeout: 120_000 }, async () => {
  const w = await startWorld(width); await byEdit(w);
  for (const l of ["Pages", "First page"]) { await pick(w.page, "Screens", l); await picture(w.page, "hand-" + l.replace(" ", "")); say(width + " " + l, (await panel(w.page)).slice(0, 700)); say("at", await w.page.evaluate("[location.hash, scrollY, document.activeElement?.outerHTML.slice(0, 160)]")); }
  await w.close();
});
