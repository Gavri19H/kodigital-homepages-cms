// W10 / ST-184 (S0, REQUESTS line 1990): with a part picked, the look panel offers only that part's own chips and drawings, not those
// of another part that draws the same element. In a funnel or a theme no part is picked, so there the chips stay as they were.
import { beforeAll, describe, expect, it } from "vitest";
import { lookPanelRole, type LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { LOOK_ROLES } from "../src/public/leadgen/look/shape";
import { adminCall } from "./helpers/dyn-look-b3";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const choices = [{ label: "One", value: "one" }, { label: "Two", value: "two" }];
/** The stored part, the catalogue entry its settings are filed under, and the drawings of its answers that the design gives it. */
const PARTS: Record<string, { type: string; entry: string; props?: object; drawings: string[] }> = {
  Choice: { type: "ButtonAnswerGroup", entry: "part-choice", drawings: ["list", "cards", "picture_right", "pills"] },
  "Multi-select": { type: "MultiChoiceCardGroup", entry: "part-multi-select", drawings: [] },
  "Picture answers": { type: "ImageCardAnswerGrid", entry: "part-picture-answers", drawings: [] },
  Car: { type: "ButtonAnswerGroup", entry: "part-car", props: { choice_source: "vehicle", vehicle_asks: "make" }, drawings: [] },
};
/** Parts with a list setting whose own map row names no choices: the panel must still offer it (review of 42d1b4d6, finding 1). */
const OWN: Record<string, { type: string; entry: string; props?: object; role: string; key: string }> = {
  Text: { type: "TextBlock", entry: "part-text", props: { text: "Words", role: "body" }, role: "slot", key: "place.row" },
  Picture: { type: "ImageBlock", entry: "part-picture", role: "slot", key: "place.row" },
  Group: { type: "Stack", entry: "part-group", role: "slot", key: "place.row" },
  "Sticky bar": { type: "Stack", entry: "part-sticky", props: { dyn: { stick: { to: "bottom" } } }, role: "slot", key: "place.row" },
  "Bar chart": { type: "Visual", entry: "part-bars-chart", props: { kind: "bars" }, role: "chart_drawing", key: "box.bar_colour_mode" },
};
const ALL: Record<string, { type: string; entry: string; props?: object }> = { ...PARTS, ...OWN };
const ELEMENTS = ["answer_list", "answer_card", "answer_text", "answer_tick", "picture", "input", "button"];

describe.skipIf(!hasSqlite)("POST /looks/plan offers a picked part only its own chips", () => {
  let environment: ReturnType<typeof env>;
  beforeAll(() => {
    const db = seed();
    const components = Object.values(ALL).map(({ type, props }, i) => ({ type, id: `p${i}`, question_id: `p${i}`, internal_field: `f${i}`, choices, props: { ...props } }));
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), SEC.a);
    environment = { ...env(db), CACHE: makeKvStub().kv };
    return () => db.close();
  });
  async function model(role: string, part?: string): Promise<LookPanelRole> {
    const at = part === undefined ? { scope: "funnel", targetId: FUNNEL }
      : { scope: "part", targetId: SEC.a, funnelId: FUNNEL, part: { partType: ALL[part]!.type, partIndex: Object.values(ALL).filter(p => p.type === ALL[part]!.type).indexOf(ALL[part]!) } };
    const { status, text } = await adminCall(environment, "POST", "/looks/plan", { ...at, role });
    expect(status, text).toBe(200);
    return JSON.parse(text).model;
  }
  const chips = (m: LookPanelRole) => m.tabs.flatMap(tab => tab.presets.map(p => p.control));
  const drawings = (m: LookPanelRole) => m.tabs.flatMap(tab => tab.keys).filter(k => k.key === "place.variant")
    .flatMap(k => k.control.kind === "select" ? k.control.options : ["not a list"]);
  /** The drawings offered on any element of the part (of the funnel when no part is given). */
  const drawn = async (part?: string) => (await Promise.all(ELEMENTS.map(async role => drawings(await model(role, part))))).flat();

  it("knows every element asked for", () => { expect(LOOK_ROLES).toEqual(expect.arrayContaining(ELEMENTS)); });

  it.each(Object.keys(PARTS))("%s: every chip on every element is its own", async part => {
    const all: string[] = [];
    for (const role of ELEMENTS) all.push(...chips(await model(role, part)));
    expect(all.filter(control => !control.startsWith(PARTS[part]!.entry + "/"))).toEqual([]);
    expect(all.length, "its own chips are still there").toBeGreaterThan(0);
  });

  it.each(Object.keys(PARTS))("%s: the drawings of its answers are its own", async part => {
    expect((await drawn(part)).sort()).toEqual([...PARTS[part]!.drawings].sort());
  });

  const setting = (m: LookPanelRole, key: string) => m.tabs.flatMap(tab => tab.keys).find(k => k.key === key);
  it.each(Object.keys(OWN))("%s keeps its own list setting, with every choice", async part => {
    const { type, entry, props, role, key } = OWN[part]!;
    expect(lookEntryOf(PART_ENTRIES, { type, props })).toBe(entry);
    expect(rowsFor(entry).some(row => row.role === role && row.look.includes(key)), "the setting is in the part's own rows").toBe(true);
    const whole = setting(lookPanelRole(role), key);
    expect(whole?.control).toMatchObject({ kind: "select" });
    expect(setting(await model(role, part), key)).toEqual(whole);
  });

  it("no part loses a setting that its own rows hold", () => {
    const lost = [...new Set(Object.values(PART_ENTRIES))].flatMap(entry => rowsFor(entry).flatMap(row => row.kind !== "look" || !row.role ? [] : row.look
      .filter(key => key !== "place.variant" && setting(lookPanelRole(row.role), key) && !setting(lookPanelRole(row.role, rowsFor(entry)), key))
      .map(key => `${row.control}: ${key}`)));
    expect(lost).toEqual([]);
  });

  it("a funnel has no picked part and keeps the chips of all of them", async () => {
    const entries = new Set((await Promise.all(ELEMENTS.map(async role => chips(await model(role))))).flat().map(control => control.split("/")[0]));
    expect([...entries]).toEqual(expect.arrayContaining(["part-choice", "part-car"]));
    expect(await drawn()).toEqual(expect.arrayContaining(["buttons", "cards", "icon_cards", "list", "picture_right", "pills"])); // as before the change
  });
});
