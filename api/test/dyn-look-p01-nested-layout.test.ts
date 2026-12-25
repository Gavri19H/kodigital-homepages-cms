import { createHash } from "node:crypto";
import { parse } from "postcss";
import { expect, it, vi } from "vitest";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { PART_LOOK_TYPES } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { LOOK_SCOPE, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { ROLES } from "../src/public/leadgen/look/roles";
import type { Looks } from "../src/public/leadgen/look/shape";
import { drawnParts } from "../src/public/leadgen/serve";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

ensureDynamicRegistered();
const design = getFunnelDesign();
const bp = design.breakpoints;
const box = { "box.fill.colour": "#125689", "box.corners.all": 13, "box.shadow.blur": 7,
  "place.above": 17, "place.below": 19, "box.corners.all@phone": 9, "box.corners.all@desktop": 22 };
const declarations = [
  ["background-color:#125689"], ["border-radius:13px"], ["box-shadow:0px 0px 7px 0px currentColor"],
  ["margin-top:17px"], ["margin-bottom:19px"],
  ["border-radius:9px", "lg-page (max-width: 480px)"], ["border-radius:22px", "lg-page (min-width: 640px)"],
] as const;

function part(kind: string, id: number, look?: Looks, children?: Part[]): Part {
  return { ...makePart("part-" + kind, id), look, ...(children && { children }) } as Part;
}

// Mini DOM handles compounds and descendant chains. Resolve direct children too.
// These plain stacks have no show-as, sticky or scratch decoration.
function matches(root: MiniNode, selector: string) {
  const plain = selector.replace(/:where\(([^()]+)\)/g, "$1")
    .replace(":not([data-lg-show-as]):not([data-lg-stick]):not(:has(> [data-lg-scratch-cover]))", "");
  const [first, ...children] = plain.split(/\s*>\s*/);
  let nodes = root.querySelectorAll(first!);
  for (const child of children) nodes = nodes.flatMap(n => n.querySelectorAll(child).filter(c => c.parentNode === n));
  return nodes;
}

function draw(nodes: Part[], css = partLookSheet("", drawnParts(nodes), bp)) {
  const root = parseHtml(renderSectionComponents(nodes, design));
  const sheet = parse(css);
  function targets(declaration: string, container?: string) {
    const hits = new Set<MiniNode>();
    sheet.walkRules(rule => {
      if ((rule.parent?.type === "atrule" ? rule.parent.params : undefined) !== container) return;
      if (!rule.nodes.some(d => d.type === "decl" && d.important && d.prop + ":" + d.value === declaration)) return;
      for (const selector of rule.selectors) for (const node of matches(root, selector)) hits.add(node);
    });
    return [...hits];
  }
  return { root, targets, css };
}

for (const [outer, inner, role, selector] of [
  ["card", "card", "info_card", ".lg-card-panel"],
  ["group", "group", "group_box", ".lg-stack"],
  ["group", "contact", "group_box", ".lg-stack"],
  ["card", "group", "slot", ".lg-el"],
  ["group", "columns", "slot", ".lg-el"],
  ["columns", "grid", "slot", ".lg-el"],
  ["grid", "columns", "slot", ".lg-el"],
] as const) {
  it(inner + " in " + outer + " keeps its own box at every width", () => {
    const child = part(inner, 2, undefined, inner === "contact" ? undefined : [part("text", 3)]);
    if (role === "slot") child.layout = { width: "m" }; // a real placement wrapper without a look
    const { root, targets, css } = draw([part(outer, 1, { [role]: box }, [child])]);
    const boxes = root.querySelectorAll(selector);
    expect(boxes).toHaveLength(2);
    const tag = '[data-lg-look="' + boxes[0]!.getAttribute("data-lg-look") + '"]';
    expect(css).toContain(tag);
    for (const [decl, query] of declarations) {
      expect.soft(targets(decl, query).map(n => boxes.indexOf(n)), decl).toEqual([0]);
    }
    // The spacing resets must use the same restricted target as the value itself.
    expect(css.includes(tag + " " + selector)).toBe(false);
  });
}

it("a pinned layout paints its own bar alone", async () => {
  const { stickHooks } = await vi.importActual<{
    stickHooks: { decorateComponent(part: object, element: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l3/client/stick");
  const inner = part("sticky", 2, undefined, [part("text", 3)]);
  const outer = part("sticky", 1, { pinned_bar: box }, [inner]);
  const { root, targets } = draw([outer]);
  vi.stubGlobal("document", miniDocument("<head></head>"));
  try {
    for (const node of [outer, inner]) {
      const bar = root.querySelector('[data-question-id="' + node.question_id + '"]')!;
      Object.assign(bar, { dataset: { set lgStick(edge: string) { bar.setAttribute("data-lg-stick", edge); } } });
      stickHooks.decorateComponent(toPublicComponent(node), bar);
    }
  } finally { vi.unstubAllGlobals(); }
  const bars = root.querySelectorAll("[data-lg-stick]");
  expect(bars).toHaveLength(2);
  expect(targets("background-color:#125689").map(n => bars.indexOf(n))).toEqual([0]);
});

it("a layout slot height still reaches a wrapped Slider", () => {
  const slider = part("slider", 2);
  slider.layout = { width: "m" };
  const { root, targets } = draw([part("group", 1, { slot: { "size.height": "90px" } }, [slider])]);
  const boxes = root.querySelectorAll(".lg-el,.lg-range");
  expect(root.querySelector(".lg-el .lg-el .lg-range")).toBeTruthy();
  expect(boxes).toHaveLength(3);
  expect(targets("height:90px").map(n => boxes.indexOf(n))).toEqual([0, 2]);
});

it("does not send a Card's group box values to the Group immediately inside it", () => {
  const look = { info_card: box, group_box: box };
  const { root, targets } = draw([part("card", 1, look, [part("group", 2, undefined, [part("text", 3)])])]);
  expect(root.querySelector(".lg-card-panel .lg-stack")).toBeTruthy();
  for (const [decl, query] of declarations) {
    expect(targets(decl, query).map(n => n.className), decl).toEqual(["lg-card-panel"]);
  }
});

it("keeps a wrapped Card's own panel and text, leaving the inner Card its own corners", () => {
  const look = { slot: { "place.offset_x": 2 }, info_card: box, info_card_text: { "text.colour": "#121212" } };
  const inner = part("card", 3, { info_card: { "box.corners.all": 24 } }, [part("text", 4)]);
  const { root, targets } = draw([part("card", 1, look, [part("text", 2), inner])]);
  const cards = root.querySelectorAll(".lg-card-panel");
  expect(cards).toHaveLength(2);
  expect(targets("border-radius:13px").map(n => cards.indexOf(n))).toEqual([0]);
  expect(targets("border-radius:24px").map(n => cards.indexOf(n))).toEqual([1]);
  expect(targets("color:#121212")).toContain(root.querySelector(".lg-text-heading,.lg-text-body"));
});

it("O2 draws X on C when A shares X and B's Y is written later", () => {
  const x = { info_card: { "box.corners.all": 13 } }, y = { info_card: { "box.corners.all": 24 } };
  const { root, targets } = draw([part("card", 1, x, [part("text", 4)]),
    part("card", 2, y, [part("card", 3, x, [part("text", 5)])])]);
  const cards = root.querySelectorAll(".lg-card-panel");
  expect(cards).toHaveLength(3);
  expect(targets("border-radius:13px").map(n => cards.indexOf(n))).toEqual([0, 2]);
  expect(targets("border-radius:24px").map(n => cards.indexOf(n))).toEqual([1]);
});

it("a leaf sharing the layout's slot look first cannot extend it to a nested slot", () => {
  const look = { slot: { "box.corners.all": 13 } };
  const inner = { ...part("grid", 3, undefined, [part("text", 4)]), layout: { nudge_x: 2 } };
  const { root, targets } = draw([part("text", 1, look), part("columns", 2, look, [inner])]);
  const slots = root.querySelectorAll(".lg-el");
  expect(slots).toHaveLength(3);
  expect(targets("border-radius:13px").map(n => slots.indexOf(n))).toEqual([0, 1]);
});

it("a Contact keeps its fields and a Group keeps its answers and button", () => {
  const look = { group_box: box, answer_card: { "box.corners.all": 11 }, button: { "box.corners.all": 12 } };
  const contact = part("contact", 2, { input: { "box.corners.all": 14 } });
  const { root, targets } = draw([part("group", 1, look, [contact, part("choice", 3), part("button", 4)])]);
  for (const [n, selector] of [[11, "[data-lg-choice]"], [12, ".lg-continue"], [14, ".lg-input"]] as const) {
    const expected = root.querySelectorAll(selector);
    expect(expected.length, selector).toBeGreaterThan(0);
    expect(targets("border-radius:" + n + "px")).toEqual(expected);
  }
});

for (const level of ["saved", "funnel"]) {
  it(level + " looks still match both levels of every layout box", () => {
    const look = { info_card: { "box.corners.all": 13 }, group_box: { "box.corners.all": 13 },
      slot: { "box.corners.all": 13 } };
    const nodes = [part("card", 1, undefined, [part("card", 2)]), part("group", 3, undefined, [part("contact", 4)]),
      part("columns", 5, undefined, [part("grid", 6)])];
    nodes[2]!.layout = nodes[2]!.children![0]!.layout = { width: "m" };
    const { root, targets } = draw(nodes, themeLookSheet("", { [level]: look }, bp));
    const boxes = root.querySelectorAll(".lg-card-panel,.lg-stack,.lg-el");
    expect(boxes).toHaveLength(6);
    expect(new Set(targets("border-radius:13px"))).toEqual(new Set(boxes));
  });
}

it("preserves the exact feace28ff sheet for every leaf role, including shared roles", () => {
  const types = { ...PART_LOOK_TYPES, ContinueButton: "part-button" };
  // list_icon came later: without it the sheet of every other role is still the pinned one.
  const leaves = ROLES.filter(({ id }) => id !== "list_icon").flatMap(({ id, elements }) => {
    const entry = Object.entries(types).find(([key, part]) =>
      !["CardPanel", "Stack", "Columns", "GridContainer"].includes(key.split("?")[0]!) && elements.some(e => e.part === part));
    return entry ? [{ type: entry[0].split("?")[0], look: { [id]: { "box.fill.colour": "#125689", "place.above": 17,
      "box.corners.all@phone": 9, "size.height@desktop": "90px" } } }] : [];
  });
  // 24 Dec: this sheet differs from 4f2c8f33a's by the unit switch rules of batch 2 and C1's tile value, line for line.
  // Without the role "link" (C1). With the tile value back in big_number, which C1 took out, it is feace28ff's sheet.
  // 24 Dec, walk 23/24 (0e3e7fa12, 631ab65ef): a group's height is a minimum, and on the scale a label's box is its zone name,
  // not the tick numbers or the whole track. Compared line for line with 794bfe80's sheet, nothing else differs.
  expect(leaves).toHaveLength(32);
  const before = leaves.filter(leaf => !Object.hasOwn(leaf.look, "link"));
  expect(before).toHaveLength(31);
  // 24 Dec, the words beside the mark (163ddfe25 before): four roles draw more in a part's own look, the other 27 of these keep 163ddfe25's text.
  // - field_label, error_text: the same declarations, with selectors added for the label and the error text beside the tagged field.
  // - input: a margin goes to the box around the fields of Address, Amount and Name, the icon's box or the country picker's row; the fields in it get none.
  // - chip: the words of a plan badge follow the stored fill (--lg-dyn-ink-checkout-badge).
  // Rulings: the "Other" answer takes the background of the answers (7 rules added in the first sheet), and the space of a
  // question with a field stands around the whole question (input, field_label rules).
  const CHANGED = ["field_label", "error_text", "input", "chip"];
  const sheet = (changed: boolean) => createHash("sha256").update(partLookSheet(LOOK_SCOPE,
    before.filter(leaf => CHANGED.includes(Object.keys(leaf.look)[0]!) === changed), bp)).digest("hex");
  expect({ unchanged: sheet(false), changed: sheet(true) }).toEqual({ unchanged: "6b7abaf5aef31fb9a3dbd16d19f71adf1f95da8591c1f10e82fdf7aa57e2aa8f",
    changed: "3f8cb01a4a549aee253a80abed27a470cc4e2e20ed5c0872cdef3efcdb7915a6" });
});
