// A small fake DOM for the "different here" panel tests: what look-panel/shell.ts and looks-copy/here-panel.ts use
// (createElement, attributes, children, listeners, ownerDocument), nothing more. Synthetic; no page is loaded.
export class FakeNode {
  attrs = new Map<string, string>();
  children: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  textContent = "";
  value = "";
  hidden = false;
  disabled = false;
  className = "";
  constructor(public tagName: string, public ownerDocument: FakeDocument) {}
  get firstChild(): FakeNode | null { return this.children[0] ?? null; }
  appendChild(child: FakeNode): FakeNode { return this.insertBefore(child, null); }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    child.parentNode?.removeChild(child);
    const at = ref === null ? this.children.length : this.children.indexOf(ref);
    this.children.splice(at < 0 ? this.children.length : at, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode): FakeNode {
    this.children = this.children.filter(c => c !== child);
    child.parentNode = null;
    return child;
  }
  setAttribute(name: string, value: string) { this.attrs.set(name, String(value)); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  hasAttribute(name: string) { return this.attrs.has(name); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  addEventListener(type: string, fn: (ev: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  fire(type: string) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this }); }
}
export interface FakeDocument { createElement(tag: string): FakeNode }
export function fakeDocument(): FakeDocument {
  const doc: FakeDocument = { createElement: (tag: string) => new FakeNode(tag.toUpperCase(), doc) };
  return doc;
}
export function walk(node: FakeNode, out: FakeNode[] = []): FakeNode[] {
  out.push(node);
  for (const child of node.children) walk(child, out);
  return out;
}
export const having = (root: FakeNode, name: string, value?: string) =>
  walk(root).filter(n => n.hasAttribute(name) && (value === undefined || n.getAttribute(name) === value));
export function one(root: FakeNode, name: string, value?: string): FakeNode {
  const found = having(root, name, value);
  if (found.length !== 1) throw new Error(`expected one [${name}${value === undefined ? "" : `="${value}"`}], found ${found.length}`);
  return found[0]!;
}
