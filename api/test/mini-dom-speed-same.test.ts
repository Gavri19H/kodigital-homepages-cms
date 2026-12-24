import { deepStrictEqual, strictEqual, throws } from "node:assert";
import { expect, it } from "vitest";
import { miniDocument, MiniNode, type MiniParentNode } from "./helpers/mini-dom";

// A fresh preorder walk and predicates written out independently of the selector parser.
function descendants(root: MiniNode): MiniNode[] {
  const out: MiniNode[] = [];
  for (const child of root.children) out.push(child, ...descendants(child));
  return out;
}

function nearest(node: MiniNode | null, test: (n: MiniNode) => boolean): MiniNode | null {
  while (node?.nodeType === 1) {
    if (test(node)) return node;
    node = node.parentNode;
  }
  return null;
}

const hot = (n: MiniNode) => n.className.split(/[ \t\n\f\r]+/).includes("hot");
const label = (n: MiniNode) => n.getAttribute("data-x") === "two, words";
const selectors: [string, (n: MiniNode) => boolean][] = [
  ["*", () => true],
  ["section > .hot", n => hot(n) && n.parentNode?.tagName === "SECTION"],
  ["b:not(.hot, #dup)", n => n.tagName === "B" && !hot(n) && n.id !== "dup"],
  ["b + i", n => n.tagName === "I" && n.parentNode!.children[n.parentNode!.children.indexOf(n) - 1]?.tagName === "B"],
  ["#dup", n => n.id === "dup"],
  [".hot", hot],
  ['[class="hot cold"]', n => n.className === "hot cold"],
  ["[id=dup]", n => n.getAttribute("id") === "dup"],
  ["[data-x]", n => n.hasAttribute("data-x")],
  ["[data-x='two, words']", label],
  ["b.hot.cold[data-x]", n => n.tagName === "B" && hot(n) && n.classList.contains("cold") && n.hasAttribute("data-x")],
  ['b, [data-x="two, words"], #dup, .hot', n => n.tagName === "B" || label(n) || n.id === "dup" || hot(n)],
  ["section .hot", n => hot(n) && !!nearest(n.parentNode, a => a.tagName === "SECTION")],
  ["section [data-x]", n => n.hasAttribute("data-x") && !!nearest(n.parentNode, a => a.tagName === "SECTION")],
  ["[data-x] b #dup", n => n.id === "dup" && !!nearest(n.parentNode, a => a.tagName === "B" &&
    !!nearest(a.parentNode, b => b.hasAttribute("data-x")))],
];

it("matches a fresh walk after seeded attribute edits, moves and replacements", () => {
  let seed = 22034;
  const random = (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * limit / 2 ** 32);
  };
  const pick = <T>(items: T[]) => items[random(items.length)]!;
  for (let tree = 0; tree < 8; tree++) {
    const doc = miniDocument('<main><section data-x><b class="hot cold" id="dup"></b></section><b id="dup"></b></main>');
    const main = doc.querySelector("main")!;
    const create = () => {
      const node = doc.createElement(pick(["b", "i", "section"]));
      node.className = pick(["", "hot", "hot\tcold", "cold\u00a0hot", "hotter"]);
      if (random(2)) node.setAttribute("id", "dup");
      if (random(2)) node.setAttribute("data-x", "two, words");
      return node;
    };
    for (let i = 0; i < 16; i++) pick(descendants(doc.root)).appendChild(create());

    for (let step = 0; step < 36; step++) {
      const nodes = descendants(doc.root);
      const target = pick(nodes.slice(1));
      const parent = target.parentNode as MiniParentNode;
      for (const [selector, match] of selectors) {
        const expected = nodes.filter(match);
        const actual = doc.querySelectorAll(selector);
        strictEqual(actual.length, expected.length, selector);
        expected.forEach((node, i) => strictEqual(actual[i], node, selector));
        strictEqual(doc.querySelector(selector), expected[0] ?? null, selector);
        strictEqual(target.closest(selector), nearest(target, match), selector);
      }
      for (const id of ["", "dup", "a:b"]) {
        strictEqual(doc.getElementById(id), nodes.find(n => n.id === id) ?? null);
      }
      switch (random(12)) {
        case 0: target.setAttribute("id", "a:b"); break;
        case 1: target.removeAttribute("data-x"); break;
        case 2: target.classList.add("hot"); break;
        case 3: target.classList.remove("hot"); break;
        case 4: target.className = "hot cold"; break;
        case 5: target.setAttribute("data-x", "two, words"); break;
        case 6: main.appendChild(target); break;
        case 7: parent.removeChild(target); break;
        case 8: target.textContent = "new"; break;
        case 9: target.innerHTML = '<b class="hot" id="dup" data-x></b>'; break;
        case 10: parent.replaceChild(create(), target); break;
        case 11: {
          const fragment = doc.createDocumentFragment();
          fragment.appendChild(create());
          fragment.appendChild(create());
          parent.replaceChild(fragment, target);
          break;
        }
      }
      if (main.firstChild === null) main.appendChild(create());
    }
  }
});

it("keeps scoped matching, direct edits and returned arrays independent", () => {
  const doc = miniDocument('<div><section><b id="dup"></b><i id="dup"></i></section></div>');
  const scope = doc.querySelector("section")!;
  const children = scope.childNodes;
  const attrs = children[0]!.attrs;
  const before = scope.querySelectorAll("#dup");
  expect(scope.querySelector("section b")).toBe(before[0]);
  // An ancestor outside the scope counts, one that isn't there never does.
  expect(scope.querySelector("div b")).toBe(before[0]);
  expect(scope.querySelector("missing b")).toBeNull();
  expect(doc.querySelector("missing b")).toBeNull();
  children.reverse();
  expect(doc.getElementById("dup")).toBe(before[1]);
  expect(scope.querySelector("[class=hot]")).toBeNull();
  attrs.set("class", "hot");
  expect(scope.querySelector("[class=hot]")).toBe(before[0]);
  expect(scope.querySelector(".hot")).toBe(before[0]);
  attrs.clear();
  expect(scope.querySelector(".hot")).toBeNull();
  expect(scope.querySelector("[class=hot]")).toBeNull();
  expect(scope.querySelectorAll("#dup")).toHaveLength(1);
  Object.defineProperty(before[0]!, "id", { value: "custom" });
  expect(doc.getElementById("custom")).toBe(before[0]);
  expect(scope.querySelector("#custom")).toBe(before[0]);
  before.length = 0;
  expect(scope.querySelectorAll("*")).toHaveLength(2);
});

it("a replaced method is followed or refused, never missed", () => {
  const doc = miniDocument('<div id="a"><b class="x"></b></div>');
  const a = doc.getElementById("a")!;
  const other = new MiniNode("i");
  a.querySelectorAll = () => [other];
  expect(a.querySelector("b")).toBe(other);
  const b = doc.querySelector("b.x")!;
  b.getAttribute = () => "y";
  expect(() => doc.querySelector(".y")).toThrow("getAttribute was replaced");
  expect(() => Object.defineProperty(new MiniNode("p"), "childNodes", { value: [] })).toThrow();
  const c = new MiniNode("p");
  c.all = () => [];
  expect(() => c.querySelectorAll("b")).toThrow("all() was replaced");
});

it("reads every part of a selector, or refuses it", () => {
  const doc = miniDocument('<main><p id="a" class="x"><b id="b"></b><i id="c" data-v="one two"></i></p><p id="d"><b id="e"><i id="f"></i></b></p></main>');
  const ids = (selector: string) => doc.querySelectorAll(selector).map(n => n.id).join("");
  deepStrictEqual(["p > i", "p i", "p > b + i", "b ~ i", "main > :not(.x) i", "p:has(> i)", "[data-v~=two]", "[data-v^='one']", "[data-v$=one]",
    "p :nth-child(1 of i)", ":is(b, i):empty", "p:first-child > :last-child"].map(ids), ["c", "cf", "c", "c", "f", "a", "c", "c", "", "cf", "bcf", "c"]);
  strictEqual(doc.getElementById("d")!.querySelectorAll(":scope > i, :scope > b").map(n => n.id).join(""), "e");
  for (const selector of ["", "p >", "> p", "p,", "p:hover", "p[", "p::before b", "p:not(", "a & b"]) throws(() => doc.querySelectorAll(selector), /mini-dom: selector/, selector);
});
