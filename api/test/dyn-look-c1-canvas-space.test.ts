// ST-218: "Space above and below" of a headline and of the part under it. The canvas shows the gap a visitor gets: while the press isn't saved
// yet, and after it is saved and loaded again. Pressed in the real editor; the visitor's page is the measure and is not changed by this.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Frame, Page } from "playwright";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { find, openAsold, parse, WIDTHS, type Obj, type Stored } from "./helpers/dyn-look-p05-asold";

const ENTRY = "part-headline", SPACE = "style/more-placement/space-above-and-below-overrides-the-section-gap", UNDER = "q_space_under";
const row = (entry: string) => MAP_ROWS.find(r => r.control === `${entry}/${SPACE}`)!;
let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

/** From the headline's words to the words under it, and the space above the headline inside its section, in px of the document itself. */
const GAPS = (head: string) => `(() => { const box = id => { const e = document.querySelector('[data-question-id="' + id + '"],[data-lg-dyn-id="' + id + '"]'); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
  const a = box(${JSON.stringify(head)}), b = box(${JSON.stringify(UNDER)}); return a && b ? Math.round(b.top - a.bottom) : null; })()`;
/** Two equal readings, a drawing apart: the canvas draws again after every change. */
async function atRest(read: () => Promise<number | null>): Promise<number> {
  let last: number | null = null, same = 0;
  for (let i = 0; i < 40; i++) {
    const now = await read().catch(() => null);
    same = now !== null && now === last ? same + 1 : 0;
    if (same === 4) return now!;
    last = now;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`it doesn't come to rest: ${last}`);
}
async function canvas(page: Page, head: string, width: number): Promise<number> {
  await page.locator(`[data-canvas-viewport="${width === 390 ? "mobile" : "desktop"}"]`).first().evaluate(e => (e as unknown as { click(): void }).click());
  const frame = await (await page.waitForSelector("#lg-studio-canvas-frame", { state: "attached" })).contentFrame() as Frame;
  return atRest(() => frame.evaluate(GAPS(head)) as Promise<number | null>);
}
async function visitor(s: Stored, head: string, width: number): Promise<number> {
  const page = await proof.cam.open((await proof.world.draw(ENTRY, s)).page, width, false);
  try { return await atRest(() => page.evaluate(GAPS(head)) as Promise<number | null>); } finally { await page.context().close(); }
}

it.each(WIDTHS)("at %i: None on the headline, then on the part under it, then both back: the canvas shows the visitor's gap before and after each save", async width => {
  const { world: w, press } = proof, full = structuredClone(w.read(ENTRY)), content = parse(full.section.content_json), at = find(content.components, ENTRY)!, head = at.list[at.index]!, id = String(head.question_id);
  for (const key of ["look", "layout", "design_overrides"]) delete head[key];
  if (head.props?.dyn) delete head.props.dyn;
  at.list.splice(at.index + 1, 0, { type: "TextBlock", question_id: UNDER, props: { role: "body", text: "The words under it" } });
  const start: Stored = { ...full, section: { ...full.section, content_json: JSON.stringify(content) } }, seen: Obj[] = [];
  await w.stored(ENTRY, start, async () => {
    const first = await visitor(w.read(ENTRY), id, width);
    for (const [name, entry, qid, option] of [["None on the headline", ENTRY, id, "None"], ["None on the part under it", "part-text", UNDER, "None"],
      ["the headline back", ENTRY, id, "Section gap"], ["the part under it back", "part-text", UNDER, "Section gap"]] as const) {
      const control = { ...row(entry), entry: ENTRY, control: row(entry).control }, page = await press.openControl(control, w.read(ENTRY), qid);
      expect(await press.setValue(page, control, { option, writes: [] }), `${name}: it was chosen already`).not.toBeNull();
      const unsaved = await canvas(page, id, width), loaded = page.waitForEvent("load");
      loaded.catch(() => {});
      const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), page.locator("#lg-section-save").first().click()]);
      expect(reply.status(), await reply.text().catch(() => "")).toBe(200);
      await loaded;
      const s = w.read(ENTRY), saved = await canvas(await press.openControl(control, s, qid), id, width), nodes = parse(s.section.content_json).components as Obj[];
      seen.push({ name, unsaved, saved, visitor: await visitor(s, id, width), stored: JSON.stringify([id, UNDER].map(q => { const n = nodes.find(x => x.question_id === q)!; return [n.look, n.props?.dyn]; })) });
      console.log(`gap ${width}: ${JSON.stringify(seen.at(-1))}`);
    }
    console.log(`gap ${width}, nothing set: visitor ${first}`);
    expect(seen.map(s => [s.name, s.unsaved, s.saved])).toEqual(seen.map(s => [s.name, s.visitor, s.visitor]));
    expect(seen.at(-1)!.visitor, "both back").toBe(first);
  });
}, 300_000);
