import { expect, it } from "vitest";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { rowFor } from "../src/public/leadgen/look/project";
import { writePartEdits } from "../src/public/leadgen/look/write-through";
import { next, publishChecks } from "./helpers/publish-checks";

const t = publishChecks();
type Part = Record<string, any>;
let n = 0;
const text = (role = "heading"): Part => ({ type: "TextBlock", question_id: "words", props: { role, text: "Hello" } });
const button = (): Part => ({ type: "ContinueButton", question_id: "words", props: { label: "Go" } });
const spacer = (): Part => ({ type: "Spacer", question_id: "s" + ++n, props: { size: "m" } });
const group = (type: string, props: object, ...children: Part[]): Part => ({ type, question_id: "g" + ++n, props, children });
const older = (p: Part, v: string): Part => ({ ...p, props: { ...p.props, dyn: { spacing: { space_above_below: v } } } });
/** The chip "Space above and below", as the editor saves it. */
const chip = (p: Part, entry: string, value: string | null): Part => {
  const row = rowFor(MAP_ROWS.find(r => r.entry === entry && r.binding.path === "props.dyn.spacing.space_above_below")!, p);
  return ((writePartEdits({ components: [p] }, [{ row, nodePath: [0], value }] as never, [row]) as Part).components as Part[])[0]!;
};
/** One value of one element, as "Different here" saves it. */
const here = (p: Part, role: string, changes: Record<string, unknown>): Part => {
  const section = { public_id: "sec_1", revision: 1, content_json: { components: [p] } };
  const [request] = herePlan({ section, part: { partType: p.type, partIndex: 0 }, role } as never, changes as never) as unknown as [{ body: any }];
  const body = typeof request.body === "string" ? JSON.parse(request.body) : request.body;
  const content = typeof body.content_json === "string" ? JSON.parse(body.content_json) : body.content_json;
  return content.components[0];
};
const A = "place.above", B = "place.below", H = "headline";

const large = () => chip(text(), "part-text", "l");
const cases: [string, () => Part[], number][] = [
  ["chip, below", () => [large(), spacer()], 1],
  ["chip, both Spacers", () => [spacer(), large(), spacer()], 1],
  ["chip, body text", () => [chip(text("body"), "part-text", "l"), spacer()], 1],
  ["chip, button", () => [spacer(), chip(button(), "part-button", "l")], 1],
  ["chip none", () => [chip(text(), "part-text", "none"), spacer()], 0],
  ["put back", () => [chip(large(), "part-text", null), spacer()], 0],
  ["above only, Spacer above", () => [spacer(), here(text(), H, { [A]: "lg" })], 1],
  ["above only, Spacer below", () => [here(text(), H, { [A]: "lg" }), spacer()], 0],
  ["below only, Spacer below", () => [here(text(), H, { [B]: 24 }), spacer()], 1],
  ["below only, Spacer above", () => [spacer(), here(text(), H, { [B]: 24 })], 0],
  ["phone only", () => [here(text(), H, { [B + "@phone"]: "lg" }), spacer()], 1],
  ["computer only", () => [spacer(), here(text(), H, { [A + "@desktop"]: 12 })], 1],
  ["phone only, other side", () => [spacer(), here(text(), H, { [B + "@phone"]: "lg" })], 0],
  ["zero", () => [here(text(), H, { [B]: 0 }), spacer()], 0],
  ["negative", () => [here(text(), H, { [B]: -20 }), spacer()], 0],
  ["negative step", () => [spacer(), here(text(), H, { [A]: "-lg" })], 0],
  ["older alone", () => [spacer(), older(text(), "l")], 1],
  ["older, look zero below, Spacer below", () => [{ ...older(text(), "l"), look: { [H]: { [B]: 0 } } }, spacer()], 0],
  ["older, look zero below, Spacer above", () => [spacer(), { ...older(text(), "l"), look: { [H]: { [B]: 0 } } }], 1],
  ["older none, look large", () => [{ ...older(text(), "none"), look: { [H]: { [B]: "lg" } } }, spacer()], 1],
  ["older, unrelated look", () => [{ ...older(text(), "l"), look: { [H]: { "text.size": 30 } } }, spacer()], 1],
  ["slot of a text", () => [here(text(), "slot", { [B]: "lg" }), spacer()], 1],
  ["inner role", () => [here(button(), "button", { [B]: "lg" }), spacer()], 0],
  ["Columns", () => [group("Columns", {}, large(), spacer())], 0],
  ["sideways group", () => [group("Stack", { direction: "horizontal" }, large(), spacer())], 0],
  ["card", () => [group("CardPanel", {}, large(), spacer())], 1],
  ["no Spacer beside", () => [large(), { ...text(), question_id: "other" }, spacer()], 0],
];
it.each(cases)("%s", async (_name, parts, count) => {
  const list = parts(), screen = await t.section("Age", [...list, next]);
  await t.place([screen]);
  const rows = await t.rows("space_twice");
  expect(rows.length, JSON.stringify(list)).toBe(count);
  if (count) expect(rows[0]).toMatchObject({ path: `activation.check.space_twice.${screen.public_id}.words`, severity: "warning" });
});
it("shows what the editor stores", () => {
  expect(large().look).toEqual({ headline: { [A]: "lg", [B]: "lg" } });
  expect(chip(large(), "part-text", null).look).toBeUndefined();
});
