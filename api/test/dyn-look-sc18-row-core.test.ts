import { expect, it } from "vitest";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, renderSectionComponentsVisible, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";

const design = getFunnelDesign();
const choices = ["with_next", "with_next_keep"] as const;
const field = (id: string): Node => ({ type: "FreeTextQuestion", question_id: id, internal_field: id });
const fields = [field("one"), field("two"), field("three"), field("four")] as const;
const [a, b, c, d] = fields;
const visible = new Set([...fields.map(n => n.question_id), "button"]);
const sites = [
  { wrap: (nodes: Node[]) => nodes, path: "components" },
  ...(["Stack", "QuestionGrid"] as const).map(type => ({
    wrap: (children: Node[]): Node[] => [{ type, question_id: "group", children }],
    path: "components[0].children",
  })),
];
const walks = [
  (nodes: Node[], ctx?: LeadgenSectionRenderCtx) => renderSectionComponents(nodes, design, ctx),
  (nodes: Node[], ctx?: LeadgenSectionRenderCtx) => renderSectionComponentsVisible(nodes, design, visible, ctx),
];
const slot = (node: Node, choice: typeof choices[number] | "own"): Node =>
  ({ ...node, look: { slot: { "place.row": choice } } });
const joined = (nodes: readonly Node[], keep: boolean) =>
  nodes.map((n, i) => i === nodes.length - 1 ? n : slot(n, keep ? "with_next_keep" : "with_next"));
const legacy = (nodes: readonly Node[], keep: boolean) => nodes.map((n, i): Node => ({
  ...n, layout: { ...n.layout, row: "grouped", ...(keep && i === nodes.length - 1 && { mobile: "keep" }) },
}));
const validate = (components: Node[]) => validateSectionContent({ components });

it("draws the same two and three slots as legacy rows in every sibling list and walk", () => {
  for (const { wrap } of sites) for (const count of [2, 3]) for (const keep of [false, true]) {
    const members = fields.slice(0, count);
    members[0] = { ...a, layout: { width: "m", align: "end", nudge_x: 4, nudge_y: -3 } };
    const old = wrap(legacy(members, keep));
    const current = wrap(joined(members, keep));
    expect(validate(old).errors).toEqual([]);
    expect(validate(current).errors).toEqual([]);
    for (const draw of walks) for (const classic_studio of [false, true]) {
      const ctx = { headline_text: "", subheadline_text: null, classic_studio };
      const html = draw(current, ctx);
      expect(html).toContain(`data-row-cols="${count}"${keep && !classic_studio ? ' data-mobile="keep"' : ""}>`);
      expect(html).toContain("--lg-el-basis:384px;--lg-el-nudge:translate(4px, -3px)");
      expect(html).toBe(draw(old, ctx));
    }
  }
});

it("filters hidden members after grouping and respects own and neighbouring legacy rows", () => {
  const left = slot(a, "with_next");
  const middle = slot(b, "with_next_keep");
  const nodes = [left, middle, c];
  const ctx = { headline_text: "", subheadline_text: null };
  const filtered = renderSectionComponentsVisible(nodes, design, new Set(["one", "three"]), ctx);
  expect(filtered).toContain('data-row-cols="2" data-mobile="keep"');
  expect(filtered).not.toContain('data-lg-question="two"');
  const lone = renderSectionComponentsVisible(nodes, design, new Set(["one"]), ctx);
  expect(lone).toBe(renderSectionComponents([a], design));
  const separate = legacy(nodes, false);
  separate[1] = slot(separate[1]!, "own");
  const pair = legacy([b, c], false);
  for (const draw of walks) {
    expect(draw(separate)).toBe(draw([a, b, c]));
    expect(draw([left, middle, slot(c, "own")])).toBe(draw([left, b, c]));
    expect(draw([slot(a, "with_next_keep"), ...pair])).toBe(draw([a, ...pair]));
    expect(draw([left, { ...middle, props: { dyn: { hidden: true } } }, c], ctx)).toBe(filtered);
  }
  for (const components of [legacy([a, b], true), joined([a, b], true)]) {
    const canvas = studioCanvasDocument({ components }, design, undefined, { engine: { marker: true, framePacks: 0 } });
    expect(canvas).toContain('class="lg-el-row" data-row-cols="2" data-mobile="keep"');
  }
});

it("keeps Continue in either slot under below_unit and defers it once when taken out", () => {
  const button: Node = { type: "ContinueButton", question_id: "button", layout: { width: "m", nudge_x: 5 } };
  const ctx = { headline_text: "", subheadline_text: null, continue_placement: "below_unit" as const };
  for (const members of [[a, button], [button, a]]) {
    const row = joined(members, true);
    expect(validate(row).errors).toEqual([]);
    for (const draw of walks) {
      const html = draw(row, ctx);
      expect(html).toBe(draw(legacy(members, true), ctx));
      expect(html.match(/data-lg-continue/g)).toHaveLength(1);
      expect(html).not.toContain("lg-continue-slot");
      const own = row.map(n => n.type === "ContinueButton" ? slot(n, "own") : n);
      const deferred = draw(own, ctx);
      expect(deferred).toBe(draw(members, ctx));
      expect(deferred).toContain("lg-continue-slot");
      expect(deferred.match(/data-lg-continue/g)).toHaveLength(1);
    }
  }
  for (const type of ["AutoAdvanceButton", "ProgressBar"] as const) {
    const excluded = { type, question_id: "fixed" };
    for (const parts of [[excluded, a], [a, excluded]]) {
      expect(validate(joined(parts, true)).errors).toContainEqual(expect.objectContaining({
        code: "invalid_placement", path: "components[0].look.slot.place.row",
      }));
    }
  }
});

it("rejects both outgoing choices on the last sibling, including the end of a nested list", () => {
  for (const { wrap, path } of sites) for (const choice of choices) {
    const nodes = wrap([a, slot(b, choice)]);
    if (path !== "components") nodes.push(c);
    expect(validate(nodes).errors).toEqual([
      expect.objectContaining({ code: "invalid_placement", path: `${path}[1].look.slot.place.row` }),
    ]);
    for (const draw of walks) expect(draw(nodes)).not.toContain("lg-el-row");
    expect(validate(wrap([slot(a, choice), slot(b, choice), slot(c, choice)])).errors).toEqual([
      expect.objectContaining({ code: "invalid_placement", path: `${path}[2].look.slot.place.row` }),
    ]);
  }
});

it("rejects four joined siblings before rendering and retains the legacy split-row error", () => {
  for (const { wrap, path } of sites) {
    const four = joined(fields, false);
    four[1] = slot(b, "with_next_keep");
    const mixed = legacy([a, b, c], false);
    mixed[2] = slot(mixed[2]!, "with_next_keep");
    for (const members of [four, joined(fields, false), joined(fields, true), [...mixed, d]]) {
      const result = validate(wrap(members));
      expect(result.errors).toEqual([expect.objectContaining({
        code: "invalid_placement", path: `${path}[2].look.slot.place.row`,
      })]);
      for (const draw of walks) expect(draw(wrap(members))).toContain('data-row-cols="3"');
    }
    expect(validate(wrap([...joined([a, b], true), ...joined([c, d], false)])).errors).toEqual([]);
    four[1] = slot(b, "own");
    expect(validate(wrap(four)).errors).toEqual([]);
    const split = legacy(fields.slice(0, 3), false);
    split[1] = b;
    expect(validate(wrap(split)).errors).toEqual([expect.objectContaining({
      code: "invalid_placement", path: `${path}[0].layout.row`, message: expect.stringContaining("split into 2"),
    })]);
  }
});
