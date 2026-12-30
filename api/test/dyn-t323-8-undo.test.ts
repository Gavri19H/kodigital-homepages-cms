import { afterEach, describe, expect, it } from "vitest";
import { openKit } from "./helpers/t02-nothing-lost";
import { Funnel, Lines, WIDTHS, setting, type Kit } from "./helpers/dyn-t323-screens";

let kit: Kit | undefined;
afterEach(async () => { await kit?.close(); kit = undefined; }, 60_000);

for (const width of WIDTHS) describe(`${width}px`, () => {
  for (const { name } of setting("background").choices) {
    it(`Undo and Redo of Header keep Back and the unfinished Background choice ${name} ${width}`, async () => {
      kit = await openKit({ hasTouch: width === 390 });
      const f = await Funnel.make(kit, width, {}), say = new Lines("T323.1-3", width);
      await f.open();
      await f.settings();
      const back = setting("back-button").choices[0]!, header = setting("header").choices[0]!;
      await f.pick(say, "back-button", back);
      await f.press(f.row("background").getByRole("button", { name, exact: true }));
      await f.pick(say, "header", header);
      const shown = () => Promise.all(["back-button", "background", "header"].map(key => f.says(key)));
      expect(await shown()).toEqual([back.name, name, header.name]);
      for (const way of ["undo", "redo"] as const) {
        expect((await f.step(way, "header")).no).toBe("");
        expect.soft(await shown(), way).toEqual([back.name, name, way === "undo" ? "Theme" : header.name]);
      }
      say.end();
    }, 90_000);
  }
});
