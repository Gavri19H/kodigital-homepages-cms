import { describe, expect, it } from "vitest";
import { part, put } from "./helpers/dyn-look-p05-draw";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { answerMediaGroup } from "../src/public/leadgen/dynamic/l2/media";
import { revealTimes } from "../src/public/leadgen/dynamic/l3/client/limit";
import { visualEffects } from "../src/public/leadgen/dynamic/r6-p10/client/visuals";
import { inputCss } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Node = Record<string, any>;
const design = getFunnelDesign("default-funnel");
const render = (node: Node) => renderComponent(node as Parameters<typeof renderComponent>[0], design);
const read = (node: Node, path: string) => path.split(".").reduce((n, key) => n?.[key], node);
function roundTrip(name: string, setting: string, value: unknown, prepare?: (n: Node) => void,
  draw: (node: Node) => string = render) {
  const entry = "part-" + name;
  const row = MAP_ROWS.find(r => r.control === entry + "/" + setting)!;
  const base = part(entry, 1);
  prepare?.(base);
  const path = row.binding.typePaths?.[base.type] ?? (row.binding.path || row.binding.owns![0]!);
  put(base, path, undefined);
  const old = structuredClone(base);
  put(old, path, value);
  const before = { components: [base] }, draft = { components: [old] };
  const result = writePartEdits(partWithoutEchoes(before, draft), partLookEdits(before, draft, MAP_ROWS, true));
  const saved = JSON.parse(JSON.stringify(result));
  const node = saved.components[0];
  const mapped = partLookRows(node).find(r => r.control === row.control);
  expect(mapped, row.control + " on " + node.type).toBeDefined();
  const role = mapped!.role;
  const expected = effectiveLook(role, { rows: [mapped!], old: { part: { node: old } } });
  expect(Object.keys(expected).length).toBeGreaterThan(0);
  expect(node.look?.[role]).toMatchObject(expected);
  expect(read(node, path)).toBeUndefined();
  if (path.startsWith("props.dyn.answer_media.")) {
    expect(answerMediaGroup().validate(node.props.dyn.answer_media, node)).toEqual([]);
  }
  const errors = (content: unknown) => validateSectionContent(content).errors.map(e => e.code + " " + e.path);
  expect(errors(saved)).toEqual(errors(draft));
  const view = partReadBack(saved) as typeof before;
  expect(read(view.components[0]!, path)).toEqual(value);
  expect(partLookEdits(saved, view, MAP_ROWS, true)).toEqual([]);
  expect(partWithoutEchoes(saved, view)).toEqual(saved);
  const shown = markupRecord(node, node.look, partLookRows(node));
  const bytes = draw(old);
  expect(bytes).not.toBe(draw(base));
  expect(draw(shown)).toBe(bytes);
  return node.look[role];
}

describe("mapped settings", () => {
  for (const name of ["amount", "email", "free-text"]) {
    it(name + " valid tick", () => {
      roundTrip(name, "animation/when-the-answer-is-valid", "tick_appears");
    });
  }
  for (const name of ["email", "free-text"]) for (const value of [0, 39, 100]) {
    it(name + " border opacity " + value, () => {
      roundTrip(name, "style/border-opacity", value, n => put(n, "props.dyn.field_appearance.border_colour", "accent"),
        n => inputCss(".field", n.props?.dyn?.field_appearance ?? {}));
    });
  }
  for (const [setting, value] of [["box-fill", "accent"], ["box-corner-radius", 0]] as const) {
    it("free text " + setting, () => {
      roundTrip("free-text", "style/" + setting, value, undefined, n => inputCss(".field", n.props?.dyn?.field_appearance ?? {}));
    });
  }
  it("headline alignment", () => {
    roundTrip("headline", "style/alignment", "end", n => put(n, "layout.width", "s"),
      n => renderSectionComponents([n as Parameters<typeof renderSectionComponents>[0][number]], design));
  });
  it("contact direction", () => roundTrip("contact", "style/direction", "horizontal"));
  for (const [setting, value] of [["label-position", "beside"], ["inside-a-tile", "label_above_value_icon"],
    ["tiles-per-row", 3], ["tile-labels", "caps_spaced"], ["panel-colour", "accent"]] as const) {
    it("highlight " + setting, () => {
      roundTrip("highlight", "style/" + setting, value, n => Object.assign(n.props, {
        number: { var: "answer:heightCm" }, label: "Score", look: "solid_panel",
        tiles_under_number: [{ label: "First", value: "3" }, { label: "Second", value: "6" }],
      }));
    });
  }
  for (const [setting, value] of [["style/columns-on-phones", 2], ["style/icon-size", "large"],
    ["animation/ticks", "tick_one_one"], ["animation/items-appear", "one_by_one"]] as const) {
    it("icon list " + setting, () => {
      roundTrip("iconlist", setting, value, n => put(n, "props.dyn.icon_list.items", [{title:"First"}, {title:"Second"}]));
    });
  }
  it("list reveal with custom interval", () => {
    roundTrip("iconlist", "animation/items-appear", "one_by_one", n => {
      put(n, "props.dyn.icon_list.items", [{title:"First"}, {title:"Second"}]);
      put(n, "props.dyn.icon_list_style.gap_s", 0.65);
    });
  });
  for (const name of ["choice", "multi-select"]) {
    it(name + " columns", () => roundTrip(name, "style/answers-per-row", 1));
  }
  it("progress variant", () => roundTrip("in-page-progress", "style/look", "dots"));
});

describe("render copies", () => {
  it("letter spacing follows the button label", () => {
    const values = roundTrip("button", "style/letters", "caps_spaced");
    expect(values).toEqual({"text.case": "upper", "text.letter_spacing": "0.16em"});
  });
  const vehicle = (node: Node) => renderSectionComponents([node] as Parameters<typeof renderSectionComponents>[0], design,
    { vehicle: { snapshot: "cars", makes: [{ name: "First", make_id: 1, slug: "first" }], default_featured: [1], logos: {} } } as Parameters<typeof renderSectionComponents>[2]);
  const media = "style/pictures-and-icons-on-the-answers/";
  function picture(n: Node) {
    put(n, "props.dyn.answer_media", { place: "left", size: "m",
      items: { [n.choices[0].value]: { kind: "picture", media: "a.png", alt: "First" } } });
  }
  for (const name of ["choice", "multi-select", "picture-answers"]) {
    for (const place of ["left", "top", "right", "background"]) {
      it(name + " picture " + place, () => {
        roundTrip(name, media + "place", place, picture);
      });
    }
  }
  for (const size of ["s", "m", "l", "xl"]) {
    it("media " + size, () => {
      roundTrip("choice", media + "size", size, picture);
    });
  }
  it("picture fit", () => {
    roundTrip("choice", media + "picture-fit", "contain", picture);
  });
  it("answer interval", () => {
    const values = roundTrip("choice", "animation/gap-between-answers", 0.35,
      n => put(n, "props.dyn.limit.reveal", "one_by_one"),
      n => JSON.stringify(revealTimes(4, n.props.dyn.limit.gap_s)));
    expect(values["motion.in.stagger_ms"]).toBe(350);
  });
  it("line gradient first stop", () => {
    roundTrip("line-chart", "style/start-colour", "accent", undefined,
      n => visualEffects.lineColour(n.props?.dyn?.chart?.line_start_colour) ?? "bad");
  });
  for (const type of ["IconCardAnswerGrid", "DropdownQuestion", "SearchableDropdownQuestion"]) {
    it(type + " vehicle colour", () => {
      const values = roundTrip("car", "style/more-style/answer-text-colour", "accent", n => {
        n.type = type;
        Object.assign(n.props, { choice_source: "vehicle", vehicle_asks: "make" });
      }, vehicle);
      expect(values["text.colour"]).toBe("accent");
    });
  }
  for (const name of ["address", "amount", "car", "date", "email", "free-text", "name", "phone", "zip"]) {
    it("custom width " + name, () => {
      for (const custom_px of [200, 332, 384, 600]) {
        const values = roundTrip(name, "style/width", { custom_px }, name === "car" ? n => {
          n.type = "IconCardAnswerGrid";
          Object.assign(n.props, { choice_source: "vehicle", vehicle_asks: "make" });
        } : undefined, name === "car" ? vehicle : render);
        expect(values["size.width"]).toEqual({ custom_px });
      }
    });
  }
});
