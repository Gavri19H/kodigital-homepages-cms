// A Text part's own simple values (Style tab: Text colour, Line height, Alignment) belong to the element the part draws: a heading, a
// paragraph, a small text or a label. They win over the theme's look of that element, before and after a "Different here" save, and
// that save changes only what the person changed. Drawn in the four places, at 390 and 1280.
import { Script } from "node:vm";
import "../src/admin/router";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { herePlan, hereView } from "../src/admin/leadgen/looks-copy/here";
import { rowFor } from "../src/public/leadgen/look/project";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { closePages, measure, part, PROPS, ROOT, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { miniDocument } from "./helpers/mini-dom";

type Obj = Record<string, any>;
const KINDS = [
  { name: "without a kind", kind: undefined, role: "headline", element: /^H2 (.*\.)?lg-text-heading/ },
  { name: "Heading", kind: "heading", role: "headline", element: /^H2 (.*\.)?lg-text-heading/ },
  { name: "Body", kind: "body", role: "body_text", element: /^P (.*\.)?lg-text-body/ },
  { name: "Helper", kind: "helper", role: "helper_text", element: /^P (.*\.)?lg-helper/ },
  { name: "Kicker", kind: "category_label", role: "chip", element: /^DIV (.*\.)?lg-category/ },
] as const;
const THEME: Looks = Object.fromEntries([...new Set(KINDS.map(k => k.role))].map(role =>
  [role, { "text.colour": "#00695C", "text.line_height": "1.1x", "text.align": "right" }]));
const OWN = { color: "rgb(194, 24, 91)", ratio: 1.9, align: "center" }, THEIRS = { color: "rgb(0, 105, 92)", ratio: 1.1, align: "right" };

function text(serial: number, kind: string | undefined, own: boolean): Obj {
  const node = part("part-text", serial) as Obj;
  node.props = { text: "Words of this part" };
  if (kind) node.props.role = kind;
  delete node.look; delete node.layout; delete node.design_overrides;
  if (own) {
    node.design_overrides = { featureColor: "#C2185B" };
    node.props.dyn = { text_look: { line_height_pct: 190, align: "center" } };
  }
  return node;
}
const section = (parts: Obj[]) => ({ public_id: "lgs_text", revision: 1, content_json: { components: parts } });
/** The parts after `changes` were saved in "Different here" on part number `index`. */
function saved(parts: Obj[], index: number, role: string, changes: Obj): Obj[] {
  const [request, ...more] = herePlan({ role, section: section(parts), part: { partType: "TextBlock", partIndex: index }, savedTheme: THEME }, changes);
  expect(more).toEqual([]);
  return (request!.body as Obj).content_json.components;
}
/** Colour, line height as a share of the size, and alignment of the element that shows the words. */
function shown(drawing: Drawing | null, element: RegExp) {
  const css = Object.entries(drawing ?? {}).find(([key]) => element.test(key))?.[1][0];
  if (!css) return `not drawn: ${Object.keys(drawing ?? {}).join(", ")}`;
  const at = (name: string) => css[PROPS.indexOf(name)]!;
  const line = parseFloat(at("line-height")), size = parseFloat(at("font-size"));
  return { color: at("color"), ratio: Math.round((/px$/.test(at("line-height")) ? line / size : line) * 100) / 100, align: at("text-align") };
}
async function drawn(parts: Obj[]) {
  const read = await measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts, theme: { looks: THEME } }));
  expect(Object.keys(read)).toHaveLength(8);
  return Object.fromEntries(KINDS.map((k, i) => [k.name, Object.fromEntries(Object.entries(read).map(([where, list]) => [where, shown(list[i]!, k.element)]))]));
}
const everywhere = (value: unknown, read: Obj) => Object.fromEntries(Object.entries(read).map(([name, places]) =>
  [name, Object.fromEntries(Object.keys(places as Obj).map(where => [where, value]))]));

afterAll(closePages);
describe("a Text part's own simple values", () => {
  const own = () => KINDS.map((k, i) => text(i + 1, k.kind, true));

  it("win over the theme's look of the element the part draws", async () => {
    const read = await drawn(own());
    expect(read).toEqual(everywhere(OWN, read));
  }, 300_000);

  it("stay after a Different here save of the spaces alone, which changes nothing else", async () => {
    const before = own();
    let after = before;
    KINDS.forEach((k, i) => { after = saved(after, i, k.role, { "place.above": 24, "place.below": 24 }); });
    expect(after).toEqual(before.map((node, i) => ({ ...node, look: { [KINDS[i]!.role]: { "place.above": 24, "place.below": 24 } } })));
    const read = await drawn(after);
    expect(read).toEqual(everywhere(OWN, read));
  }, 300_000);

  it("are drawn when they are set in the Style tab, and stay after a Different here save of the spaces", async () => {
    const plain = { components: KINDS.map((k, i) => text(i + 1, k.kind, false)) };
    let after = writePartEdits({ components: own() }, partLookEdits(plain, { components: own() })).components as Obj[];
    const first = await drawn(after);
    expect(first).toEqual(everywhere(OWN, first));
    KINDS.forEach((k, i) => { after = saved(after, i, k.role, { "place.above": 24, "place.below": 24 }); });
    const read = await drawn(after);
    expect(read).toEqual(everywhere(OWN, read));
  }, 300_000);

  // A coloured Heading inside a Group turned to the headline colour of the funnel's own look (seen on a page on 24 December).
  it.each(["heading", undefined])("a Heading in a Group (kind %s) keeps its own colour when the funnel's own look has one for headlines", async kind => {
    const group = (own: boolean): Obj => {
      const words = text(1, kind, false);
      if (own) words.design_overrides = { featureColor: "accent" };
      return { type: "Stack", question_id: "q_group", children: [words, text(2, "body", false)] };
    };
    const colours = async (own: boolean, funnelLooks?: Looks) => {
      const read = await measure([ROOT(text(1, kind, false).question_id)], lookFixture({ parts: [group(own)], funnelLooks }));
      expect(Object.keys(read)).toHaveLength(8);
      return Object.fromEntries(Object.entries(read).map(([where, [words]]) => [where, (shown(words!, /^H2 (.*\.)?lg-text-heading/) as Obj).color]));
    };
    const DARK: Looks = { headline: { "text.colour": "#1A237E" } }, dark = "rgb(26, 35, 126)";
    const accent = await colours(true);
    expect(Object.values(accent)).not.toContain(dark);
    expect(Object.values(await colours(false, DARK))).toEqual(Array(8).fill(dark));
    expect(await colours(true, DARK)).toEqual(accent);
  }, 300_000);

  it("a part without own values follows the theme", async () => {
    const read = await drawn(KINDS.map((k, i) => text(i + 1, k.kind, false)));
    expect(read).toEqual(everywhere(THEIRS, read));
  }, 300_000);

  // Asks the page alone: only the theme's looks go in, none of the code that decides where an own value is stored.
  it("the page draws a part without a kind as a Heading: headline's look reaches it, body_text's does not", async () => {
    const looks: Looks = { headline: { "text.colour": "#C2185B" }, body_text: { "text.colour": "#1A237E" } };
    // Each part alone on its page: the gap under a heading depends on what follows it.
    const alone = async (kind?: string) => { const node = text(1, kind, false); return measure([ROOT(node.question_id)], lookFixture({ parts: [node], theme: { looks } })); };
    const none = await alone(), heading = await alone("heading"), body = await alone("body");
    expect(Object.keys(none)).toHaveLength(8);
    expect(none).toEqual(heading);
    for (const where of Object.keys(none)) {
      expect(shown(none[where]![0]!, /^H2 (.*\.)?lg-text-heading/), where).toMatchObject({ color: "rgb(194, 24, 91)" });
      expect(shown(body[where]![0]!, /^P (.*\.)?lg-text-body/), where).toMatchObject({ color: "rgb(26, 35, 126)" });
    }
  }, 300_000);

  it.each(KINDS)("$name: Different here shows them as the part's own", ({ kind, role }) => {
    const { values, grey } = hereView({ role, section: section([text(1, kind, true)]), part: { partType: "TextBlock", partIndex: 0 }, savedTheme: THEME });
    expect(values).toEqual({ "text.colour": "#C2185B", "text.line_height": "1.9x", "text.align": "center" });
    expect(grey).toMatchObject(THEME[role]!);
  });

  it.each(KINDS)("$name: a new colour in Different here takes the old one away, and nothing else", ({ kind, role }) => {
    const before = text(1, kind, true), [after] = saved([before], 0, role, { "text.colour": "#1A237E" });
    expect(after!.design_overrides?.featureColor).toBeUndefined();
    expect(after!.props).toEqual(before.props);
    expect(after!.look).toEqual({ [role]: { "text.colour": "#1A237E" } });
    // the old fields are read back with a free colour as own_RRGGBB (write-through.ts, readBack)
    expect((partReadBack({ components: [after] }) as Obj).components[0].design_overrides.featureColor).toBe("own_1A237E");
  });

  it.each(KINDS)("$name: a new colour in the Style tab is stored on the element the part draws", ({ kind, role }) => {
    const before = { components: [text(1, kind, false)] }, after = structuredClone(before);
    after.components[0]!.design_overrides = { featureColor: "#C2185B" };
    const [node] = writePartEdits(after, partLookEdits(before, after)).components as Obj[];
    expect(node!.look).toEqual({ [role]: { "text.colour": "#C2185B" } });
  });

  it("go along when the person makes a Heading a Body", () => {
    const stored = { components: [{ ...text(1, "heading", false), look: { headline: { "text.colour": "#C2185B" } } }] };
    const after = structuredClone(partReadBack(stored)) as Obj;
    expect(after.components[0].design_overrides.featureColor).toBe("own_C2185B");
    after.components[0].props.role = "body";
    const [node] = writePartEdits(partWithoutEchoes(stored, after), partLookEdits(stored, after, undefined, true)).components as Obj[];
    expect(node!.look).toMatchObject({ body_text: { "text.colour": "#C2185B" } });
  });

  // Before this repair the Style tab stored every kind's colour under body_text, which only a Body draws.
  it.each(KINDS.filter(k => k.role !== "body_text"))("$name: a look stored earlier under body_text is kept as it is and not taken for the part's own", ({ kind, role }) => {
    const old = { body_text: { "text.colour": "#C2185B", "text.line_height": "1.9x", "text.align": "center" } };
    const stored = { components: [{ ...text(1, kind, false), look: old }] }, view = partReadBack(stored) as Obj;
    expect(view.components[0].design_overrides?.featureColor).toBeUndefined();
    expect(view.components[0].props.dyn?.text_look).toBeUndefined();
    const at = { section: section(stored.components), part: { partType: "TextBlock", partIndex: 0 }, savedTheme: THEME };
    expect(hereView({ ...at, role }).values).toEqual({});
    expect(hereView({ ...at, role: "body_text" }).values).toEqual(old.body_text);
    const save = (after: Obj) => (writePartEdits(partWithoutEchoes(stored, after), partLookEdits(stored, after, undefined, true)).components as Obj[])[0]!.look;
    expect(save(structuredClone(view))).toEqual(old);
    const edited = structuredClone(view);
    edited.components[0].design_overrides = { featureColor: "#1A237E" };
    expect(save(edited)).toEqual({ ...old, [role]: { "text.colour": "#1A237E" } });
  });

  it.each(KINDS)("$name: picking the default takes a stored value no option means away from the element the part draws", ({ kind, role }) => {
    const id = "part-text/style/more-placement/space-above-and-below-overrides-the-section-gap", others = { "text.colour": "#C2185B" };
    const stored = { ...text(1, kind, false), look: { [role]: { "place.above": 13, "place.below": 13, ...others } } };
    const record = (partReadBack({ components: [stored] }) as Obj).components[0];
    expect(record.unmatched_presets).toEqual([id]);
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-text"] }));
    const window = { addEventListener() {} } as Obj;
    new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => record });
    window.__LG_INSPECTOR__.populate("part-text", record);
    const chips = document.querySelector(`[data-insp-control="${id}"]`)!.querySelectorAll("[data-insp-option]");
    chips.find(chip => chip.getAttribute("data-insp-option") === "Section gap")!.click();
    expect(window.__LG_INSPECTOR__.collect(record).record.look).toEqual({ [role]: others });
  });

  it("a row without a part, or on another kind of part, stays as the map says", () => {
    const row = MAP_ROWS.find(r => r.control === "part-text/style/text-colour")!;
    expect(row.role).toBe("body_text");
    expect(rowFor(row, undefined)).toBe(row);
    expect(rowFor(row, { type: "TextBlock", props: { role: "body" } })).toBe(row);
    expect(rowFor(row, { type: "TextBlock", props: {} }).role).toBe("headline");
  });
});
