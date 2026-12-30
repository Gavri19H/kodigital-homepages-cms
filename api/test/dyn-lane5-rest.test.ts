import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The real labelFields, cut from the script the editor page gets. The watcher here is a stand-in for the page's
// MutationObserver: new labels in the panel call labelFields again, as tidy does.
const from = inspectorLayoutScript.indexOf("var fieldNameIndex = 0;");
const to = inspectorLayoutScript.indexOf("function studioWords(entry)");

function editor() {
  const document = miniDocument('<html><body><div data-insp-root><div data-insp-entry="part-text"><p><input aria-label="Emoji"></p></div></div></body></html>');
  // mini-dom has no isConnected: a node is on the page when its topmost parent is the document's root.
  Object.defineProperty(MiniNode.prototype, "isConnected", { configurable: true, get(this: MiniNode) {
    let top: MiniNode = this;
    while (top.parentNode) top = top.parentNode;
    return top === document.root;
  } });
  const label = new Script("(function () {" + inspectorLayoutScript.slice(from, to) + "return labelFields; }())")
    .runInNewContext({ document }) as (entry: MiniNode) => void;
  const root = document.querySelector("[data-insp-root]")!;
  const entry = root.querySelector("[data-insp-entry]")!;
  const count = () => root.querySelectorAll("[data-insp-label]").length;
  function tidy() {
    const before = count();
    label(entry);
    if (count() !== before) setTimeout(tidy, 10);
  }
  return { document, root, entry, count, tidy };
}

beforeEach(() => {
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  delete (MiniNode.prototype as { isConnected?: boolean }).isConnected;
});

it("labels a field when it comes onto the page later", () => {
  const { document, root, count, tidy } = editor();
  root.remove();
  tidy();
  document.body!.appendChild(root);
  tidy();
  vi.advanceTimersByTime(2000);
  expect(count()).toBe(1);
  expect(root.querySelector("[data-insp-label]")!.textContent).toBe("Emoji");
});

it("comes to rest with a field outside the page: no new label in two seconds", () => {
  const { root, count, tidy } = editor();
  root.remove();
  const before = count();
  tidy();
  vi.advanceTimersByTime(2000);
  expect(count() - before).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the one label of a field on the page", () => {
  const { root, count, tidy } = editor();
  tidy();
  const first = root.querySelector("[data-insp-label]");
  expect(first).toBeTruthy();
  for (let i = 0; i < 5; i++) tidy();
  vi.advanceTimersByTime(2000);
  expect(count()).toBe(1);
  expect(root.querySelector("[data-insp-label]") === first).toBe(true);
});
