// Offline DOM probe for the static renderers. MiniNode's own selector
// engine only handles descendants. Exact rules also use siblings, relative
// selectors in :has(), and filtered child indices. Reject unfamiliar syntax
// instead of silently dropping conditions.
import { miniDocument, type MiniNode } from "./mini-dom";
import { paintLayoutCanvas } from "../../src/public/leadgen/dynamic/r6-p07/canvas";
import type { Data } from "./catalogue-edits";

type Match = (el: MiniNode) => boolean;
type Step = { join: string; test: Match };

function endOf(text: string, start: number) {
  const open = text[start], close = open === "(" ? ")" : "]";
  let depth = 1, quote = "";
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i]!;
    if (quote) { if (char === quote) quote = ""; }
    else if (char === '"' || char === "'") quote = char;
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return i;
  }
  throw Error("Unclosed CSS selector " + text);
}

function adjacent(node: MiniNode, join: string): MiniNode[] {
  if (join === " ") return node.all();
  if (join === ">") return node.children;
  const children = node.parentNode!.children;
  const next = children.indexOf(node) + 1;
  return children.slice(next, join === "+" ? next + 1 : undefined);
}

function walk(parent: MiniNode, steps: Step[], at = 0): MiniNode | undefined {
  const { join, test } = steps[at]!;
  for (const el of adjacent(parent, join)) {
    if (!test(el)) continue;
    if (at + 1 === steps.length) return el;
    const match = walk(el, steps, at + 1);
    if (match) return match;
  }
}

// :is and :not match the subject (rightmost compound) of a complex selector.
function matches(el: MiniNode, steps: Step[], at = steps.length - 1): boolean {
  const { join, test } = steps[at]!;
  if (!test(el)) return false;
  if (!at) return true;
  const parent = el.parentNode;
  if (!parent) return false;
  if (join === ">") return matches(parent, steps, at - 1);
  if (join === " ") {
    for (let p: MiniNode | null = parent; p; p = p.parentNode) if (matches(p, steps, at - 1)) return true;
    return false;
  }
  const siblings = parent.children;
  const i = siblings.indexOf(el);
  return siblings.slice(join === "+" ? Math.max(0, i - 1) : 0, i).some(s => matches(s, steps, at - 1));
}

function pseudo(name: string, arg: string): Match {
  if (name === "disabled") return el => el.hasAttribute("disabled");
  if (name === "checked") return el => el.checked || el.hasAttribute("selected");
  if (name === "is" || name === "not" || name === "has") {
    const choices = parse(arg);
    if (name === "has") return el => choices.some(s => walk(el, s));
    return el => choices.some(s => matches(el, s)) === (name === "is");
  }
  if (!/^(first|last|only|nth)-(child|of-type)$/.test(name)) throw Error("Unsupported pseudo " + name);
  const [ordinal, filter] = arg.split(/\s+of\s+/);
  const choices = filter && parse(filter);
  if (name.startsWith("nth") && !/^(\d+|even)$/.test(ordinal!)) throw Error("Unsupported index " + arg);
  return el => {
    const peers = el.parentNode?.children.filter(node =>
      (!name.endsWith("of-type") || node.tagName === el.tagName) && (!choices || choices.some(s => matches(node, s)))) ?? [];
    const index = peers.indexOf(el) + 1;
    if (!index) return false;
    if (name.startsWith("first")) return index === 1;
    if (name.startsWith("last")) return index === peers.length;
    if (name.startsWith("only")) return peers.length === 1;
    return ordinal === "even" ? index % 2 === 0 : index === Number(ordinal);
  };
}

function parse(selector: string): Step[][] {
  const groups: Step[][] = [[]];
  let rest = selector.trim();
  while (rest) {
    const join = /^[>~+]/.test(rest) ? rest[0]! : " ";
    if (join !== " ") rest = rest.slice(1).trimStart();
    const tests: Match[] = [];
    while (rest && !/^[\s,>+~]/.test(rest)) {
      if (rest[0] === "[") {
        const end = endOf(rest, 0);
        const attr = /^([\w-]+)(?:(\*?=)(?:"([^"]*)"|'([^']*)'|([\w-]+)))?$/.exec(rest.slice(1, end));
        if (!attr) throw Error("Unsupported attribute " + rest);
        const [, key, op, a, b, c] = attr, value = a ?? b ?? c;
        tests.push(el => {
          const actual = el.getAttribute(key!);
          return actual !== null && (!op || (op === "*=" ? actual.includes(value!) : actual === value));
        });
        rest = rest.slice(end + 1);
        continue;
      }
      const token = /^([.:#]?)([\w-]+|\*)/.exec(rest);
      if (!token) throw Error("Unsupported selector " + rest);
      const [, prefix, word] = token;
      rest = rest.slice(token[0].length);
      if (prefix === ":") {
        const end = rest.startsWith("(") ? endOf(rest, 0) : -1;
        tests.push(pseudo(word!, end < 0 ? "" : rest.slice(1, end)));
        rest = rest.slice(end + 1);
      } else if (prefix === ".") tests.push(el => el.classList.contains(word!));
      else if (prefix === "#") tests.push(el => el.id === word);
      else tests.push(el => word === "*" || el.tagName === word!.toUpperCase());
    }
    if (!tests.length) throw Error("Missing CSS target " + selector);
    groups.at(-1)!.push({ join, test: el => tests.every(test => test(el)) });
    rest = rest.trimStart();
    if (rest.startsWith(",")) { rest = rest.slice(1).trimStart(); groups.push([]); }
  }
  return groups;
}

export function renderedElement(markup: string, selector: string, role: string, canvasPart?: Data) {
  const doc = miniDocument(canvasPart ? "<head></head>" + markup : markup), root = doc.root;
  if (canvasPart) {
    for (const el of root.all()) Object.defineProperty(el, "parentElement", { get: () => el.parentNode });
    paintLayoutCanvas(doc as any, [canvasPart as any]);
  }
  // Only toggle a transient state on an existing control. For a pseudo
  // element its originating element must be present.
  if (role === "disabled") root.querySelector("[data-lg-continue]")?.setAttribute("disabled", "");
  if (role === "picked") root.querySelector("[data-lg-choice]")?.setAttribute("aria-checked", "true");
  for (const steps of parse(selector.replace(/::(?:after|before)/g, ""))) {
    const node = walk(root, steps);
    if (node) return node;
  }
}
