/**
 * The smallest DOM that Preact's own render() needs, so a test can render a
 * real admin component (hooks, effects, clicks) in the node test environment,
 * with no browser and no extra package. Only what Preact 10 touches is here.
 */
type Listener = (this: FakeNode, event: { type: string; target: FakeNode; currentTarget: FakeNode; preventDefault(): void }) => void;

export class FakeNode {
  nodeType: number;
  localName: string;
  data = "";
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  attributes: Record<string, string> = {};
  style: Record<string, string> & { cssText?: string; setProperty(key: string, value: string): void };
  namespaceURI = "http://www.w3.org/1999/xhtml";
  // Preact lowercases an event name (onClick -> click) only when the element has the matching on* property.
  onclick = null;
  oninput = null;
  onchange = null;
  onsubmit = null;
  private listeners = new Map<string, Listener>();

  constructor(nodeType: number, localName = "") {
    this.nodeType = nodeType;
    this.localName = localName;
    this.style = { setProperty(key: string, value: string) { (this as Record<string, string>)[key] = value; } } as FakeNode["style"];
  }

  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get nextSibling(): FakeNode | null {
    if (this.parentNode === null) return null;
    const siblings = this.parentNode.childNodes;
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    if (node.parentNode !== null) node.parentNode.removeChild(node);
    const at = before === null ? -1 : this.childNodes.indexOf(before);
    if (at < 0) this.childNodes.push(node);
    else this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode): FakeNode { return this.insertBefore(node, null); }
  removeChild(node: FakeNode): FakeNode {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) this.childNodes.splice(at, 1);
    node.parentNode = null;
    return node;
  }
  setAttribute(name: string, value: unknown): void { this.attributes[name] = String(value); }
  removeAttribute(name: string): void { delete this.attributes[name]; }
  getAttribute(name: string): string | null { return Object.hasOwn(this.attributes, name) ? this.attributes[name]! : null; }
  hasAttribute(name: string): boolean { return Object.hasOwn(this.attributes, name); }
  addEventListener(type: string, listener: Listener): void { this.listeners.set(type, listener); }
  removeEventListener(type: string): void { this.listeners.delete(type); }
  dispatch(type: string): void {
    // Preact's event proxy reads its handlers from `this`, as a real browser calls it.
    this.listeners.get(type)?.call(this, { type, target: this, currentTarget: this, preventDefault() {} });
  }

  get textContent(): string {
    return this.nodeType === 3 ? this.data : this.childNodes.map((child) => child.textContent).join("");
  }
  /** Every element below this one (depth first) with this tag name. */
  findAll(localName: string): FakeNode[] {
    const found: FakeNode[] = [];
    for (const child of this.childNodes) {
      if (child.localName === localName) found.push(child);
      found.push(...child.findAll(localName));
    }
    return found;
  }
}

export interface FakeDocument {
  documentElement: FakeNode;
  createTextNode(data: unknown): FakeNode;
  createElementNS(namespace: string | null, localName: string): FakeNode;
  createElement(localName: string): FakeNode;
}

export function createFakeDocument(): FakeDocument {
  return {
    documentElement: new FakeNode(1, "html"),
    createTextNode(data: unknown) {
      const node = new FakeNode(3);
      node.data = String(data);
      return node;
    },
    createElementNS(_namespace: string | null, localName: string) { return new FakeNode(1, localName); },
    createElement(localName: string) { return new FakeNode(1, localName); },
  };
}
