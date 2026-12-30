import { expect, it } from "vitest";
import { lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { partKeptBack, partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

const breakpoints = { desktopMin: "1024px", mobileMax: "640px" };
const look = {
  headline: { "text.size": 27, "text.size@phone": 21, "text.size@desktop": 32, "text.weight": 700,
    "text.line_height": "1.1x", "text.colour": "#00695C", "text.letter_spacing": 1 },
  helper_text: { "text.size": 15, "text.size@phone": 13, "text.size@desktop": 19, "text.weight": 400,
    "text.line_height": "1.9x", "text.colour": "#C2185B", "text.letter_spacing": 2 },
  body_text: { "text.size": 16 },
  chip: { "text.size": 14 },
};
const section = { components: [{ type: "TextBlock", question_id: "q1", props: { role: "heading", text: "Title" }, look }] };
type TextView = { props: { role: string; dyn: { text_look: { size_px: number } } }; look: typeof look };

function save(before: typeof section, change?: (node: TextView) => void) {
  const view = structuredClone(partReadBack(before)) as { components: [TextView] };
  change?.(view.components[0]);
  const after = partKeptBack(before, view);
  const edits = partLookEdits(before, after, undefined, true);
  return writePartEdits(partWithoutEchoes(before, after), edits) as typeof section;
}

it("keeps the stored section byte for byte when opened and saved", () => {
  expect(JSON.stringify(save(section))).toBe(JSON.stringify(section));
});

it("keeps each kind's values when only kind and letter spacing change", () => {
  const helper = save(section, node => {
    expect(node.props.dyn.text_look.size_px).toBe(27);
    node.look.headline["text.letter_spacing"] = 4;
    node.props.role = "helper";
    node.look.helper_text["text.letter_spacing"] = 7;
  });
  const expected = structuredClone(look);
  expected.headline["text.letter_spacing"] = 4;
  expected.helper_text["text.letter_spacing"] = 7;
  expect(helper.components[0]!.look).toEqual(expected);
  const css = lookCss(".page", { helper_text: helper.components[0]!.look.helper_text }, breakpoints);
  for (const size of [15, 13, 19]) expect(css).toContain(`font-size:${size}px`);
});

const kinds = [["helper", "helper_text"], ["body", "body_text"], ["category_label", "chip"]] as const;

it.each(["text.size@phone", "text.size@desktop"])("keeps Kicker's %s without adding Body's base size", key => {
  const stored = structuredClone(section);
  const body = stored.components[0]!;
  body.props.role = "body";
  const chip: LookValues = body.look.chip;
  delete chip["text.size"];
  chip[key] = 12;
  const kicker = save(stored, node => { node.props.role = "category_label"; });
  expect(kicker.components[0]!.look).toEqual(body.look);
});

it.each(kinds)("keeps %s and Heading distinct on a round trip", (kind, role) => {
  const changed = save(section, node => { node.props.role = kind; });
  expect(changed.components[0]!.look).toEqual(look);
  const back = save(changed, node => {
    expect(node.props.dyn.text_look.size_px).toBe(look[role]["text.size"]);
    node.props.role = "heading";
  });
  expect(back).toEqual(section);
});

it.each([...kinds, ["heading", "headline"]] as const)(
  "saves and draws an exact size typed before choosing %s", (kind, role) => {
    const saved = save(section, node => {
      node.props.dyn.text_look.size_px = 23;
      node.props.role = kind;
    });
    const node = saved.components[0]!;
    expect(node.props.role).toBe(kind);
    expect(node.props).not.toHaveProperty("dyn.text_look.size_px");
    expect(node.look).toEqual({ ...look, [role]: { ...look[role], "text.size": 23 } });
    expect(lookCss(".page", { [role]: node.look[role] }, breakpoints)).toContain("font-size:23px");
  },
);

it("recognizes a typed size even when it matches Helper's stored value", () => {
  const helper = save(section, node => {
    node.props.dyn.text_look.size_px = 15;
    node.props.role = "helper";
  });
  expect(helper.components[0]!.props).not.toHaveProperty("dyn.text_look.size_px");
  expect(helper.components[0]!.look).toEqual(look);
});
