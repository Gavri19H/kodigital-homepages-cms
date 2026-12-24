// The sheet of the parts' own looks writes each look once, at its first place on the page. A part inside another then has to keep its own
// value: its rule stands behind the rule of the part around it, for every value both hold, wherever the look was used first.
// Without a browser; the drawn case is in dyn-look-192-text-size-drawn.
import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, lookAttrs, partLookSheet } from "../src/public/leadgen/look/css";

type A = Record<string, any>;
const design = getFunnelDesign(), bp = design.breakpoints;
const sheet = (nodes: A[]) => partLookSheet(LOOK_SCOPE, nodes, bp, { design });
const id = (look: A) => lookAttrs({ look } as never)["data-lg-look"]!;
const text = (look?: A): A => ({ type: "TextBlock", question_id: "t", props: { role: "heading" }, ...(look && { look }) });
const card = (look: A | undefined, ...children: A[]): A => ({ type: "CardPanel", question_id: "c", props: {}, ...(look && { look }), children });
/** The looks in the order their rules are written; the sheet writes all rules of a look together. */
const order = (nodes: A[]) => [...new Set([...sheet(nodes).matchAll(/data-lg-look="([^"]+)"/g)].map(m => m[1]!))];
const words = (key: string, value: unknown) => ({ info_card_text: { [key]: value } }), head = (key: string, value: unknown) => ({ headline: { [key]: value } });
const VALUES: [string, unknown, unknown][] = [["text.size", 30, 17], ["text.colour", "#AA0000", "#0000AA"], ["text.weight", 800, 400], ["text.line_height", "1.2x", "1.8x"], ["text.align", "left", "right"]];

it.each(VALUES)("%s: the same text before the card and in it keeps its own", (key, around, own) => {
  const outer = words(key, around), inner = head(key, own);
  for (const nodes of [[text(inner), card(outer, text(inner))], [card(outer, text(inner)), text(inner)], [text(inner), card(outer, text(inner)), text(inner)],
    [text(inner), card(outer, { type: "Stack", question_id: "s", props: {}, children: [text(inner)] })]])
    expect(order(nodes)).toEqual([id(outer), id(inner)]);
  expect(order([text(head(key + "@desktop", own)), card(outer, text(head(key + "@desktop", own)))]), "for one width").toEqual([id(outer), id(head(key + "@desktop", own))]);
});

it("two cards one in the other: outer card, inner card, text", () => {
  const a = words("text.size", 30), b = words("text.size", 24), t = head("text.size", 17);
  for (const before of [[], [text(t)], [card(b)], [text(t), card(b)], [card(b, text(t))]])
    expect(order([...before, card(a, card(b, text(t)))])).toEqual([id(a), id(b), id(t)]);
});

it("two cards each in the other can't both be served: every look is still written once", () => {
  const a = words("text.size", 30), b = words("text.size", 24);
  expect(order([card(a, card(b)), card(b, card(a))]).sort()).toEqual([id(a), id(b)].sort());
});

it("looks that don't meet keep their sheet: the parts one after the other, as written before", () => {
  const each = (nodes: A[]) => nodes.map(n => sheet([{ ...n, children: undefined }])).join("");
  const colour = words("text.colour", "#AA0000"), size = head("text.size", 17), other = head("text.size", 21);
  // No value both hold; no part inside another; the text used first inside the card.
  for (const [nodes, flat] of [
    [[text(size), card(colour, text(size))], [text(size), card(colour)]],
    [[text(size), text(other), card(undefined, text(size))], [text(size), text(other)]],
    [[text(size), card(words("text.size", 30)), text(other)], [text(size), card(words("text.size", 30)), text(other)]],
    [[card(words("text.size", 30), text(size)), text(other)], [card(words("text.size", 30)), text(size), text(other)]],
  ] as [A[], A[]][]) expect(sheet(nodes)).toBe(each(flat));
});

it("a value emptied again leaves the sheet of the page without it; a page without looks has none", () => {
  const outer = words("text.size", 30);
  expect(sheet([text({ headline: {} }), card(outer, text({ headline: {} }))])).toBe(sheet([text(), card(outer, text())]));
  expect(sheet([text(), card(undefined, text())])).toBe("");
});
