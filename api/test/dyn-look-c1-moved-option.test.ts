// Icon list: a setting stored as a look must leave the rest of the list drawn as when its value still lay in the old field.
// The group's markup depends on what is left in it (l3/options.ts iconList): with only a success or accent colour left, the
// tick, dot or number in front of the lines lost that colour.
import { describe, expect, it } from "vitest";
import "../src/public/leadgen/serve";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { decideEngine } from "../src/public/leadgen/look/engine";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";

const ITEMS = [{ title: "Swim", icon: { kind: "emoji", emoji: "🏊" } }, { title: "Sleep", line: "Eight hours" }];
const list = (icon_list: Record<string, unknown>, style: Record<string, unknown> = {}) => ({ type: "TextBlock", question_id: "q_1",
  props: { role: "body", text: "One\nTwo", dyn: { icon_list, ...(Object.keys(style).length && { icon_list_style: style }) } } });
const press = (part: unknown, value: unknown) => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows: MAP_ROWS, control: { id: "part-iconlist/style/space-between-icon-and-words", value },
    current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
  return (lookSaveRequests(plan)[0]!.body as any).content_json.components[0];
};
const page = (part: unknown) => renderComponent(part as never, getFunnelDesign());
/** The list's own tag without the mark of its look sheet. */
const tag = (part: unknown) => /<p [^>]*>/.exec(page(part))![0].replace(/ data-lg-look="[^"]*"/, "");

const cases = [{}, { items: ITEMS }, { columns_phones: 2 }].flatMap(base =>
  [undefined, "small", "large"].flatMap(icon_size => [undefined, "success", "accent", "brand_primary", "own_336699"].flatMap(colour =>
    [undefined, "each", "tick", "dot", "number"].flatMap(marker => [undefined, "tick_list", "tiles", "cards", "lines"].map(look => ({
      group: { ...base, ...(icon_size && { icon_size }), ...(colour && { colour }) }, style: { ...(marker && { marker }), ...(look && { look }) } }))))));

describe("the space between icon and words, stored as a look", () => {
  it("has every combination", () => expect(cases).toHaveLength(1125));
  it.each([["over an old value", { icon_gap_px: 12 }], ["as the first value", {}]])("%s: size, colour, columns and marker are drawn as with the old setting", (_, old) => {
    // Without a tick, dot or number the plain tick has its colour in the markup, and the list's own colour draws nothing.
    const attrs = (part: any) => [page(part).match(/stroke="[^"]*"/g), tag(part).match(["tick", "dot", "number"].includes(part.props.dyn.icon_list_style?.marker)
      ? /data-(l3-icon-(size|colour|columns-phones)|p05-[\w-]+)="[^"]*"|--lg-list-icon-colour:[^;"]*/g : /data-(l3-icon-(size|columns-phones)|p05-[\w-]+)="[^"]*"/g)];
    const moved = cases.filter(({ group, style }) =>
      JSON.stringify(attrs(press(list({ ...group, ...old }, style), 20))) !== JSON.stringify(attrs(list({ ...group, icon_gap_px: 20 }, style))));
    expect(moved.map(c => JSON.stringify(c))).toEqual([]);
  });
  it.each<[string, object]>([["for phones only", { body_text: { "place.gap@phone": 20 } }], ["of another kind", { body_text: { "text.size": 20 } }]])("a look %s changes nothing in the list's own tag", (_, look) => {
    for (const { group, style } of cases) expect(tag({ ...list(group, style), look })).toBe(tag(list(group, style)));
  });
  it("never picks the page's engine", () => {
    const engine = (part: unknown) => decideEngine({ config: { sections: [{ components: [toPublicComponent(part as never)] }] } } as never);
    expect(engine(list({ colour: "accent" }))).toBe("classic");
    for (const looks of [{ body_text: { "place.gap": 20 } }, { list_icon: { "text.scale": 1.5, "text.colour": "accent" } }]) {
      const moved = cases.filter(({ group, style }) => engine({ ...list(group, style), look: looks }) !== engine(list(group, style)));
      expect(moved.map(c => JSON.stringify(c))).toEqual([]);
    }
  });
});
