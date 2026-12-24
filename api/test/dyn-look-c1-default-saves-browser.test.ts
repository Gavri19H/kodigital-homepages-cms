// The controls dyn-look-c1-default-saves names, pressed in the real editor: a setting, Save, its default, Save, loaded again.
import { afterAll, beforeAll, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { find, openAsold, parse, plainPart, type Stored } from "./helpers/dyn-look-p05-asold";

const CONTROLS: [id: string, first: string, pick: string][] = [
  ["part-address/animation/when-the-answer-is-wrong", "Shake", "None"],
  ["part-address/animation/when-the-lookup-fills-the-boxes", "Fade", "None"],
  ["part-dropdown/animation/when-the-list-opens", "Slide down", "None"],
  ["part-group/animation/parts-inside-appear", "One by one", "All at once"],
  ["part-card/animation/parts-inside-appear", "One by one", "All at once"],
  ["part-yes-no/style/look", "Stacked", "Side by side"],
  ["part-picture-answers/style/card-shadow", "None", "Funnel default"],
  ["part-button/style/more-style/width-in-its-row", "Small", "Auto"],
];
let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

it.each(CONTROLS.flatMap(([id, first, pick]) => [390, 1280].map(width => ({ id, first, pick, width }))))("$id at $width: $first, then $pick, saves", async ({ id, first, pick, width }) => {
  const { world: w, press } = proof, row = MAP_ROWS.find(r => r.control === id)!, start = structuredClone(w.read(row.entry)), content = parse(start.section.content_json);
  const at = find(content.components, row.entry)!, qid = String(at.list[at.index]!.question_id);
  at.list[at.index] = { ...plainPart(row.entry, at.list[at.index]!), question_id: qid };
  start.section.content_json = JSON.stringify(content);
  await w.stored(row.entry, start, async () => {
    const save = async (from: Stored, option: string) => {
      const page = await press.openControl(row, from, qid);
      await page.setViewportSize({ width, height: 2000 }); // one page is used again for all
      const shows = await press.setValue(page, row, { option, writes: [] });
      if (!shows) return null;
      const loaded = page.waitForEvent("load"); // a good save opens the section again
      loaded.catch(() => {});
      const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), page.locator("#lg-section-save").first().click()]);
      const said = `${reply.status()} ${reply.ok() ? "" : (await reply.text()).slice(0, 300)}`.trim();
      if (reply.ok()) await loaded;
      return said;
    };
    expect(await save(w.read(row.entry), first), first).toBe("200");
    expect(await save(w.read(row.entry), pick), pick).toBe("200");
    const again = await press.openControl(row, w.read(row.entry), qid);
    expect(await press.setValue(again, row, { option: pick, writes: [] }), `${pick} is what the panel shows after a reload`).toBeNull();
  });
}, 90_000);

it.each([390, 1280])("Button at %i: Small, saved; then → 4 px on the canvas and Auto: the move is stored and drawn", async width => {
  const { world: w, press } = proof, row = (id: string) => MAP_ROWS.find(r => r.control === `part-button/style/more-style/${id}`)!;
  const size = row("width-in-its-row"), nudge = row("fine-tune-position-up-to-48-px-each-way"), start = structuredClone(w.read("part-button")), content = parse(start.section.content_json);
  const at = find(content.components, "part-button")!, qid = String(at.list[at.index]!.question_id);
  at.list[at.index] = { ...plainPart("part-button", at.list[at.index]!), question_id: qid, layout: { width: "s" } };
  start.section.content_json = JSON.stringify(content);
  await w.stored("part-button", start, async () => {
    const page = await press.openControl(size, w.read("part-button"), qid);
    await page.setViewportSize({ width, height: 2000 });
    await press.rowOn(page, nudge.control).getByText("→ 4 px", { exact: true }).click();
    expect(await press.setValue(page, size, { option: "Auto", writes: [] }), "Auto was not chosen before").not.toBeNull();
    const loaded = page.waitForEvent("load");
    loaded.catch(() => {});
    const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), page.locator("#lg-section-save").first().click()]);
    expect(`${reply.status()} ${reply.ok() ? "" : await reply.text()}`.trim()).toBe("200");
    await loaded;
    const saved = find(parse(w.read("part-button").section.content_json).components, "part-button")!;
    expect(saved.list[saved.index]!.layout).toEqual({ nudge_x: 4 });
  });
}, 90_000);
