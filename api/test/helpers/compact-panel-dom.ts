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
    return Object.assign(el, {
      before: (child: MiniNode) => insert(el.parentNode!, child, el),
      insertBefore: (child: MiniNode, next: MiniNode | null) => insert(el, child, next),
    });
  }
  document.querySelectorAll("*").forEach(equip);
  const create = document.createElement;
  document.createElement = tag => equip(create(tag));
}

// These VMs run the initial Studio layout at a fixed desktop width. No
// resize or deferred layout pass is scheduled during synchronous collection.
export const matchMedia = (media: string) => Object.assign(new EventTarget(), { media, matches: false });
export class MutationObserver {
  observe() {}
  disconnect() {}
  takeRecords() { return []; }
}
