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

// Space as HTML and CSS know it: a no-break space belongs to the word.
const SPACE = /[ \t\n\f\r]+/;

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
const lastFocused = new WeakMap<MiniNode, MiniNode>(); // one per page

// Keep CSSOM methods out of the enumerable declarations serialized by fixtures.
class MiniStyle {
  setProperty(name: string, value: string) { Object.assign(this, { [name]: value }); }
  removeProperty(name: string) {
    const values = this as unknown as Record<string, string>;
    const previous = values[name] ?? "";
    delete values[name];
    return previous;
  }
}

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
  style: Record<string, string> = Object.create(MiniStyle.prototype);
  private valueProp: string | null = null;
  private checkedProp: boolean | null = null;

  constructor(tag: string, nodeType = 1, ownerDocument?: MiniDocument) {
    Object.defineProperties(this, nodeProperties);
    // Fixture subclasses can provide their own getAttribute implementation.
    if (new.target !== MiniNode) this.#includeAttributes(-1, -1);
    this.tagName = tag.toUpperCase();
    this.nodeType = nodeType;
    this.creatingDocument = ownerDocument;
    if (this.tagName === "SELECT" && !("options" in this)) {
      Object.defineProperty(this, "options", { configurable: true, get: () => this.querySelectorAll("option") });
    }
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
  }
  removeAttribute(n: string): void {
    this.#attrs.delete(n);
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
    const list = (): string[] => self.className.split(SPACE).filter(Boolean);
    return {
      add(c: string) { const l = list(); if (!l.includes(c)) self.className = [...l, c].join(" "); },
      remove(c: string) { self.className = list().filter((x) => x !== c).join(" "); },
      contains(c: string) { return list().includes(c); },
    };
  }
  // As in a browser the property is the attribute.
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  set disabled(on: boolean) {
    if (on) this.setAttribute("disabled", "");
    else this.removeAttribute("disabled");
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
  replaceChildren(...children: (MiniNode | string)[]): void {
    this.textContent = "";
    for (const child of children) {
      if (typeof child === "string") {
        const text = new MiniNode("#text", 3, this.ownerDocument);
        text.text = child;
        this.appendChild(text);
      } else this.appendChild(child);
    }
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  insertBefore(child: MiniNode, before: MiniNode | null): MiniNode {
    if (!before) return this.appendChild(child);
    if (child === before) return child;
    if (before.parentNode !== this) throw new Error("Reference is not a child");
    child.remove();
    child.parentNode = this;
    this.#children.splice(this.#children.indexOf(before), 0, child);
    return child;
  }
  replaceWith(node: MiniNode): void {
    if (!this.parentNode || this === node) return;
    this.parentNode.insertBefore(node, this);
    this.remove();
  }
  toggleAttribute(name: string, force = !this.hasAttribute(name)): boolean {
    if (force) this.setAttribute(name, "");
    else this.removeAttribute(name);
    return force;
  }
  returnValue = "";
  showModal(): void {
    this.setAttribute("open", "");
    this.querySelector("button")?.focus();
  }
  close(value = ""): void {
    if (!this.hasAttribute("open")) return;
    this.returnValue = value;
    this.removeAttribute("open");
    this.fire("close");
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
    for (const c of [...parseHtml(String(html), this.ownerDocument, this.closest("svg") !== null).childNodes]) this.appendChild(c);
  }
  cloneNode(deep = false, ownerDocument = this.ownerDocument): MiniNode {
    const copy = new MiniNode(this.tagName, this.nodeType, ownerDocument);
    copy.text = this.text;
    for (const [k, v] of this.#attrs) copy.#attrs.set(k, v);
    copy.#attributeBits = this.#attributeBits;
    copy.#valueBits = this.#valueBits;
    if (this.tagName !== "SELECT") copy.valueProp = this.valueProp;
    copy.checkedProp = this.checkedProp;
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
  #search(selector: Selector, scope: MiniNode, out?: MiniNode[]): MiniNode | null {
    for (const child of this.#children) {
      // A stand-in object among the children has no fields of this class.
      if (child.getAttribute !== original.getAttribute && #attributeBits in child && child.#attributeBits !== -1) {
        throw new Error("mini-dom: getAttribute was replaced on a node; use a subclass or setAttribute");
      }
      if (child.nodeType !== 1 || (child.#attributeBits & selector.bits) !== selector.bits ||
          (child.#valueBits & selector.values) !== selector.values) continue;
      if (matches(child, selector.chains, scope)) {
        if (!out) return child;
        out.push(child);
      }
      if (child.#children.length) {
        const hit = child.#search(selector, scope, out);
        if (hit) return hit;
      }
    }
    return null;
  }
  querySelectorAll(selector: string): MiniNode[] {
    if (this.all !== original.all) throw new Error("mini-dom: all() was replaced; the search doesn't go through it");
    const out: MiniNode[] = [];
    this.#search(parseSelector(selector), this, out);
    return out;
  }
  querySelector(selector: string): MiniNode | null {
    // A fixture that replaces querySelectorAll on a node means both.
    if (this.querySelectorAll !== original.querySelectorAll) return this.querySelectorAll(selector)[0] ?? null;
    return this.#search(parseSelector(selector), this);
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
  contains(node: MiniNode | null): boolean {
    for (let current = node; current; current = current.parentNode) {
      if (current === this) return true;
    }
    return false;
  }

  matches(selector: string): boolean {
    return matches(this, parseSelector(selector).chains, this);
  }
  closest(selector: string): MiniNode | null {
    const { chains } = parseSelector(selector);
    let n: MiniNode | null = this;
    while (n && n.nodeType === 1) {
      if (matches(n, chains, this)) return n;
      n = n.parentNode;
    }
    return null;
  }

  // --- form values ----------------------------------------------------------
  /** The option a select shows. */
  private picked(opts: MiniNode[]): MiniNode | undefined {
    if (this.valueProp !== null) return opts.find((o) => o.value === this.valueProp);
    return opts.filter((o) => o.hasAttribute("selected")).at(-1) ?? opts.find((o) => !o.disabled);
  }
  get chosen(): boolean { // an option
    const list = this.closest("select");
    return !list || list.hasAttribute("multiple") ? this.hasAttribute("selected") : list.picked(list.querySelectorAll("option")) === this;
  }
  get selected(): boolean {
    return this.tagName === "OPTION" && this.chosen;
  }
  set selected(on: boolean) {
    const list = this.closest("select");
    if (list && !list.hasAttribute("multiple")) {
      if (on) list.selectedIndex = list.querySelectorAll("option").indexOf(this);
      else if (this.chosen) list.selectedIndex = 0;
    } else if (on) this.setAttribute("selected", "");
    else this.removeAttribute("selected");
  }
  get selectedIndex(): number {
    return this.querySelectorAll("option").findIndex((o) => o.chosen);
  }
  set selectedIndex(at: number) {
    this.querySelectorAll("option").forEach((o, i) => { if (i === at) o.setAttribute("selected", ""); else o.removeAttribute("selected"); });
    this.valueProp = at < 0 ? "\u0000none" : null;
  }
  get value(): string {
    if (this.tagName === "SELECT") {
      const opts = this.querySelectorAll("option");
      return this.picked(opts)?.value ?? "";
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
    const group = this.getAttribute("name");
    if (on && group && this.#radio) {
      const form = this.closest("form");
      for (const other of this.#top.all()) {
        if (other.#radio && other.getAttribute("name") === group && other.closest("form") === form) other.checkedProp = false;
      }
    }
    this.checkedProp = Boolean(on);
  }
  get #radio(): boolean {
    return this.tagName === "INPUT" && this.getAttribute("type")?.toLowerCase() === "radio";
  }
  get #top(): MiniNode {
    let n: MiniNode = this;
    while (n.parentNode) n = n.parentNode;
    return n;
  }

  // --- behaviour ------------------------------------------------------------
  focus(): void {
    if (isOff(this)) return;
    const top = this.#top, before = lastFocused.get(top);
    if (before) before.focused = false;
    lastFocused.set(top, this);
    this.focused = true;
  }
  blur(): void {
    const top = this.#top;
    if (lastFocused.get(top) !== this) return;
    lastFocused.delete(top);
    this.focused = false;
    this.fire("blur");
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
    if (isOff(this)) return { type: "click", target: this, defaultPrevented: false, preventDefault() {}, stopPropagation() {} };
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
  insertAdjacentElement(this: MiniNode, position: "beforebegin" | "afterbegin" | "beforeend" | "afterend", child: MiniNode): MiniNode | null {
    const parent = position === "afterbegin" || position === "beforeend" ? this : this.parentNode;
    if (!parent) return null;
    if (child === this && parent !== this) return child;
    child.parentNode?.removeChild(child);
    const at = position === "afterbegin" ? 0 : position === "beforeend" ? parent.childNodes.length
      : parent.childNodes.indexOf(this) + (position === "afterend" ? 1 : 0);
    parent.childNodes.splice(at, 0, child);
    child.parentNode = parent;
    return child;
  },
  before(this: MiniNode, child: MiniNode): void {
    parentMethods.insertAdjacentElement.call(this, "beforebegin", child);
  },
  after(this: MiniNode, child: MiniNode): void {
    parentMethods.insertAdjacentElement.call(this, "afterend", child);
  },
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

// One step of a selector: `link` says how it hangs on the step before it.
interface Simple {
  tag: string | null;
  id: string | null;
  classes: string[];
  attrs: Array<{ name: string; op: string; value: string | null; anyCase: boolean }>;
  tests: Array<(n: MiniNode, scope: MiniNode | null) => boolean>;
  link: string;
}

const elements = (n: MiniNode | null): MiniNode[] => n?.children ?? [];
const siblings = (n: MiniNode): MiniNode[] => elements(n.parentNode);
const CONTROL = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "FIELDSET", "OPTION", "OPTGROUP"]);
function isOff(n: MiniNode): boolean {
  if (!CONTROL.has(n.tagName)) return false;
  if (n.disabled) return true;
  if (n.tagName === "OPTGROUP") return false;
  if (n.tagName === "OPTION") return n.parentNode?.tagName === "OPTGROUP" && n.parentNode.disabled;
  // A disabled fieldset turns off what it holds, but not what stands in its first legend.
  for (let child = n, up = n.parentNode; up; child = up, up = up.parentNode) {
    if (up.tagName === "FIELDSET" && up.disabled && up.children.find(c => c.tagName === "LEGEND") !== child) return true;
  }
  return false;
}
const PSEUDO: Record<string, (n: MiniNode, scope: MiniNode | null) => boolean> = {
  checked: n => (n.tagName === "OPTION" ? n.chosen : n.tagName === "INPUT" && /^(checkbox|radio)$/i.test(n.getAttribute("type") ?? "") && n.checked),
  disabled: isOff,
  enabled: n => CONTROL.has(n.tagName) && !isOff(n),
  focus: n => n.focused && !isOff(n),
  "focus-visible": n => n.focused && !isOff(n),
  empty: n => n.firstChild === null,
  "first-child": n => siblings(n)[0] === n,
  "last-child": n => siblings(n).at(-1) === n,
  scope: (n, scope) => (scope?.nodeType === 9 ? n.parentNode : n) === scope,
};

const unescape = (s: string): string =>
  s.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\f\r]?|(.))/gi, (_all, hex: string | undefined, c: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : c));
const CHAR = String.raw`(?:[\w-]|[^\0-\x7f]|\\[0-9a-fA-F]{1,6}[ \t\n\f\r]?|\\[^\n0-9a-fA-F])`;
const NAME = String.raw`(?:--|-?(?:[a-zA-Z_]|[^\0-\x7f]|\\[0-9a-fA-F]{1,6}[ \t\n\f\r]?|\\[^\n0-9a-fA-F]))${CHAR}*`;
const IDENT = new RegExp(NAME, "y");
const ATTR = new RegExp(String.raw`\[\s*(${NAME})\s*(?:([~|^$*]?=)\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|(${NAME}))\s*)?\]`, "y");
// HTML compares the values of these in either case.
const ANY_CASE = new Set(("accept accept-charset align alink axis bgcolor charset checked clear codetype color compact declare defer dir direction disabled enctype " +
  "face frame hreflang http-equiv lang language link media method multiple nohref noresize noshade nowrap readonly rel rev rules scope scrolling selected shape " +
  "target text type valign valuetype vlink").split(" "));

// Reads a selector as a browser does. What it doesn't know is refused: a part passed over in silence would match too much.
function readSelector(text: string): Simple[][] {
  let at = 0, depth = 0;
  const refuse = (): never => { throw new Error(`mini-dom: selector not understood at ${at}: ${text}`); };
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = at;
    const hit = re.exec(text);
    if (hit) at = re.lastIndex;
    return hit;
  };
  const name = (): string => unescape((take(IDENT) ?? refuse())[0]);
  const space = (): void => { while (SPACE.test(text[at] ?? "")) at++; };
  const compound = (link: string): Simple => {
    const out: Simple = { tag: null, id: null, classes: [], attrs: [], tests: [], link };
    const from = at;
    for (;;) {
      const c = text[at];
      if (c === "*" && at === from) at++;
      else if (c === "#") { at++; out.id = name(); }
      else if (c === ".") { at++; out.classes.push(name()); }
      else if (c === "[") {
        const m = take(ATTR) ?? refuse();
        const value = m[3] ?? m[4] ?? m[5];
        const attr = unescape(m[1]!), anyCase = ANY_CASE.has(attr.toLowerCase());
        out.attrs.push({ name: attr, op: m[2] ?? "", value: value === undefined ? null : anyCase ? unescape(value).toLowerCase() : unescape(value), anyCase });
      } else if (c === ":" && text[at + 1] === ":") {
        // The part before or after an element is no element: the selector is right and finds nothing.
        at += 2;
        if (depth || !["after", "before", "marker", "placeholder", "selection", "first-line", "first-letter", "backdrop"].includes(name())) refuse();
        out.tests.push(() => false);
        if (!/^\s*(,|$)/.test(text.slice(at))) refuse();
        break;
      } else if (c === ":") {
        at++;
        const pseudo = name();
        if (text[at] !== "(") {
          out.tests.push(Object.hasOwn(PSEUDO, pseudo) ? PSEUDO[pseudo]! : refuse());
          continue;
        }
        at++;
        depth++;
        if (pseudo === "nth-child") {
          const nth = Number((take(/\s*\d+\s*/y) ?? refuse())[0]);
          const of = take(/of\s+/y) ? list() : null;
          out.tests.push((n, scope) => (of ? siblings(n).filter(node => matches(node, of, scope)) : siblings(n))[nth - 1] === n);
        } else {
          const inner = list(pseudo === "has");
          if (pseudo === "not") out.tests.push((n, scope) => !matches(n, inner, scope));
          else if (pseudo === "is" || pseudo === "where") out.tests.push((n, scope) => matches(n, inner, scope));
          else if (pseudo === "has") {
            if (inner.some(chain => chain[0]!.link === "+" || chain[0]!.link === "~")) refuse();
            const start: Simple = { tag: null, id: null, classes: [], attrs: [], tests: [PSEUDO.scope!], link: "" };
            const below = inner.map(chain => [start, { ...chain[0]!, link: chain[0]!.link || " " }, ...chain.slice(1)]);
            out.tests.push(n => n.all().some(child => matches(child, below, n)));
          } else refuse();
        }
        if (text[at] !== ")") refuse();
        at++;
        depth--;
      } else if (at === from && c !== undefined && /[\w\\]|[^\0-\x7f]/.test(c)) out.tag = name().toUpperCase();
      else break;
    }
    return at === from ? refuse() : out;
  };
  const list = (relative = false): Simple[][] => {
    const chains: Simple[][] = [[]];
    let link = "";
    for (;;) {
      space();
      const c = text[at];
      const chain = chains.at(-1)!;
      if (c === undefined || c === ")") return chain.length && !link ? chains : refuse();
      if (c === ",") {
        if (!chain.length || link) refuse();
        at++;
        chains.push([]);
      } else if (c === ">" || c === "+" || c === "~") {
        if (link || (!chain.length && !relative)) refuse();
        at++;
        link = c;
      } else {
        chain.push(compound(link || (chain.length ? " " : "")));
        link = "";
      }
    }
  };
  const chains = list();
  return at === text.length ? chains : refuse();
}

function matchesSimple(n: MiniNode, s: Simple, scope: MiniNode | null): boolean {
  if (s.tag !== null && n.tagName !== s.tag) return false;
  if (s.id !== null && n.id !== s.id) return false;
  if (s.classes.length) {
    const own = n.className.split(SPACE);
    for (const c of s.classes) if (!own.includes(c)) return false;
  }
  for (const a of s.attrs) {
    let v = n.getAttribute(a.name) ?? n.getAttribute(a.name.toLowerCase());
    if (v === null) return false;
    if (a.value === null) continue;
    if (a.anyCase) v = v.toLowerCase();
    if (a.op === "=" ? v !== a.value
      : a.op === "~=" ? !v.split(SPACE).includes(a.value)
      : a.op === "|=" ? v !== a.value && !v.startsWith(a.value + "-")
      : a.value === "" || !(a.op === "^=" ? v.startsWith(a.value) : a.op === "$=" ? v.endsWith(a.value) : v.includes(a.value))) return false;
  }
  return s.tests.every(test => test(n, scope));
}

// Only the syntax is shared. Never retain results or nodes across queries.
interface Selector { chains: Simple[][]; bits: number; values: number }
const selectors = new Map<string, Selector>();
function parseSelector(selector: string): Selector {
  const cached = selectors.get(selector);
  if (cached) return cached;
  const chains = readSelector(selector);
  if (selectors.size >= 2048) selectors.clear();
  // Only bits required by every alternative can rule out a subtree.
  let bits = -1, values = -1;
  for (const part of chains) {
    let required = 0, exact = 0;
    for (const attr of part.at(-1)!.attrs) {
      if (attr.name === attr.name.toLowerCase()) required |= attributeBit(attr.name);
      if (attr.op === "=" && attr.value !== null && !attr.anyCase) exact |= attributeBit(attr.value);
    }
    values &= exact;
    bits &= required;
  }
  const parsed = { chains, bits, values };
  selectors.set(selector, parsed);
  return parsed;
}

// As in a browser: ancestors count up to the top of the page, also outside the node the search starts from.
function matches(n: MiniNode, chains: Simple[][], scope: MiniNode | null = null): boolean {
  return chains.some(chain => matchesFrom(n, chain, chain.length - 1, scope));
}
function matchesFrom(n: MiniNode, chain: Simple[], at: number, scope: MiniNode | null): boolean {
  const part = chain[at]!;
  if (!matchesSimple(n, part, scope)) return false;
  if (at === 0) return true;
  if (part.link === "+" || part.link === "~") {
    const all = siblings(n);
    const before = all.slice(0, all.indexOf(n));
    return (part.link === "+" ? before.slice(-1) : before).some(node => matchesFrom(node, chain, at - 1, scope));
  }
  for (let up = n.parentNode; up?.nodeType === 1; up = up.parentNode) {
    if (matchesFrom(up, chain, at - 1, scope)) return true;
    if (part.link === ">") return false;
  }
  return false;
}

// --- parser ---------------------------------------------------------------------

export function parseHtml(html: string, ownerDocument?: MiniDocument, inSvg = false): MiniNode {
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
    const svg = inSvg || el.tagName === "SVG" || stack.some(n => n.tagName === "SVG");
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrText ?? "")) !== null) {
      // HTML knows attribute names in lower case only; SVG keeps viewBox and the like.
      el.setAttribute(svg ? a[1]! : a[1]!.toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ""));
    }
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
  defaultView: { getComputedStyle(element: MiniNode): MiniNode["style"] & { getPropertyValue(name: string): string } };
  root: MiniNode;
  getElementById(id: string): MiniNode | null;
  querySelector(sel: string): MiniNode | null;
  querySelectorAll(sel: string): MiniNode[];
  createElement(tag: string): MiniNode;
  createElementNS(namespace: string, tag: string): MiniNode;
  createTextNode(text: string): MiniNode;
  createDocumentFragment(): MiniNode;
  importNode(node: MiniNode, deep: boolean): MiniNode;
  addEventListener(type: string, fn: Listener): void;
  documentElement: MiniNode;
  head: MiniNode | null;
  body: MiniNode | null;
  readyState: string;
}

// VM globals are separate from Node's. Keep listeners local to each page.
export function miniWindow() {
  const events = new EventTarget();
  return {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    AbortController, AbortSignal, Event, CustomEvent,
  };
}

export function miniDocument(html: string): MiniDocument {
  const doc = {} as MiniDocument;
  const root = parseHtml(html, doc);
  Object.defineProperty(doc, "activeElement", {
    configurable: true,
    get: () => lastFocused.get(root) ?? doc.body ?? doc.documentElement,
    set(value: MiniNode) { lastFocused.set(root, value); },
  });
  return Object.assign(doc, {
    defaultView: {
      getComputedStyle: element => Object.assign({}, element.style, {
        getPropertyValue: (name: string) => element.style[name] ?? "",
      }),
    },
    root,
    getElementById: (id) => root[findId](id),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    createElement: (tag) => new MiniNode(tag, 1, doc),
    createElementNS: (namespace, tag) => Object.assign(doc.createElement(tag), { namespaceURI: namespace }),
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

// Inspector-only fixtures install the account widget but never dispatch Studio events.
export const studioEvents = { on(_event: string, _listener: (...args: any[]) => void) {} };
