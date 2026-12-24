// C1 · Icon list: the size and colour of the icon in front of a line are look values of the role "list_icon". Parts go
// through the product's own save and renderer. States and precedence: plan repo C, plans/C1-icon-list.md.
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import "../src/public/leadgen/serve";
import { LOOK_ROLES } from "../src/public/leadgen/look/shape";
import { lookCss } from "../src/public/leadgen/look/css";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

const { rows, faults } = generate(true);
const ITEMS = [{ title: "Swim", icon: { kind: "emoji", emoji: "🏊" } }, { title: "Sleep", line: "Eight hours" }];
const list = (icon_list: Record<string, unknown>, style?: Record<string, unknown>) => ({ type: "TextBlock", question_id: "q_1",
  props: { role: "body", text: "One\nTwo", dyn: { icon_list, ...(style && { icon_list_style: style }) } } });
const press = (part: unknown, control: string, value: unknown) => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows, control: { id: `part-iconlist/style/${control}`, value },
    current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
  return (lookSaveRequests(plan)[0]!.body as any).content_json.components[0];
};
const page = (part: unknown) => renderComponent(part as never, getFunnelDesign());
const canvas = (part: unknown) => withPlainMediaUrls(() => page(part));
const look = (part: unknown) => effectiveLook("list_icon", { rows: rows.filter(r => r.entry === "part-iconlist"), old: { part: { node: part } } } as never);
const css = (values: Record<string, unknown>) => lookCss(".x", { list_icon: values } as never, { mobileMax: "480px", desktopMin: "640px" } as never, { partScope: ".x" });
const on = (sheet: string, selector: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1]!.includes(selector)).map(m => m[2]!.replaceAll("!important", "")).join(";");
const FRONT = ["> svg", "> .lg-l2-media", ".lg-text-li::before"];

it("the generator takes the rules", () => expect(faults).toEqual([]));

describe.each([
  ["icon-size", "icon_size", "small", { "text.scale": 0.75 }, "font-size:0.75em"],
  ["icon-size", "icon_size", "medium", { "text.scale": 1 }, "font-size:1em"],
  ["icon-size", "icon_size", "large", { "text.scale": 1.5 }, "font-size:1.5em"],
  ["icon-colour", "colour", "accent", { "text.colour": "accent" }, "--lg-dyn-role-accent"],
  ["icon-colour", "colour", "own_336699", { "text.colour": "#336699" }, "color:#336699"],
])("%s: %s = %s", (control, field, stored, values, drawn) => {
  it("means the same look value", () => expect(look(list({ [field]: stored }))).toEqual(values));
  it("is drawn on the tick, on an item's own icon and on the marker", () => {
    const sheet = css(values);
    const tick = drawn.replace("font-size", "width").replace(/^color/, "stroke");
    for (const place of FRONT) expect(on(sheet, place), place).toContain(place === "> svg" ? tick : drawn);
  });
  it.each([["typed lines", {}], ["items", { items: ITEMS }]])("saved as a look, the text is still the same list: %s", (_, base) => {
    const before = list({ ...base, [field]: stored });
    const saved = JSON.parse(JSON.stringify(press(before, control, stored)));
    expect(saved.look).toEqual({ list_icon: values });
    expect(saved.props.dyn.icon_list).toEqual(base);
    expect(validateSectionContent({ components: [saved] } as never).errors).toEqual([]);
    for (const draw of [page, canvas]) expect(draw(saved).match(/class="lg-text-li"/g), draw.name).toHaveLength(2);
    if ("items" in base) expect(page(saved)).toContain("🏊");
  });
  it("cleared again, the part is a list with nothing set", () => {
    const saved = press(press(list({ [field]: stored }), control, stored), control, null);
    expect(saved.look).toBeUndefined();
    expect(saved.props.dyn).toEqual({ icon_list: {} });
    expect(page(saved)).toBe(page(list({})));
  });
});

it("the tick gets what the old settings set on it: width, height and stroke, no font size that would multiply", () => {
  const tick = on(css({ "text.scale": 0.75, "text.colour": "accent" }), "> svg");
  for (const part of ["width:0.75em", "height:0.75em", "stroke:var(--lg-dyn-role-accent"]) expect(tick).toContain(part);
  expect(tick).not.toMatch(/font-size|(^|;)color:/);
  expect(on(css({ "text.size": 30 }), "> svg")).toBe("width:30px;height:30px");
  for (const place of FRONT.slice(1)) {
    const sheet = on(css({ "text.scale": 0.75, "text.colour": "accent" }), place);
    expect(sheet, place).toMatch(/(^|;)font-size:0\.75em/);
    expect(sheet, place).toMatch(/(^|;)color:var\(--lg-dyn-role-accent/);
    expect(sheet, place).not.toMatch(/stroke|width/);
  }
});
it("a phone-only size leaves the computer alone", () => {
  const sheet = css({ "text.scale@phone": 1.5 });
  expect(sheet).toMatch(/^[^@]*@container lg-page \(max-width: 480px\)\{/);
  expect(sheet.split("@container")[0]).not.toMatch(/font-size|width/);
});

describe("one value never moves the other, and the rest of the list stays", () => {
  const rest = { items: ITEMS, columns_phones: 2, ticks: "tick_one_one", icon_gap_px: 12 };
  const full = list({ ...rest, icon_size: "large", colour: "accent" }, { look: "cards", marker: "each" });
  it("size, then colour", () => {
    const size = press(full, "icon-size", "small");
    expect(size.look).toEqual({ list_icon: { "text.scale": 0.75 } });
    expect(size.props.dyn).toEqual({ icon_list: { ...rest, colour: "accent" }, icon_list_style: { look: "cards", marker: "each" } });
    const both = press(size, "icon-colour", "own_336699");
    expect(both.look).toEqual({ list_icon: { "text.scale": 0.75, "text.colour": "#336699" } });
    expect(both.props.dyn).toEqual({ icon_list: rest, icon_list_style: { look: "cards", marker: "each" } });
    expect(press(both, "icon-size", null).look).toEqual({ list_icon: { "text.colour": "#336699" } });
  });
});

describe("which one wins", () => {
  const seen = (part: unknown, theme?: object, funnel?: object) => effectiveLook("list_icon", { rows: rows.filter(r => r.entry === "part-iconlist"),
    ...(theme && { savedTheme: { list_icon: theme } }), ...(funnel && { funnelTheme: { list_icon: funnel } }),
    node: (part as { look?: object }).look, old: { part: { node: part } } } as never);
  it("the part's old size over the theme's and the funnel's look; what the part lacks comes from them", () => {
    expect(seen(list({ icon_size: "small" }), { "text.scale": 1.5, "text.colour": "accent" }, { "text.scale": 1.2 })).toEqual({ "text.scale": 0.75, "text.colour": "accent" });
  });
  it("the part's look over its own old size, value by value", () => {
    expect(seen({ ...list({ icon_size: "small", colour: "accent" }), look: { list_icon: { "text.scale": 1.5 } } })).toEqual({ "text.scale": 1.5, "text.colour": "accent" });
  });
});

it("the elements are the ones the part draws", () => {
  expect(page(list({}))).toMatch(/<p class="lg-text-body lg-text-list"[^>]*><span class="lg-text-li"[^>]*><svg /);
  expect(page(list({ items: ITEMS }))).toMatch(/<span class="lg-text-li"[^>]*><span class="lg-l2-media"/);
});

it("no other role gets the icon's own lines", () => {
  for (const role of LOOK_ROLES) {
    if (role === "list_icon") continue;
    const sheet = [{ "text.size": 20, "text.colour": "accent" }, { "text.scale": 1.5 }].map(values =>
      lookCss(".x", { [role]: values } as never, { mobileMax: "480px", desktopMin: "640px" } as never)).join("");
    expect(sheet, role).not.toMatch(/[;{]stroke:/);
  }
});

// A look must leave the list drawn as when the value still lay in its old field, whatever else is stored: compared on the
// drawn list, because the group's markup depends on what is left in it (l3/options.ts iconList).
describe.each([
  ["icon-size", "icon_size", "large", "small"], ["icon-colour", "colour", "accent", "brand_primary"], ["space-between-icon-and-words", "icon_gap_px", 20, 12],
])("%s pressed: the rest is drawn as with the old setting", (control, field, value, before) => {
  /** What the list says about its other settings. */
  const others = (part: any) => {
    const html = page(part), tag = /<p [^>]*>/.exec(html)![0];
    const own = { icon_size: "size", colour: "colour" }[field as string];
    // Without a tick, dot or number the plain tick has its colour in the markup, and the list's own colour draws nothing.
    const coloured = own !== "colour" && ["tick", "dot", "number"].includes(part.props.dyn.icon_list_style?.marker);
    return [...["size", "columns-phones", "ticks"].filter(name => name !== own).map(name => new RegExp(`data-l3-icon-${name}="[^"]*"`).exec(tag)?.[0]),
      tag.match(/data-p05-[\w-]+="[^"]*"/g)?.join(" "), coloured && tag.match(/data-l3-icon-colour="[^"]*"|--lg-list-icon-colour:[^;"]*/g),
      own !== "colour" && html.match(/stroke="[^"]*"/g)];
  };
  const cases = [{}, { items: ITEMS }, { columns_phones: 2 }].flatMap(base =>
    [undefined, "small", "large"].flatMap(icon_size => [undefined, "success", "accent", "brand_primary", "own_336699"].flatMap(colour =>
      [undefined, "each", "tick", "dot", "number"].flatMap(marker => [undefined, "tick_list", "tiles", "cards", "lines"].map(style => ({
        group: { ...base, ...(icon_size && { icon_size }), ...(colour && { colour }) }, style: { ...(marker && { marker }), ...(style && { look: style }) } }))))));
  it.each([["over an old value", { [field]: before }], ["as the first value", {}]])("%s", (_, old) => {
    const moved = cases.filter(({ group, style }) => {
      const { [field as "colour"]: _own, ...rest } = group;
      const dress = Object.keys(style).length ? style : undefined;
      const saved = press(list({ ...rest, ...old }, dress), control, value);
      return JSON.stringify(others(saved)) !== JSON.stringify(others(list({ ...rest, [field]: value }, dress)));
    });
    expect(moved.map(c => JSON.stringify(c))).toEqual([]);
  });
});
it.each([["list_icon", "text.scale"], ["list_icon", "text.colour"], ["body_text", "place.gap"]])("a phone-only %s %s changes nothing in the drawn list itself", (role, key) => {
  const part = list({ colour: "accent" }, { marker: "dot" });
  const value = { "text.scale": 1.5, "text.colour": "success", "place.gap": 20 }[key];
  const phone = page({ ...part, look: { [role]: { [`${key}@phone`]: value } } });
  expect(phone.replace(/ data-lg-look="[^"]*"/, "")).toBe(page(part));
});
