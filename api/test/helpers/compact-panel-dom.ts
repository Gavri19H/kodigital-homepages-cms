import type { miniDocument, MiniNode } from "./mini-dom";

export function equipPanel(document: ReturnType<typeof miniDocument>) {
  // The compact editor moves existing controls and reads the colour selection.
  function equip(el: MiniNode) {
    function insert(parent: MiniNode, child: MiniNode, next: MiniNode | null) {
      child.parentNode?.removeChild(child);
      child.parentNode = parent;
      parent.childNodes.splice(next ? parent.childNodes.indexOf(next) : parent.childNodes.length, 0, child);
      return child;
    }
    if (el.tagName === "SELECT") Object.defineProperty(el, "options", { get: () => el.querySelectorAll("option") });
    return Object.assign(el, {
      replaceChildren(...children: MiniNode[]) {
        el.textContent = "";
        for (const child of children) el.appendChild(child);
      },
      before: (child: MiniNode) => insert(el.parentNode!, child, el),
      after: (child: MiniNode) => insert(el.parentNode!, child, el.parentNode!.childNodes[el.parentNode!.childNodes.indexOf(el) + 1] ?? null),
      insertBefore: (child: MiniNode, next: MiniNode | null) => insert(el, child, next),
    });
  }
  document.querySelectorAll("*").forEach(equip);
  const create = document.createElement;
  document.createElement = tag => equip(create(tag));
}
