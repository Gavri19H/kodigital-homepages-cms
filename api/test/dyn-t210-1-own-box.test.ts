// T210.1, the set-up first: one picture of the open Accent menu.
import { afterEach, describe, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { MIDDLE, folds, open, read, start, type World } from "./helpers/dyn-t210-page";
let w: World;
afterEach(async () => { await w?.close(); });
for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T210.1 set-up ${width}`, { timeout: 240_000 }, async () => {
    w = await start(width); const page = w.page, y = await open(page, "Accent", width < 900 ? MIDDLE : null); await picture(page, "themes-accent"); const r = await read(page, "Accent"); process.stdout.write(`before ${y}; ${JSON.stringify(r)}\n`);
    await page.keyboard.press("Escape"); await folds(page); await open(page, "Soft fill", width < 900 ? MIDDLE : null); await picture(page, "themes-colour"); process.stdout.write(JSON.stringify(await read(page, "Soft fill")) + "\n");
    await page.evaluate(`document.fonts.size`).then(n => process.stdout.write(`fonts ${n}, touch ${width}\n`));
  });
});
