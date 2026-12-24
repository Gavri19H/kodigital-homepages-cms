// Own saves of the charts, the scale, the cycle, the ring loader, the table and the theme's chart colours.
import type { Locator } from "playwright";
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

type Shows = (() => Promise<string | null>) | null;
/** First and Last are two pairs of a colour list and a colour of one's own in one control. */
async function barEnd(at: Locator, option: string): Promise<Shows> {
  const side = /First/.test(option) ? 0 : 1, own = /#[0-9a-f]{6}/.exec(option)?.[0];
  const field = own ? at.locator("input:not([type=checkbox]):not([type=color])").nth(side) : at.locator("select").nth(side), want = own ?? "accent";
  if ((await field.inputValue()).toLowerCase() === want) return null;
  if (own) { await field.fill(own); await field.press("Tab"); } else await field.selectOption(want);
  return async () => (await field.inputValue()).toLowerCase() === want ? null : `${option.split(":")[0]} shows ${await field.inputValue()}`;
}
/** Three buttons; the third opens the list of theme colours. */
async function lastColumn(at: Locator, option: string): Promise<Shows> {
  const role = /^(accent|error)$/.test(option) ? option : null, button = at.locator("button").filter({ hasText: new RegExp(`^${role ? "Bold, in a theme colour" : option}$`) }), list = at.locator("select");
  const now = async () => await button.getAttribute("aria-pressed") === "true" && (!role || await list.inputValue() === role);
  if (await now()) return null;
  if (await button.getAttribute("aria-pressed") !== "true") await button.click();
  if (role) await list.selectOption(role);
  return async () => await now() ? null : `${option} is not what the control shows`;
}
const visual = (part: Obj, add: Obj) => { for (const [k, v] of Object.entries(structuredClone(add))) part.props[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...part.props[k], ...v } : v; };
const BARS = [25, 50, 100].map((n, i) => ({ label: `Bar ${i + 1}`, value: { num: n }, icon: "\u{1F6B6}" }));

export const charts: OwnFamily = {
  controls: /^(theme-charts|part-(line-chart|bars-chart|scale|cycle|ring-loader|table))\//,
  prepare: [
    [/^part-bars-chart\//, part => visual(part, { bars: { items: BARS }, fill: { show: "number" } })],
    [/^part-ring-loader\/style\/number-size$/, part => visual(part, { fill: { show: "number" }, ring: { size: "large" } })],
    [/^part-line-chart\/style\/point-tag-colour$/, part => visual(part, { line: { points: 4, labels: "every", point_labels: "bubble" } })],
    [/^part-line-chart\/style\/smooth-/, part => visual(part, { line: { points: 4 } })],
  ],
  values: [
    [/^part-bars-chart\/style\/gradient-/, { "sample true": [{ path: "props.dyn.chart.bar_gradient", value: true }], "sample false": [{ path: "props.dyn.chart.bar_gradient", value: null }] }],
    [/^part-line-chart\/style\/smooth-/, { "sample true": [{ path: "props.dyn.chart.smooth_values", value: true }], "sample false": [{ path: "props.dyn.chart.smooth_values", value: null }] }],
  ],
  set: [[/^part-bars-chart\/style\/first-last$/, barEnd], [/^part-table\/style\/last-column$/, lastColumn]],
  saves: [[/^theme-charts\/charts\//, themeSave]],
};
