// T325.2, After 1 and 2: what Save on top and the Saves below say.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { goTo, inventory, openStage, picture, say, world, type Stage } from "./helpers/dyn-t325b";
import { openAt } from "./helpers/dyn-t325-pieces-b";

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("%ipx", width => {
  let stage: Stage;
  beforeAll(async () => { stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 60_000);
  afterAll(async () => { await stage?.close(); });

  it("0 every place opens", async () => {
    const w = await world(stage), bad: string[] = [];
    const p = await openAt(stage, w.url, width, "text=Launch");
    for (const over of ["Screens", "Look", "Logic", "Data", "Launch"]) {
      try {
        await goTo(p, over);
        const row: string[] = await p.locator(".lg-qrow .lg-qtab").filter({ visible: true }).allInnerTexts();
        for (const under of row.length ? row.map(r => r.trim()) : [""]) {
          if (under) await goTo(p, over, under);
          await picture(p, `place-${width}-${over}-${under}`.replace(/[^\w-]+/g, "_"));
          say(`places-${width}.txt`, `\n== ${over} / ${under}\n` + (await inventory(p)).join("\n"));
        }
      } catch (e) { bad.push(`${over}: ${String(e).slice(0, 300)}`); }
    }
    expect(bad).toEqual([]);
  }, 170_000);
});
