import { expect, it } from "vitest";
import { OWN, THEME } from "./helpers/dyn-t333";
import { checkSetting, settingChecks, type Fault, type SettingCase, type View } from "./helpers/setting-check";

const width = [390, 1280] as const;
const button = { part: "button", tab: "Style", width };
const slider = { part: "slider", tab: "Style", width, prepare(c: any) { delete c.props.dyn.slider_look; } };
const field = "props.dyn.field_appearance.";
const digits = ".lg-range-value,.lg-range-handle-value";
const label = ".lg-continue[data-l4-letters]";
const long = "I will fill it in. ".repeat(7).slice(0, 120).trimEnd().padEnd(120, "I");
const rows: SettingCase[] = [
  { ...button, kind: "bar", setting: "letters", path: "props.dyn.button_look.letters",
    values: [{ pick: "Aa", stored: "as_typed", see: "none" }, { pick: "CAPITALS, spaced", stored: "caps_spaced", see: "uppercase" }],
    canvas: { selector: label, read: "text-transform" } },
  { ...slider, kind: "list", setting: "handle-and-icon-colour", path: field + "icon_colour",
    values: ["error", "success"].map(pick => ({ pick, stored: pick, see: THEME[pick as keyof typeof THEME] })),
    canvas: { selector: ".lg-range-handle", read: "background-color" } },
  { ...slider, kind: "number", setting: "number-size", path: field + "number_size",
    values: [31, 35].map(pick => ({ pick, stored: pick, see: pick + "px" })),
    canvas: { selector: digits, read: "font-size" } },
  { ...slider, kind: "colour", setting: "number-colour", path: field + "number_colour",
    values: [{ pick: OWN.own, stored: OWN.own, see: OWN.drawn }, { pick: "own_335577", stored: "own_335577", see: "rgb(51, 85, 119)" }],
    canvas: { selector: digits, read: "color" } },
  { part: "cycle", tab: "Style", fold: "more-placement", kind: "edge", setting: "height", width,
    path: "design_overrides.size.height",
    prepare(c) { c.design_overrides = { size: { height: { custom_px: 240 } } }; },
    values: [320, 368].map(pick => ({ pick, stored: { custom_px: pick }, see: pick + "px" })),
    canvas: { read: "min-height" },
    reset: { action: "pick", pick: "Auto", stored: undefined, see: "0px" },
    legacy: { pick: "retired", panel: 'Kept: "retired". Pick a height to replace it.', stored: "retired", see: "0px" } },
  { ...button, tab: "Content", kind: "text", setting: "label", path: "props.label",
    values: ["Go ahead", "Next step"].map(pick => ({ pick, stored: pick, see: pick })),
    canvas: { selector: label, read: "text" },
    longest: { pick: long, stored: long, see: long, enable(c) {
      Object.assign(c.props.dyn.button_look, { width: "full", fade: true, letters: "caps_spaced" });
    } } },
];
settingChecks(rows);

function alter(view: View, change: (part: any) => void) {
  const { db, id } = view;
  const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as { content_json: string };
  const data = JSON.parse(row.content_json);
  change(data.components[1]);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(data), id);
}
const faults: Record<SettingCase["kind"], Fault> = {
  bar: { name: "previous canvas pick", run: "values", at: "pick", catches: "pick canvas expected",
    async plant({ canvas }) { await canvas.evaluate((e: any) => e.style.setProperty("text-transform", "uppercase", "important")); } },
  list: { name: "second PATCH after lost answer", run: "lost", at: "lost", catches: "lost sends expected 1 — saw 2",
    async plant({ page }) {
      const patch = page.sent.find(x => x.method === "PATCH")!;
      await page.evaluate(async ({ path, body }) => {
        await (globalThis as any).fetch(path, { method: "PATCH", body, headers: { "Content-Type": "application/json" } });
      }, patch);
    } },
  number: { name: "visitor differs", run: "values", at: "saved", catches: "saved visitor expected",
    async plant({ visitor }) { await visitor.evaluate((e: any) => e.style.setProperty("font-size", "17px", "important")); } },
  colour: { name: "value missing from storage", run: "values", at: "saved", catches: "saved stored expected",
    async plant(v) { alter(v, c => { delete c.props.dyn.field_appearance.number_colour; }); } },
  edge: { name: "value gone on reload", run: "values", at: "reload", catches: "reload panel expected",
    async plant(v) { alter(v, c => { delete c.design_overrides; }); } },
  text: { name: "clipped longest label", run: "longest", at: "saved", catches: "saved visitor clipping expected",
    async plant({ visitor }) { await visitor.evaluate((e: any) => {
      e.style.cssText += ";max-width:32px!important;white-space:nowrap!important;overflow:hidden!important";
    }); } },
};
for (const row of rows) for (const size of width) {
  const fault = faults[row.kind];
  it(`${row.kind} ${size} catches ${fault.name}`, async () => {
    await expect(checkSetting(row, size, fault.run, fault)).rejects.toThrow(fault.catches);
  }, 60_000);
}
