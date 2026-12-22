import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import type { LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents, renderSectionComponentsVisible } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { lookAttrs, partLookSheet } from "../src/public/leadgen/look/css";
import { declareElements } from "../src/public/leadgen/look/roles";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const title = (id: string, fields: Partial<Node> = {}): Node =>
  ({ type: "QuestionHeadline", question_id: id, props: { text: id }, ...fields });

// Match the actual part sheet against the rendered section, including both forms of the scope selector.
function target(root: MiniNode, nodes: Node[], declaration: string) {
  const css = partLookSheet("", nodes, design.breakpoints);
  const rules: string[] = [];
  parse(css).walkRules(rule => {
    rule.walkDecls(d => {
      if (d.important && `${d.prop}:${d.value}` === declaration) rules.push(rule.selector);
    });
  });
  expect(rules.length, declaration).toBeGreaterThan(0);
  const matches = root.querySelectorAll([...new Set(rules)].join(","));
  expect(matches, declaration).toHaveLength(1);
  return matches[0]!;
}

describe("part slot placement", () => {
  it("gives a stored slot its own scoped element without layout and still draws the part's other roles", () => {
    for (const part of ["part-headline", "part-choice", "part-picture", "part-group", "part-button"]) {
      expect(declareElements(part).filter(e => e.role === "slot")).toEqual([{ role: "slot", selector: ".lg-el" }]);
    }
    const node = title("title", { look: { slot: { "place.offset_x": -9 }, headline: { "text.size": 31 } } });
    const nodes = [node, title("next")];
    const root = parseHtml(renderSectionComponents(nodes, design, {
      headline_text: "", subheadline_text: null, dynamicVisitor: true,
    }));
    const slot = target(root, nodes, "translate:-9px 0px");
    expect(slot.className).toBe("lg-el");
    expect(slot.getAttribute("data-lg-look")).toBe(lookAttrs(node)["data-lg-look"]);
    expect(root.querySelectorAll(".lg-el")).toHaveLength(1);
    expect(root.querySelectorAll("[data-lg-look]")).toHaveLength(1);
    const heading = target(root, nodes, "font-size:31px");
    expect(heading.parentNode).toBe(slot);
    expect(heading.getAttribute("data-lg-part")).toBe("QuestionHeadline:0");
    const standalone = parseHtml(renderComponent(node, design));
    expect(target(standalone, [node], "translate:-9px 0px")).toBe(standalone.querySelector(".lg-el"));
  });

  it("reuses the lone width and nudge wrapper, including a deferred button", () => {
    const nodes: Node[] = [
      title("title", { layout: { width: "m", align: "end" }, look: { slot: { "place.offset_y": 7 } } }),
      { type: "ContinueButton", question_id: "next", layout: { nudge_x: 4 }, look: { slot: { "place.below": 11 } } },
    ];
    const root = parseHtml(renderSectionComponents(nodes, design, {
      headline_text: "", subheadline_text: null, continue_placement: "below_unit",
    }));
    expect(root.querySelectorAll(".lg-el")).toHaveLength(2);
    expect(target(root, nodes, "translate:0px 7px").getAttribute("style")).toBe("width:384px;margin-left:auto;margin-right:0");
    const button = target(root, nodes, "margin-bottom:11px");
    expect(button.parentNode?.className).toBe("lg-continue-slot");
    expect(button.getAttribute("style")).toBe("--lg-el-nudge:translate(4px, 0px)");
    expect(root.querySelector("[data-lg-continue]")?.parentNode).toBe(button);

    const moved = title("moved", { layout: { nudge_x: 8, nudge_y: 6 }, look: { slot: { "place.offset_x": 0 } } });
    const mixed = parseHtml(renderSectionComponents([moved], design));
    expect(target(mixed, [moved], "translate:0px 0px").getAttribute("style")).toBe("--lg-el-nudge:translate(0px, 6px)");
  });

  it("puts basis on one existing row member and keeps its scope when the preview hides the other", () => {
    const nodes = [
      title("first", { layout: { row: "pair", align: "start", mobile: "keep" }, look: { slot: { "size.basis": 137 } } }),
      title("second", { layout: { row: "pair" } }),
    ];
    const root = parseHtml(renderSectionComponents(nodes, design));
    const row = root.querySelector('.lg-el-row[data-row-cols="2"][data-mobile="keep"]')!;
    expect(row.querySelectorAll(".lg-el")).toHaveLength(2);
    const member = target(root, nodes, "flex-basis:137px");
    expect(member).toBe(row.children[0]);
    expect(member.getAttribute("data-align")).toBe("start");
    expect(member.getAttribute("data-el-basis")).toBe("1");
    expect(member.getAttribute("data-el-leaf")).toBe("1");
    const filtered = parseHtml(renderSectionComponentsVisible(nodes, design, new Set(["first"])));
    expect(filtered.querySelector(".lg-el-row")).toBeNull();
    expect(filtered.querySelectorAll(".lg-el")).toHaveLength(1);
    expect(target(filtered, nodes, "flex-basis:137px")).toBe(filtered.querySelector(".lg-el"));
    const separate = [nodes[0]!, { ...nodes[1]!, look: { slot: { "place.row": "own" } } }];
    expect(renderSectionComponents(separate, design)).not.toContain('class="lg-el-row"');
  });

  it("joins nested siblings with with_next and keeps an own part separate", () => {
    const children = [
      title("first", { look: { slot: { "place.row": "with_next" } } }),
      title("second", { look: { slot: { "place.offset_y": -5 } } }),
      title("third", { look: { slot: { "place.row": "own", "size.width": "121px" } } }),
    ];
    const nodes: Node[] = [{ type: "Stack", question_id: "group", children }, title("outside")];
    const before = structuredClone(nodes);
    for (const html of [renderSectionComponents(nodes, design),
      renderSectionComponentsVisible(nodes, design, new Set(["first", "second", "third", "outside"]))]) {
      const root = parseHtml(html);
      const row = root.querySelector('.lg-stack .lg-el-row[data-row-cols="2"]')!;
      expect(row.children[1]).toBe(target(root, nodes, "translate:0px -5px"));
      expect(target(root, nodes, "width:121px").parentNode).toBe(row.parentNode);
      expect(root.querySelectorAll(".lg-el")).toHaveLength(3);
    }
    expect(nodes).toEqual(before);
    const grid: Node[] = [{ type: "QuestionGrid", question_id: "questions", children: [
      { type: "FreeTextQuestion", question_id: "field", look: { slot: { "place.offset_x@desktop": 3 } } },
    ] }];
    for (const html of [renderSectionComponents(grid, design), renderSectionComponentsVisible(grid, design, new Set(["field"]))]) {
      const root = parseHtml(html);
      expect(root.querySelectorAll(".lg-el")).toHaveLength(1);
      expect(root.querySelector(".lg-qgrid-q")?.parentNode).toBe(root.querySelector(".lg-el[data-lg-look]"));
      expect(target(root, grid, "translate:3px 0px")).toBe(root.querySelector(".lg-el"));
    }
    const joined: Node[] = [children[0]!, { type: "ContinueButton", question_id: "button" }];
    const ctx = { headline_text: "", subheadline_text: null, continue_placement: "below_unit" as const };
    const root = parseHtml(renderSectionComponents(joined, design, ctx));
    expect(root.querySelectorAll(".lg-el-row .lg-el [data-lg-continue]")).toHaveLength(1);
    expect(root.querySelector(".lg-continue-slot")).toBeNull();
  });

  it("preserves the exact unplaced, lone and row bytes without a drawable slot", () => {
    const raw = title("raw", { look: { headline: { "text.size": 23 } } });
    const lone = title("lone", { layout: { nudge_y: -4 } });
    const pair = ["left", "right"].map(id => title(id, { layout: { row: "same" } }));
    const draw = (node: Node) => renderComponent(node, design);
    const card = (inside: string) => `<div class="lg-question-card">${inside}</div>`;
    expect(renderSectionComponents([raw], design)).toBe(card(draw(raw)));
    const expected = card(draw(raw) + `<div class="lg-el" style="--lg-el-nudge:translate(0px, -4px)">${draw(lone)}</div>` +
      '<div class="lg-el-row" data-row-cols="2">' +
      pair.map(n => `<div class="lg-el" data-el-leaf="1">${draw(n)}</div>`).join("") + "</div>");
    expect(renderSectionComponents([raw, lone, ...pair], design)).toBe(expected);
    const inactive: LookValues[] = [{}, { "place.offset_x": 49 }];
    for (const slot of inactive) {
      expect(renderSectionComponents([title("raw", { look: { slot } })], design)).toBe(card(draw(title("raw"))));
    }
  });
});
