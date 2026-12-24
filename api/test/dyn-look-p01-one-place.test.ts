import { expect, it } from "vitest";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import type { Looks } from "../src/public/leadgen/look/shape";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { lookSaveRequests, planLookSave, type LookChanges } from "../src/public/leadgen/look/save";
import { visiblePage } from "./helpers/leadgen-visible-paint";

ensureDynamicRegistered();
const card: Part = { type: "CardPanel", question_id: "panel", props: { padding: "s" },
  children: [{ type: "QuestionHeadline", question_id: "title", props: { text: "Example" } }] };

function save(node: Part, edit: { changes: LookChanges } | { control: { id: string; value: unknown } }, role = "info_card"): Part {
  const current = { section: { content_json: { components: [node] } }, nodePath: [0] };
  const plan = planLookSave({ scope: "part", targetId: "section", current, rows: MAP_ROWS,
    ...("changes" in edit ? { role, ...edit } : edit) });
  const [patch] = lookSaveRequests(plan);
  return (patch!.body as { content_json: { components: Part[] } }).content_json.components[0]!;
}

// Apply the matching container pass and expand shorthands for the cascade probe.
function draw(nodes: Part[], viewport: "mobile" | "desktop", saved?: Looks) {
  const design = getFunnelDesign();
  const html = renderSectionComponents(nodes, design, {
    dynamicVisitor: true, headline_text: "", subheadline_text: "", picture_branding: null,
  }).replace(/margin-block:([^;"]+)(?=[;"])/g, "margin-top:$1;margin-bottom:$1")
    .replace(/padding:(\d+px) (\d+px)(?=[;"])/g, "padding-top:$1;padding-right:$2;padding-bottom:$1;padding-left:$2");
  const scope = "#lg-funnel-root";
  const levels = { saved };
  const css = (themeLookSheet(scope, levels, design.breakpoints, { design }) +
    partLookSheet(scope, nodes, design.breakpoints, { design, levels }))
    .replace(/@container lg-page \((min|max)-width: [^)]+\)\{((?:[^{}]*\{[^{}]*\})*)\}/g,
      (_, limit, body) => (limit === "max") === (viewport === "mobile") ? body : "")
    .replace(/border-(style|width):([^;}]+)/g, (all, prop, value) =>
      all + ["top", "right", "bottom", "left"].map(edge => `;border-${edge}-${prop}:${value}`).join(""))
    .replaceAll("}", "}\n");
  const chrome = funnelChromeCss(design, undefined, { frameRegions: true })
    .replace(/(?<=[{;])border:0(?=[;}])/g, "border-width:0;border-style:none");
  return visiblePage(css + chrome, '<div id="lg-funnel-root" data-funnel-design="default-funnel">' + html + '</div>', viewport);
}

function padding(node: Part, viewport: "mobile" | "desktop") {
  const page = draw([node], viewport);
  const panel = page.visible.find(e => e.classes.includes("lg-card-panel"))!;
  return ["top", "right", "bottom", "left"].map(side => panel.style.get("padding-" + side)?.value);
}

const editTop = { changes: { "box.pad.top": 7 } };
const control = "part-card/style/inner-space";

it("X66(a) the exact edge wins on both widths and the preset paints the rest", () => {
  const node = save(card, editTop);
  expect(node.props?.padding).toBe("s");
  expect(node.look?.info_card).toEqual(editTop.changes);
  for (const view of ["mobile", "desktop"] as const) {
    expect(padding(card, view)).toEqual(["16px", "12px", "16px", "12px"]);
    expect(padding(node, view)).toEqual(["7px", "12px", "16px", "12px"]);
  }
});

it("X66(b) resetting the look reveals the original value", () => {
  const node = save(save(card, editTop), { changes: { "box.pad.top": null } });
  expect(node.props?.padding).toBe("s");
  expect(node.look).toBeUndefined();
  expect(padding(node, "desktop")).toEqual(padding(card, "desktop"));
});

it("X66(c) pressing the old choice writes all edges once and resetting it removes all four", () => {
  const node = save(card, editTop);
  const pressed = save(node, { control: { id: control, value: "s" } });
  expect(pressed.props?.padding).toBeUndefined();
  expect(pressed.look?.info_card).toEqual({ "box.pad.top": 16, "box.pad.right": 12, "box.pad.bottom": 16, "box.pad.left": 12 });
  expect(padding(pressed, "mobile")).toEqual(padding(card, "mobile"));
  for (const current of [node, pressed]) {
    const reset = save(current, { control: { id: control, value: null } });
    expect(reset.props?.padding).toBeUndefined();
    expect(reset.look).toBeUndefined();
    expect(padding(reset, "mobile")).toEqual(["24px", "20px", "24px", "20px"]);
  }
});

it("X66(d) clears the preset on the save that covers its last side", () => {
  let node = card;
  for (const side of ["top", "right", "bottom"]) {
    node = save(node, { changes: { ["box.pad." + side]: 7 } });
    expect(node.props?.padding).toBe("s");
  }
  node = save(node, { changes: { "box.pad.left": 9 } });
  expect(node.props?.padding).toBeUndefined();
  expect(padding(node, "desktop")).toEqual(["7px", "7px", "7px", "9px"]);
  expect(node.look?.info_card).toEqual({ "box.pad.top": 7, "box.pad.right": 7, "box.pad.bottom": 7, "box.pad.left": 9 });
});

it("X66(e) None supplies only style even though other border choices also set colour", () => {
  const node: Part = { type: "IconCardAnswerGrid", question_id: "choice", props: { dyn: { choice_look: { no_border: true } } } };
  const changed = save(node, { changes: { "box.border.style": "dashed" } }, "answer_card");
  const id = "part-choice/style/border";
  const brand = save(node, { control: { id, value: "brand" } });
  expect(brand.props?.dyn).toEqual({});
  expect(brand.look).toEqual({ answer_card: { "box.border.colour": "brand_primary", "box.border.style": "solid" } });
  expect(changed.props?.dyn).toEqual({});
  expect(changed.look).toEqual({ answer_card: { "box.border.style": "dashed" } });
});

it("X66(f) drawing twice leaves the stored preset and look intact", () => {
  const node = { ...card, look: { info_card: { "box.pad.top": 8, "box.pad.top@phone": 5 } } };
  const before = JSON.stringify(node);
  for (const view of ["mobile", "desktop"] as const) {
    const edges = padding(node, view);
    expect(edges).toEqual([view === "mobile" ? "5px" : "8px", "12px", "16px", "12px"]);
    expect(padding(node, view)).toEqual(edges);
  }
  expect(JSON.stringify(node)).toBe(before);
});

const samples: Part[] = [
  { type: "ContinueButton", question_id: "next", props: { label: "Next" } },
  { type: "CategoryLabel", question_id: "pill", props: { text: "Example" } },
  { type: "Subheadline", question_id: "line", props: { text: "Example" } },
];

it("a positive width makes a stroke on elements that otherwise have no line", () => {
  const width = { "box.border.width": 2 };
  for (const view of ["mobile", "desktop"] as const) {
    const before = draw(samples, view);
    const after = draw(samples, view, { button: width, chip: width, sub_line: width });
    for (const target of ["lg-continue", "lg-category", "lg-subheadline"]) {
      const style = (page: typeof before) => page.visible.find(e => e.classes.includes(target))!.style;
      expect(style(before).get("border-style")?.value ?? "none").toBe("none");
      expect(style(after).get("border-style")?.value).toBe("solid");
      expect(style(after).get("border-width")?.value).toBe("2px");
    }
  }
});

it("a phone blur changes only Small's blur, keeping its offset and ink", () => {
  const small = { "box.shadow.step": "sm" };
  const shadow = (view: "mobile" | "desktop", saved: Looks) =>
    draw(samples, view, saved).visible.find(e => e.classes.includes("lg-subheadline"))!.style.get("box-shadow")?.value;
  const changed = { sub_line: { ...small, "box.shadow.blur@phone": 6 } };
  const token = "0 1px 3px rgba(27,58,92,.06)";
  expect(shadow("mobile", { sub_line: small })).toBe(token);
  expect(shadow("desktop", changed)).toBe(token);
  expect(shadow("mobile", changed)).toBe("0px 1px 6px 0px rgba(27,58,92,.06)");
});

it("an inferred part stroke cannot reopen a restricted theme border on phones", () => {
  const node = { ...samples[2]!, look: { sub_line: { "box.border.width": 2 } } };
  const saved = { sub_line: { "box.border.style@phone": "none", "box.border.sides@phone": "bottom" } };
  const style = (view: "mobile" | "desktop") =>
    draw([node], view, saved).visible.find(e => e.classes.includes("lg-subheadline"))!.style;
  expect(style("desktop").get("border-style")?.value).toBe("solid");
  expect(style("mobile").get("border-style")?.value).toBe("none");
});

it("an inline-important spacing preset cannot mask the edited edge", () => {
  const node: Part = { type: "QuestionHeadline", question_id: "heading",
    props: { text: "Example", dyn: { spacing: { space_above_below: "none" } } } };
  const edited = save(node, { changes: { "place.above": 7 } }, "headline");
  const phone = save(node, { changes: { "place.above@phone": 7 } }, "headline");
  for (const view of ["mobile", "desktop"] as const) {
    const edges = (n: Part) => {
      const el = draw([n], view).visible.find(e => e.classes.includes("lg-headline"))!;
      return ["margin-top", "margin-bottom"].map(k => el.style.get(k)?.value);
    };
    expect(edges(node)).toEqual(["0px", "0px"]);
    expect(edges(edited)).toEqual(["7px", "0px"]);
    expect(edges(phone)).toEqual([view === "mobile" ? "7px" : "0px", "0px"]);
  }
});

it("a 2px line on an unstyled subheading follows the selected sides at each width", () => {
  const line = samples[2]!;
  const sides = { "box.border.sides": "bottom", "box.border.sides@desktop": "top", "box.border.sides@phone": "all" };
  const width = { "box.border.width": 2 };
  for (const view of ["mobile", "desktop"] as const) {
    const edges = (node: Part, saved: Looks) => {
      const el = draw([node], view, saved).visible.find(e => e.classes.includes("lg-subheadline"))!;
      return ["top", "right", "bottom", "left"].map(side =>
        el.style.get("border-" + side + "-style")?.value === "solid" ? el.style.get("border-" + side + "-width")?.value : "0");
    };
    const expected = view === "desktop" ? ["2px", "0", "0", "0"] : ["2px", "2px", "2px", "2px"];
    expect(edges(line, { sub_line: sides })).toEqual(["0", "0", "0", "0"]);
    expect(edges(line, { sub_line: { "box.border.sides": "bottom", ...width } })).toEqual(["0", "0", "2px", "0"]);
    expect(edges(line, { sub_line: { ...sides, ...width } })).toEqual(expected);
    expect(edges({ ...line, look: { sub_line: width } }, { sub_line: sides })).toEqual(expected);
  }
});
