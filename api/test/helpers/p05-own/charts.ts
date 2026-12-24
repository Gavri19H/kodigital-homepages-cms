// Own saves of the charts, the scale, the cycle, the ring loader, the table and the theme's chart colours.
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { filled, parse, put, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Stored } from "../dyn-look-p05-asold";

/** A colour of the saved theme that charts draw with: chosen on the Themes page, saved, loaded again, and seen on a scale that has a zone
 *  in each of the four colours. */
async function themeSave({ w, openControl, rowOn, drawn }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), content = parse(full.section.content_json), path = row.binding.path, out: OwnSaveResult[] = [];
  const scale = (content.components as Obj[]).find(n => n.props?.kind === "scale")!, qid = String(scale.question_id);
  scale.props.scale.zones = ["good", "mid", "bad", "highlight"].map((tone, i) => ({ upto: 25 * (i + 1), label: `Zone ${i + 1}`, tone }));
  scale.props.grid_lines_behind = "dashed";
  const withColour = (value: string | null): Stored => { const theme = structuredClone(full.theme); put(theme, path, value);
    return { ...full, theme, section: { ...full.section, content_json: JSON.stringify(content) } }; };
  const leaf = (theme: Obj) => path.split(".").reduce<any>((o, k) => o?.[k], theme);
  for (const [value, other] of [["primary", "error"], ["error", "primary"], ["", "primary"]] as const) {
    const r: OwnSaveResult = { control: row.control, option: value || "Theme default", faults: [], effect: [], apart: [] };
    out.push(r);
    try {
      await w.stored(row.entry, withColour(value ? null : other), async () => {
        const before = structuredClone(w.read(row.entry)), page = await openControl(row, before, null), list = rowOn(page, row.control).locator("select").first();
        await list.selectOption(value, { force: true });
        const save = page.locator("[data-insp-host-save]").first();
        if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return; }
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
        await page.waitForTimeout(300);
        const after = w.read(row.entry), rest = (s: Stored) => { const theme = structuredClone(s.theme); put(theme, path, null); return JSON.stringify(filled(theme as never)); };
        if ((leaf(after.theme) ?? "") !== value) r.faults.push(`stored ${JSON.stringify(leaf(after.theme))}, not ${JSON.stringify(value)}`);
        if (rest(after) !== rest(before)) r.faults.push("something else in the theme was changed too");
        const again = rowOn(await openControl(row, after, null), row.control).locator("select").first();
        if (await again.inputValue() !== value) r.faults.push(`after a reload the list shows ${await again.inputValue()}`);
        await drawn(row, qid, after, before, null, r, r.option, "scale");
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  return out;
}

export const charts: OwnFamily = {
  controls: /^(theme-charts|part-(line-chart|bars-chart|scale|cycle|ring-loader|table))\//,
  saves: [[/^theme-charts\/charts\//, themeSave]],
};
