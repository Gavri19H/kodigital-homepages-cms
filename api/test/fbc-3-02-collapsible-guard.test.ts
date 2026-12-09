import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Handlers = {
  populate(node: Part, root: MiniNode): void;
  collect(node: Part, root: MiniNode): void;
};

beforeAll(() => registerDynamicLanes([l3]));
afterAll(__resetDynamicRegistryForTests);

function studio() {
  const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
  const document = miniDocument(`<section>${group.html()}</section>`);
  const root = document.querySelector("section")!;
  const groups: Record<string, Handlers> = {};
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group(key: string, handlers: Handlers) { groups[key] = handlers; } } },
  });
  const handlers = groups.show_as!;
  return {
    root,
    note: root.querySelector("[data-fold-note]")!,
    populate(node: Part) {
      const before = JSON.stringify(node);
      handlers.populate(node, root);
      expect(JSON.stringify(node)).toBe(before);
    },
    pick(mode: string) {
      const radios = root.querySelectorAll('input[type="radio"]');
      for (const radio of radios) radio.checked = radio.value === mode;
      radios.find(radio => radio.checked)!.fire("change");
    },
    collect(node: Part) { handlers.collect(node, root); },
  };
}

function text(id: string, type: "TextBlock" | "Subheadline" | "QuestionHeadline" = "TextBlock"): Part {
  return { type, question_id: id, props: { text: id } };
}

function stack(id: string, ...children: Part[]): Part {
  return { type: "Stack", question_id: id, children };
}

const image: Part = { type: "ImageBlock", question_id: "map", props: { logoMediaId: "pictures/map.jpg" } };
const warning = "Fold-out needs items with a title. Add Fold-out items or pick List.";

it("warns as soon as Collapsible is picked on plain text and preserves the previous mode on collect", () => {
  const node = {
    type: "CardPanel" as const, question_id: "card", children: [text("intro"), text("details")],
    props: { width: "full", dyn: { show_as: { mode: "slides", nav: "arrows" }, limit: { max: 2 } } },
  };
  const before = JSON.stringify(node.props);
  const ui = studio();
  ui.populate(node);
  expect(ui.note.hidden).toBe(true);
  ui.pick("collapsible");
  expect(ui.note.textContent).toBe(warning);
  expect(ui.note.closest("[hidden]")).toBeNull();
  ui.collect(node);
  expect(ui.note.closest("[hidden]")).toBeNull();
  expect(JSON.stringify(node.props)).toBe(before);
  ui.pick("slides");
  expect(ui.note.hidden).toBe(true);
  ui.collect(node);
  expect(JSON.stringify(node.props)).toBe(before);
});

it.each([
  { label: "an empty container", items: [] },
  { label: "a wrapped title and a body in a different item", items: [stack("item", stack("wrap", text("title"))), image] },
  { label: "an item with a body but no title component", items: [stack("item", image, { type: "Spacer", question_id: "gap" })] },
])("keeps props absent for $label", ({ items }) => {
  const node = stack("list", ...items);
  const ui = studio();
  ui.populate(node);
  ui.pick("collapsible");
  ui.collect(node);
  expect(ui.note.closest("[hidden]")).toBeNull();
  expect(node).not.toHaveProperty("props");
});

it.each(["TextBlock", "QuestionHeadline", "Subheadline"] as const)(
  "saves fold settings when an item has a nested %s and a sibling beside its wrapper", type => {
    const node = stack("list", text("intro"), stack("item", image, stack("title_wrap", text("title", type))));
    const ui = studio();
    ui.populate(node);
    ui.pick("collapsible");
    expect(ui.note.hidden).toBe(true);
    expect(ui.root.querySelector("#lg-l3-first_open")!.closest("[hidden]")).toBeNull();
    ui.root.querySelector("#lg-l3-first_open")!.checked = true;
    ui.root.querySelector("#lg-l3-single_open")!.checked = true;
    ui.root.querySelector("#lg-l3-open_title")!.value = "Show less";
    ui.collect(node);
    expect(node.props).toEqual({ dyn: { show_as: {
      mode: "collapsible", first_open: true, single_open: true, open_title: "Show less",
    } } });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  },
);

it.each([
  { label: "plain text", items: [text("plain")] },
  { label: "a titled item", items: [stack("item", text("title"), image)] },
])("keeps an untouched stored fold byte-identical on $label and allows an explicit switch to List", ({ items }) => {
  const node = {
    ...stack("list", ...items),
    props: { dyn: { limit: { max: 3 }, show_as: { single_open: false, open_title: "", mode: "collapsible" } } },
  };
  const before = JSON.stringify(node.props);
  const ui = studio();
  ui.populate(node);
  expect(ui.root.querySelector('input[value="collapsible"]')!.checked).toBe(true);
  ui.collect(node);
  expect(JSON.stringify(node.props)).toBe(before);
  ui.pick("list");
  expect(ui.note.hidden).toBe(true);
  ui.collect(node);
  expect(node.props).toEqual({ dyn: { limit: { max: 3 } } });
});

it("checks the current children on collect and clears the warning once the item has a body again", () => {
  const item = stack("item", text("title"), image);
  const node = stack("list", item);
  const ui = studio();
  ui.populate(node);
  ui.pick("collapsible");
  expect(ui.note.hidden).toBe(true);
  item.children!.pop();
  ui.collect(node);
  expect(node).not.toHaveProperty("props");
  expect(ui.note.hidden).toBe(false);
  item.children!.push(image);
  ui.collect(node);
  expect(ui.note.hidden).toBe(true);
  expect(node.props).toEqual({ dyn: { show_as: { mode: "collapsible" } } });
});
