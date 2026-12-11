import { expect, it } from "vitest";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { miniDocument } from "./helpers/mini-dom";
import screens from "./fixtures/dyn-g-t10-walk-screens.json";

const source = [...screens.s35.components, ...screens.s37.components].find(n => n.type === "GridContainer")!;
it("draws the draft scratch cover in the script-free canvas and releases it without replacing its children", () => {
  const node = { ...source, props: { ...source.props, dyn: { scratch: { cover: "accent", text: "Reveal", hint: true } } } };
  const doc = miniDocument('<html><head></head><body><div data-question-id="' + node.question_id + '">' +
    node.children!.map(n => '<div data-question-id="' + n.question_id + '"></div>').join("") + '</div></body></html>');
  const first = doc.querySelector('[data-question-id="' + node.children![0]!.question_id + '"]');
  const undo = paintLayoutCanvas(doc as unknown as Parameters<typeof paintLayoutCanvas>[0], [node]);
  expect(doc.querySelector("[data-studio-layout-cover]")?.textContent).toContain("Reveal");
  expect(doc.querySelector("[data-studio-layout-hint]")).not.toBeNull();
  undo();
  expect(doc.querySelector("[data-studio-layout-cover]")).toBeNull();
  expect(doc.querySelector('[data-question-id="' + node.children![0]!.question_id + '"]')).toBe(first);
});

it("previews the tapped rank, its theme colour and count without changing the authored children", () => {
  const children = source.children!.slice(0, 2);
  const [a, b] = children.map(n => n.question_id);
  const node = { ...source, children, props: { dyn: {
    limit: { ranked: true, tap_order: "answer:goals", tap_rows: { [a!]: "a", [b!]: "b" }, colour_by_position: true },
  } } };
  const doc = miniDocument('<html><head></head><body><div data-question-id="' + node.question_id + '">' +
    children.map(n => '<div data-question-id="' + n.question_id + '"><span data-lg-var="ready:rank_position">?</span>' +
      '<span data-lg-var="ready:rank_count">?</span></div>').join("") + '</div></body></html>');
  const palette = { getPropertyValue: (name: string) => name === "--lg-dyn-visuals-bad" ? "#123456" : "" };
  Object.assign(doc, { defaultView: { getComputedStyle: () => palette }, documentElement: doc.querySelector("html") });
  const undo = paintLayoutCanvas(doc as unknown as Parameters<typeof paintLayoutCanvas>[0], [node], { "answer:goals": ["b", "a"] });
  const row = doc.querySelector('[data-question-id="' + b + '"]')!;
  expect(row.querySelector('[data-lg-var="ready:rank_position"]')?.textContent).toBe("1");
  expect(row.querySelector('[data-lg-var="ready:rank_count"]')?.textContent).toBe("2");
  expect(doc.querySelector("[data-studio-layout-styles]")?.textContent).toContain("#123456");
  undo();
  expect(row.querySelector('[data-lg-var="ready:rank_position"]')?.textContent).toBe("?");
  expect(doc.querySelector('[data-question-id="' + b + '"]')).toBe(row);
});

it("pins a sticky area in the canvas even when Studio's selection outline sets an inline position on it", () => {
  const stack = [...screens.s35.components, ...screens.s37.components].find(n => n.type === "Stack" && n.children?.length) ?? source;
  const node = { ...stack, props: { ...stack.props, dyn: { stick: { to: "bottom", leave_room: false } } } };
  const doc = miniDocument('<html><head></head><body><div data-question-id="' + node.question_id + '" style="position: relative;">' +
    node.children!.map(n => '<div data-question-id="' + n.question_id + '"></div>').join("") + '</div></body></html>');
  const undo = paintLayoutCanvas(doc as unknown as Parameters<typeof paintLayoutCanvas>[0], [node]);
  // Studio writes style="position: relative" on the selected node; only !important outranks an inline declaration.
  expect(doc.querySelector("[data-studio-layout-styles]")?.textContent).toMatch(/\{position:sticky!important;bottom:0/);
  undo();
  expect(doc.querySelector("[data-studio-layout-styles]")).toBeNull();
});
