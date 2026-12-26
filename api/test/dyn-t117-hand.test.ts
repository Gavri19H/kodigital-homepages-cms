import { it } from "vitest";
import { picture } from "./helpers/cms-design";
import { byEdit, panel, press, say, settle, startWorld } from "./helpers/dyn-t117-editor";
for (const width of [390, 1280]) it(`old ${width}`, { timeout: 120_000 }, async () => {
  const w = await startWorld(width); await byEdit(w); const seen: string[] = [];
  for (const l of ["Pages and places", "Shared first page"]) { await press(w.page, l); await settle(w.page); await picture(w.page, "old-" + l.slice(0, 5)); seen.push(await panel(w.page)); }
  say(width + " old Pages = First page", seen[0] === seen[1]); await w.close();
});
