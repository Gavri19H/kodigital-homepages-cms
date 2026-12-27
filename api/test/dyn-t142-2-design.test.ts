import { describe, it } from "vitest";
import { applyNick, keep, plan, readStart, saveAt, spring, visible } from "./helpers/dyn-t142-page";
import { picture } from "./helpers/cms-design";

for (const width of [390, 1280]) describe(width + "px", () => {
  it("T142 set-up: Spring with Pine and Start, nick typed", async () => {
    const w = await spring(width, async (name, p) => { await picture(p, name); keep(`${name}-${width}.txt`, await p.locator("body").ariaSnapshot()); });
    try {
      await applyNick(w.p, async (name, p) => { await picture(p, name); keep(`${name}-${width}.txt`, await p.locator("body").ariaSnapshot()); });
      await picture(w.p, "typed");
      const outer = (l: any) => l.evaluateAll((es: any[]) => es.map(e => e.outerHTML.slice(0, 600)));
      keep(`typed-${width}.json`, JSON.stringify({ below: await outer(saveAt(w.p, "Save")), settings: await outer(saveAt(w.p, "Save settings")),
        around: await outer(saveAt(w.p, "Save settings").first().locator("xpath=ancestor::*[2]")), foot: await outer(saveAt(w.p, "Save").first().locator("xpath=..")),
        head: await outer(visible(w.p, ".lg-editor-head")), start: await readStart(w.p), puts: w.puts, plans: await plan(w.p).count() }, null, 1));
    } finally { await w.close(); }
  }, 90_000);
});
