// A small DOM for running an admin page's own inline (ES5) script against the
// page's REAL server-rendered HTML in node:vm. jsdom / happy-dom are not
// installed (no-new-deps), so this covers just what the admin islands use:
// a tolerant HTML parser (tags, attributes, text, comments, raw <script> /
// <style>, <template> content), simple CSS selectors (tag, #id, .class,
// [attr], [attr="v"], compounds and descendant chains), form values
// (input / select / textarea / checkbox), `hidden`, bubbling events, and the
// few element methods the scripts call (closest, focus, scrollIntoView,
// cloneNode, importNode).

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea"]);

function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

type Listener = (ev: MiniEvent) => void;

export interface MiniEvent {
  type: string;
  target: MiniNode;
  key?: string;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation?(): void;
}

// Two small Bloom filters summarize the attribute names and values in a
// subtree. Bits only accumulate: collisions and removals cost an extra visit,
// never a false match. Bound the work for large inline attribute values.
function attributeBit(text: string): number {
  let hash = 0;
  for (let i = Math.max(0, text.length - 32); i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return 1 << (hash ^ (hash >>> 16));
}

const findId = Symbol("findId");

export class MiniNode {
  nodeType: number;
  tagName: string;
  #attrs = new Map<string, string>();
  #children: MiniNode[] = [];
  #parent: MiniNode | null = null;
  #attributeBits = 0;
  #valueBits = 0;
  private readonly creatingDocument?: MiniDocument;
  private assignedDocument?: MiniDocument;
  text = "";
  listeners = new Map<string, Listener[]>();
  content: MiniNode | null = null; // <template>
  focused = false;
  scrolled = false;
  style: Record<string, string> = {};
  private valueProp: string | null = null;
  private checkedProp: boolean | null = null;
  disabled = false;

  constructor(tag: string, nodeType = 1, ownerDocument?: MiniDocument) {
    Object.defineProperties(this, nodeProperties);
    // Fixture subclasses can provide their own getAttribute implementation.
    if (new.target !== MiniNode) this.#includeAttributes(-1, -1);
    this.tagName = tag.toUpperCase();
    this.nodeType = nodeType;
    this.creatingDocument = ownerDocument;
    if (this.tagName === "TEMPLATE") this.content = new MiniNode("#fragment", 11, ownerDocument);
  }

  get ownerDocument(): MiniDocument | undefined {
    return this.assignedDocument ?? this.creatingDocument;
  }
  set ownerDocument(doc: MiniDocument | undefined) {
    this.assignedDocument = doc;
  }

  #includeAttributes(bits: number, values: number): void {
    let node: MiniNode | null = this;
    while (node && ((node.#attributeBits & bits) !== bits || (node.#valueBits & values) !== values)) {
      node.#valueBits |= values;
      node.#attributeBits |= bits;
      node = node.parentNode;
    }
  }

  // Fixtures also edit the public map and array directly. Once either
  // escapes, we must always search this branch, even on later queries.
  get attrs(): Map<string, string> {
    this.#includeAttributes(-1, -1);
    return this.#attrs;
  }
  set attrs(value: Map<string, string>) {
    this.#includeAttributes(-1, -1);
    this.#attrs = value;
  }
  get childNodes(): MiniNode[] {
    this.#includeAttributes(-1, -1);
    return this.#children;
  }
  set childNodes(value: MiniNode[]) {
    this.#includeAttributes(-1, -1);
    this.#children = value;
  }
  get parentNode(): MiniNode | null {
    return this.#parent;
  }
  set parentNode(value: MiniNode | null) {
    // A direct reassignment need not remove this node from the old array.
    if (this.#parent) this.#parent.#includeAttributes(-1, -1);
    this.#parent = value;
    if (value) value.#includeAttributes(this.#attributeBits, this.#valueBits);
  }

  // --- attributes -----------------------------------------------------------
  getAttribute(n: string): string | null {
    return this.#attrs.get(n) ?? null;
  }
  setAttribute(n: string, v: string): void {
    const value = String(v);
    this.#attrs.set(n, value);
    this.#includeAttributes(attributeBit(n), attributeBit(value));
    if (n === "disabled") this.disabled = true;
  }
  removeAttribute(n: string): void {
    this.#attrs.delete(n);
    if (n === "disabled") this.disabled = false;
  }
  hasAttribute(n: string): boolean {
    return this.#attrs.has(n);
  }
  get id(): string {
    return this.getAttribute("id") ?? "";
  }
  get className(): string {
    return this.getAttribute("class") ?? "";
  }
  set className(v: string) {
    this.setAttribute("class", v);
  }
  get classList(): { add(c: string): void; remove(c: string): void; contains(c: string): boolean } {
    const self = this;
    const list = (): string[] => self.className.split(/\s+/).filter(Boolean);
    return {
      add(c: string) { const l = list(); if (!l.includes(c)) self.className = [...l, c].join(" "); },
      remove(c: string) { self.className = list().filter((x) => x !== c).join(" "); },
      contains(c: string) { return list().includes(c); },
    };
  }
  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }
  set hidden(on: boolean) {
    if (on) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }

  // --- tree -----------------------------------------------------------------
  get children(): MiniNode[] {
    return this.#children.filter((c) => c.nodeType === 1);
  }
  get firstChild(): MiniNode | null {
    return this.#children[0] ?? null;
  }
  appendChild(child: MiniNode): MiniNode {
    if (child.nodeType === 11) {
      for (const c of [...child.#children]) this.appendChild(c);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.#children.push(child);
    return child;
  }
  removeChild(child: MiniNode): MiniNode {
    this.#children = this.#children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.text;
    return this.#children.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    for (const c of this.#children) c.parentNode = null;
    this.#children = [];
    if (v !== "") {
      const t = new MiniNode("#text", 3, this.ownerDocument);
      t.text = String(v);
      this.appendChild(t);
    }
  }
  // innerHTML (X15): serialise / re-parse the children, for scripts that
  // build markup through a scratch element (the block editor's sanitizer).
  get innerHTML(): string {
    const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const ser = (n: MiniNode): string => {
      if (n.nodeType === 3) return esc(n.text);
      if (n.nodeType !== 1) return n.#children.map(ser).join("");
      const tag = n.tagName.toLowerCase();
      let attrs = "";
      for (const [k, v] of n.#attrs) attrs += ` ${k}="${esc(v).replace(/"/g, "&quot;")}"`;
      if (VOID.has(tag)) return `<${tag}${attrs}>`;
      return `<${tag}${attrs}>${n.#children.map(ser).join("")}</${tag}>`;
    };
    return this.#children.map(ser).join("");
  }
  set innerHTML(html: string) {
    for (const c of this.#children) c.parentNode = null;
    this.#children = [];
    for (const c of [...parseHtml(String(html), this.ownerDocument).childNodes]) this.appendChild(c);
  }
  cloneNode(deep = false, ownerDocument = this.ownerDocument): MiniNode {
    const copy = new MiniNode(this.tagName, this.nodeType, ownerDocument);
    copy.text = this.text;
    for (const [k, v] of this.#attrs) copy.#attrs.set(k, v);
    copy.#attributeBits = this.#attributeBits;
    copy.#valueBits = this.#valueBits;
    if (deep) {
      for (const c of this.#children) copy.appendChild(c.cloneNode(true, ownerDocument));
      if (this.content && copy.content) for (const c of this.content.#children) copy.content.appendChild(c.cloneNode(true, ownerDocument));
    }
    return copy;
  }
  all(): MiniNode[] {
    const out: MiniNode[] = [];
    const walk = (n: MiniNode): void => {
      for (const c of n.#children) {
        if (c.nodeType !== 1) continue;
        out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  // Preorder keeps comma lists in document order, including overlapping matches.
  // Without an output array, return as soon as the first match is found.
  #search(selector: Selector, out?: MiniNode[]): MiniNode | null {
    for (const child of this.#children) {
      if (child.getAttribute !== original.getAttribute && child.#attributeBits !== -1) {
        throw new Error("mini-dom: getAttribute was replaced on a node; use a subclass or setAttribute");
      }
      if (child.nodeType !== 1 || (child.#attributeBits & selector.bits) !== selector.bits ||
          (child.#valueBits & selector.values) !== selector.values) continue;
      if (matches(child, selector.chains)) {
        if (!out) return child;
        out.push(child);
      }
      if (child.#children.length) {
        const hit = child.#search(selector, out);
        if (hit) return hit;
      }
    }
    return null;
  }
  querySelectorAll(selector: string): MiniNode[] {
    if (this.all !== original.all) throw new Error("mini-dom: all() was replaced; the search doesn't go through it");
    const out: MiniNode[] = [];
    this.#search(parseSelector(selector), out);
    return out;
  }
  querySelector(selector: string): MiniNode | null {
    // A fixture that replaces querySelectorAll on a node means both.
    if (this.querySelectorAll !== original.querySelectorAll) return this.querySelectorAll(selector)[0] ?? null;
    return this.#search(parseSelector(selector));
  }
  // Some fixtures define their own id property, independent of attrs.
  // Compare it literally, including empty ids and selector punctuation.
  [findId](id: string): MiniNode | null {
    for (const child of this.#children) {
      if (child.nodeType !== 1) continue;
      if (child.id === id) return child;
      if (child.#children.length) {
        const hit = child[findId](id);
        if (hit) return hit;
      }
    }
    return null;
  }
  closest(selector: string): MiniNode | null {
    const { chains } = parseSelector(selector);
    let n: MiniNode | null = this;
    while (n && n.nodeType === 1) {
      if (matches(n, chains)) return n;
      n = n.parentNode;
    }
    return null;
  }

  // --- form values ----------------------------------------------------------
  get value(): string {
    if (this.tagName === "SELECT") {
      const opts = this.querySelectorAll("option");
      const sel = opts.find((o) => o.hasAttribute("selected")) ?? (this.valueProp === null ? opts[0] : undefined);
      if (this.valueProp !== null) {
        const hit = opts.find((o) => o.value === this.valueProp);
        return hit ? hit.value : "";
      }
      return sel ? sel.value : "";
    }
    if (this.tagName === "OPTION") return this.getAttribute("value") ?? this.textContent;
    if (this.valueProp !== null) return this.valueProp;
    if (this.tagName === "TEXTAREA") return this.textContent;
    return this.getAttribute("value") ?? "";
  }
  set value(v: string) {
    const s = String(v);
    if (this.tagName === "OPTION") {
      this.setAttribute("value", s);
      return;
    }
    if (this.tagName === "SELECT") {
      const opts = this.querySelectorAll("option");
      for (const o of opts) o.removeAttribute("selected");
      this.valueProp = opts.some((o) => o.value === s) ? s : "\u0000none";
      return;
    }
    this.valueProp = s;
  }
  get checked(): boolean {
    return this.checkedProp ?? this.hasAttribute("checked");
  }
  set checked(on: boolean) {
    this.checkedProp = Boolean(on);
  }

  // --- behaviour ------------------------------------------------------------
  focus(): void {
    this.focused = true;
  }
  scrollIntoView(): void {
    this.scrolled = true;
  }
  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number } {
    return { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 };
  }
  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  // Fires the event on this node, then bubbles it up to the document.
  fire(type: string, extra: Partial<MiniEvent> = {}): MiniEvent {
    let stopped = false;
    let stoppedNow = false;
    const ev: MiniEvent = {
      type,
      target: this,
      defaultPrevented: false,
      preventDefault() { ev.defaultPrevented = true; },
      stopPropagation() { stopped = true; },
      // INT-M18b ruling: the real DOM event has it; the Studio's Save guard calls it.
      stopImmediatePropagation() { stopped = stoppedNow = true; },
      ...extra,
    } as MiniEvent;
    let n: MiniNode | null = this;
    while (n && !stopped) {
      for (const fn of n.listeners.get(type) ?? []) {
        fn.call(n, ev);
        if (stoppedNow) break;
      }
      n = n.parentNode;
    }
    return ev;
  }
  click(): MiniEvent {
    if (this.disabled) return { type: "click", target: this, defaultPrevented: false, preventDefault() {}, stopPropagation() {} };
    return this.fire("click");
  }
}

// What the search relies on. A replacement is followed or refused, never missed.
const original = {
  all: MiniNode.prototype.all,
  getAttribute: MiniNode.prototype.getAttribute,
  querySelectorAll: MiniNode.prototype.querySelectorAll,
};

// Keep the public fields enumerable on each node for fixtures that copy them.
// Not configurable: redefining one on a node throws.
const nodeProperties = Object.fromEntries(["attrs", "childNodes", "parentNode"].map(name =>
  [name, { ...Object.getOwnPropertyDescriptor(MiniNode.prototype, name), enumerable: true, configurable: false }]));

// The VM uses this prototype method. Some fixture subclasses supply their own
// replaceChild (including a void-returning one), so keep their base type open.
const parentMethods = {
  replaceChild(this: MiniNode, newChild: MiniNode, oldChild: MiniNode): MiniNode {
    if (oldChild.parentNode !== this) {
      throw new DOMException("The node to replace is not a child of this parent.", "NotFoundError");
    }
    if (newChild === oldChild) return oldChild;
    for (let ancestor: MiniNode | null = this; ancestor; ancestor = ancestor.parentNode) {
      if (ancestor === newChild) throw new DOMException("The replacement would create a cycle.", "HierarchyRequestError");
    }

    const replacements = newChild.nodeType === 11 ? [...newChild.childNodes] : [newChild];
    for (const node of replacements) {
      node.parentNode?.removeChild(node);
      node.parentNode = this;
    }
    // Detaching an earlier sibling can change the old child's index.
    this.childNodes.splice(this.childNodes.indexOf(oldChild), 1, ...replacements);
    oldChild.parentNode = null;
    return oldChild;
  },
};
Object.assign(MiniNode.prototype, parentMethods);
export type MiniParentNode = MiniNode & typeof parentMethods;

// --- selectors ------------------------------------------------------------------

interface Simple {
  tag: string | null;
  id: string | null;
  classes: RegExp[];
  attrs: Array<{ name: string; value: string | null }>;
}

function parseSimple(sel: string): Simple {
  const out: Simple = { tag: null, id: null, classes: [], attrs: [] };
  const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sel)) !== null) {
    if (m[1] !== undefined) out.tag = m[1].toUpperCase();
    else if (m[2] !== undefined) out.id = m[2];
    // Class tokens contain only word characters and hyphens.
    else if (m[3] !== undefined) out.classes.push(new RegExp(`(?:^|\\s)${m[3]}(?:\\s|$)`));
    else if (m[4] !== undefined) out.attrs.push({ name: m[4], value: m[5] ?? m[6] ?? m[7] ?? null });
  }
  return out;
}

function matchesSimple(n: MiniNode, s: Simple): boolean {
  if (s.tag !== null && n.tagName !== s.tag) return false;
  if (s.id !== null && n.id !== s.id) return false;
  if (s.classes.length) {
    const cls = n.className;
    for (const c of s.classes) if (!c.test(cls)) return false;
  }
  for (const a of s.attrs) {
    const v = n.getAttribute(a.name);
    if (v === null) return false;
    if (a.value !== null && v !== a.value) return false;
  }
  return true;
}

// Only the syntax is shared. Never retain results or nodes across queries.
interface Selector { chains: Simple[][]; bits: number; values: number }
const selectors = new Map<string, Selector>();
function parseSelector(selector: string): Selector {
  const cached = selectors.get(selector);
  if (cached) return cached;
  let chain: Simple[] = [];
  const chains = [chain];
  // Keep quoted attribute values together. Outside quotes, whitespace separates
  // descendants and a comma starts a new selector.
  const tokens = selector.match(/,|(?:[^\s,"']|"[^"]*"|'[^']*')+/g) ?? [];
  for (const token of tokens) {
    if (token === ",") {
      chain = [];
      chains.push(chain);
    } else {
      chain.push(parseSimple(token));
    }
  }
  if (selectors.size >= 2048) selectors.clear();
  // Only bits required by every alternative can rule out a subtree.
  let bits = -1, values = -1;
  for (const part of chains) {
    let required = 0, exact = 0;
    for (const attr of part.at(-1)?.attrs ?? []) {
      required |= attributeBit(attr.name);
      if (attr.value !== null) exact |= attributeBit(attr.value);
    }
    values &= exact;
    bits &= required;
  }
  const parsed = { chains, bits, values };
  selectors.set(selector, parsed);
  return parsed;
}

// As in a browser: ancestors count up to the top of the page, also outside the node the search starts from.
function matches(n: MiniNode, chains: Simple[][]): boolean {
  nextChain: for (const chain of chains) {
    const last = chain[chain.length - 1];
    if (!last || !matchesSimple(n, last)) continue;
    let anc = n.parentNode;
    for (let i = chain.length - 2; i >= 0; i--) {
      while (anc && !(anc.nodeType === 1 && matchesSimple(anc, chain[i] as Simple))) anc = anc.parentNode;
      if (!anc) continue nextChain;
      anc = anc.parentNode;
    }
    return true;
  }
  return false;
}

// --- parser ---------------------------------------------------------------------

export function parseHtml(html: string, ownerDocument?: MiniDocument): MiniNode {
  const doc = new MiniNode("#document", 9, ownerDocument);
  const stack: MiniNode[] = [doc];
  const top = (): MiniNode => stack[stack.length - 1] as MiniNode;
  const tagRe = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/gi;
  let lowerHtml: string | undefined;
  let last = 0;
  let m: RegExpExecArray | null;
  const addText = (t: string): void => {
    if (t === "") return;
    const node = new MiniNode("#text", 3, ownerDocument);
    node.text = decode(t);
    top().appendChild(node);
  };
  while ((m = tagRe.exec(html)) !== null) {
    addText(html.slice(last, m.index));
    last = tagRe.lastIndex;
    const [whole, closeName, openName, attrText, selfClose] = m;
    if (whole.startsWith("<!")) continue;
    if (closeName !== undefined) {
      const name = closeName.toUpperCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tagName !== name) continue;
        stack.length = i;
        break;
      }
      continue;
    }
    const el = new MiniNode(openName as string, 1, ownerDocument);
    const attrRe = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrText ?? "")) !== null) {
      el.setAttribute(a[1] as string, decode(a[2] ?? a[3] ?? a[4] ?? ""));
    }
    // Parsing a disabled attribute historically leaves the property alone.
    el.disabled = false;
    // a <template>'s children go into its content fragment
    const parent = top();
    (parent.tagName === "TEMPLATE" && parent.content ? parent.content : parent).appendChild(el);
    const tag = el.tagName.toLowerCase();
    if (RAW.has(tag)) {
      lowerHtml ??= html.toLowerCase();
      const end = lowerHtml.indexOf(`</${tag}`, last);
      const body = html.slice(last, end === -1 ? html.length : end);
      if (body !== "") {
        const t = new MiniNode("#text", 3, ownerDocument);
        t.text = tag === "textarea" ? decode(body) : body;
        el.appendChild(t);
      }
      const close = end === -1 ? html.length : html.indexOf(">", end) + 1;
      tagRe.lastIndex = close;
      last = close;
      continue;
    }
    if (VOID.has(tag) || selfClose === "/") continue;
    stack.push(tag === "template" && el.content ? el : el);
  }
  addText(html.slice(last));
  // move a template's direct children (parsed onto the template) into content
  for (const t of doc.querySelectorAll("template")) {
    for (const c of [...t.childNodes]) t.content?.appendChild(c);
  }
  return doc;
}

export interface MiniDocument {
  root: MiniNode;
  getElementById(id: string): MiniNode | null;
  querySelector(sel: string): MiniNode | null;
  querySelectorAll(sel: string): MiniNode[];
  createElement(tag: string): MiniNode;
  createTextNode(text: string): MiniNode;
  createDocumentFragment(): MiniNode;
  importNode(node: MiniNode, deep: boolean): MiniNode;
  addEventListener(type: string, fn: Listener): void;
  documentElement: MiniNode;
  head: MiniNode | null;
  body: MiniNode | null;
  readyState: string;
}

export function miniDocument(html: string): MiniDocument {
  const doc = {} as MiniDocument;
  const root = parseHtml(html, doc);
  return Object.assign(doc, {
    root,
    getElementById: (id) => root[findId](id),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    createElement: (tag) => new MiniNode(tag, 1, doc),
    createTextNode: (text) => {
      const t = new MiniNode("#text", 3, doc);
      t.text = String(text);
      return t;
    },
    createDocumentFragment: () => new MiniNode("#fragment", 11, doc),
    importNode: (node, deep) => {
      const copy = node.nodeType === 11 ? new MiniNode("#fragment", 11, doc) : node.cloneNode(deep, doc);
      if (node.nodeType === 11 && deep) for (const c of node.childNodes) copy.appendChild(c.cloneNode(true, doc));
      return copy;
    },
    addEventListener: (type, fn) => root.addEventListener(type, fn),
    documentElement: root.querySelector("html") ?? root,
    head: root.querySelector("head"),
    body: root.querySelector("body"),
    readyState: "complete",
  } satisfies MiniDocument);
}
