// Own saves of the layout settings: width, height, space, pull up, side by side, out of a row, fine-tune.
import { isDeepStrictEqual } from "node:util";
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { filled, find, nodes, parse, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Stored } from "../dyn-look-p05-asold";

/** The three placement buttons (inspector/widgets/r6/m03.ts): pressed on the part, saved, loaded again. They store `layout` on the part and,
 *  for a row, on its neighbour; nothing else on the screen may change. */
async function placementSave({ w, openControl, rowOn, drawn }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = w.read(row.entry), content = parse(full.section.content_json), at = find(content.components, row.entry);
  if (!at) return [{ control: row.control, option: "", faults: [`not driven: its screen holds no ${row.entry}`], effect: [], apart: [] }];
  const list = at.list as Obj[], me = list[at.index]!, qid = String(me.question_id);
  if (!list[at.index + 1]) list.splice(at.index + 1, 0, { type: "TextBlock", question_id: "q_proof_next", props: { text: "The part below" } });
  const next = list[at.index + 1]!, ROW = "row_proof";
  type Two = [Obj | undefined, Obj | undefined];
  const screen = ([a, b]: Two): Stored => {
    for (const [n, layout] of [[me, a], [next, b]] as const) { delete n.layout; if (layout) n.layout = { ...layout }; }
    return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } };
  };
  const both = (o: Obj): Two => [o, o], none: Two = [undefined, undefined];
  const cases: [string, Two, Two][] = /side-by-side/.test(row.control) ? [["Yes (up to 3 in a row)", none, both({ row: ROW })], ["Keep side by side on phones", none, both({ row: ROW, mobile: "keep" })], ["No", both({ row: ROW }), none]]
    : /when-it-sits/.test(row.control) ? [["", both({ row: ROW }), none]]
    : [["← 4 px", none, [{ nudge_x: -4 }, undefined]], ["→ 4 px", none, [{ nudge_x: 4 }, undefined]], ["↑ 4 px", none, [{ nudge_y: -4 }, undefined]], ["↓ 4 px", none, [{ nudge_y: 4 }, undefined]], ["Reset", [{ nudge_x: 8, nudge_y: 8 }, undefined], none]];
  const out: OwnSaveResult[] = [];
  for (const [caption, from, want] of cases) {
    const r: OwnSaveResult = { control: row.control, option: caption || "Take out of the row", faults: [], effect: [], apart: [] };
    out.push(r);
    try {
      await w.stored(row.entry, structuredClone(screen(from)), async () => {
        const before = structuredClone(w.read(row.entry)), page = await openControl(row, before, qid), buttons = rowOn(page, row.control).locator("[data-insp-action]");
        const button = caption ? buttons.filter({ hasText: caption }).first() : buttons.first();
        if (await button.isDisabled()) { r.faults.push(`the button is off: ${await button.getAttribute("title")}`); return; }
        await button.click();
        const save = page.locator("#lg-section-save").first();
        if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return; }
        const loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
        await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        const after = w.read(row.entry), got = nodes(parse(after.section.content_json).components), kept = nodes(parse(before.section.content_json).components);
        const layouts = [qid, String(next.question_id)].map(id => got.find(n => String(n.question_id) === id)?.layout as Obj | undefined);
        const rowId = layouts[0]?.row, named = layouts.map(l => l && Object.keys(l).length ? { ...l, ...l.row !== undefined && l.row === rowId && { row: ROW } } : undefined);
        if (!isDeepStrictEqual(named, want.map(l => l && { ...l }))) r.faults.push(`stored ${JSON.stringify(layouts)}, not ${JSON.stringify(want)}`);
        const rest = (all: Obj[]) => JSON.stringify(filled(all.map(n => { const { layout: _, ...x } = n; return x; }) as never));
        if (rest(got) !== rest(kept)) r.faults.push("something else on the screen was changed too");
        const again = await openControl(row, after, qid), shown = rowOn(again, row.control).locator("[data-insp-action]"), one = caption ? shown.filter({ hasText: caption }).first() : shown.first();
        if (/side-by-side/.test(row.control)) { if (await one.getAttribute("aria-pressed") !== "true") r.faults.push(`after a reload ${caption} is not the picked option`); }
        else if (!caption || caption === "Reset") { if (!await one.isDisabled()) r.faults.push("after a reload there is still something to take back"); }
        else {
          const says = `Moved ${want[0]!.nudge_x ?? 0} px across, ${want[0]!.nudge_y ?? 0} px down`, note = await rowOn(again, row.control).textContent();
          if (!note?.includes(says)) r.faults.push(`after a reload it does not say "${says}"`);
        }
        await drawn(row, qid, after, before, null, r, r.option, "added part");
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  return out;
}

export const layout: OwnFamily = {
  controls: /\/more-(style|placement)\/(width-in-its-row|height|pull-up-over-the-part-above|side-by-side-with-the-next-part|when-it-sits-in-a-row-with-other-parts|fine-tune-position-up-to-48-px-each-way|space-above-and-below-overrides-the-section-gap)$/,
  saves: [[/\/(side-by-side-with-the-next-part|when-it-sits-in-a-row-with-other-parts|fine-tune-position-up-to-48-px-each-way)$/, placementSave]],
};
