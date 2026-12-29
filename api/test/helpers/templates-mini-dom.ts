import { MiniNode } from "./mini-dom";

// T127 progress and element panels move live nodes and toggle classes.
const classes = Object.getOwnPropertyDescriptor(MiniNode.prototype, "classList")!.get!;
Object.defineProperties(MiniNode.prototype, {
  contains: { value(this: MiniNode, node: MiniNode) { return node === this || this.all().includes(node); } },
  remove: { value(this: MiniNode) { this.parentNode?.removeChild(this); } },
  classList: { configurable: true, get(this: MiniNode) {
    const list = classes.call(this) as MiniNode["classList"];
    return Object.assign(list, { toggle(name: string, force = !list.contains(name)) {
      if (force) list.add(name);
      else list.remove(name);
      return force;
    } });
  } },
  insertAdjacentHTML: { value(this: MiniNode, position: string, html: string) {
    if (position !== "beforeend") throw new Error("Unexpected insertion " + position);
    const fragment = new MiniNode("div");
    fragment.innerHTML = html;
    for (const child of [...fragment.childNodes]) this.appendChild(child);
  } },
  insertBefore: { value(this: MiniNode, node: MiniNode, reference: MiniNode | null) {
    if (!reference) return this.appendChild(node);
    if (node === reference) return node;
    node.parentNode?.removeChild(node);
    const index = this.childNodes.indexOf(reference);
    if (index < 0) throw new Error("Missing insertion reference");
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
    return node;
  } },
});
