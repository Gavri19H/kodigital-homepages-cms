// By hand at 390 and 1280: the refusal in the section editor and on the funnel page, with pictures. Throwaway.
import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, it } from "vitest";
import { close, funnelLook, openWindow, pick, place, save, shows, start, themeLook, type Kit, type Win } from "./helpers/dyn-t53-two";
let kit: Kit;
beforeAll(async () => { kit = await start(); }, 60_000);
afterAll(() => kit?.close());
const folder = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
const pic = async (w: Win, name: string) => { mkdirSync(folder, { recursive: true }); await w.page.screenshot({ path: `${folder}/${name}.png` }); };
for (const where of ["section", "funnel"] as const) for (const width of [1280, 390]) it(`${where} ${width}`, async () => {
  const at = await place(kit), a = await openWindow(kit, at, where, "A"), b = await openWindow(kit, at, where, "B", undefined, width);
  await pick(a, { style: "Solid", corners: "Pill" }); await save(a);
  await pick(b, { style: "Outline" }); await pic(b, `${where}-${width}-1-picked`);
  const s = await save(b);
  await pic(b, `${where}-${width}-2-refused`);
  const said = b.page.locator("body *").filter({ hasText: /Someone else changed/ }).last();
  const box = await said.boundingBox();
  console.log(`T53 row HAND ${where} ${width} | ${JSON.stringify(s.refused)} | the sentence at ${JSON.stringify(box)}, window shows ${JSON.stringify(await shows(b))}`);
  await said.scrollIntoViewIfNeeded(); await pic(b, `${where}-${width}-3-the-sentence`);
  const n = await save(b);
  await pic(b, `${where}-${width}-4-after-the-new-press`);
  console.log(`T53 row HAND ${where} ${width} | after a new press ${JSON.stringify(n.fresh)} | stored ${JSON.stringify(where === "section" ? await themeLook(kit, at) : await funnelLook(kit, at))}, window shows ${JSON.stringify(await shows(b))}`);
  await close(a, b);
}, 120_000);
