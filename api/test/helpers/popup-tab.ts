// Standalone VM tests use the same tab as the full editor. Follow a saved id
// across a redraw, including the separate detail row below a summary.
import { miniDocument, type MiniDocument, type MiniNode } from "./mini-dom";

export function popupDocument(html: string) {
  const document = miniDocument(html);
  const create = document.createElement;
  const support = (e: MiniNode) => {
    const sibling = (offset: number) => {
      const entries = e.parentNode?.children ?? [];
      return entries[entries.indexOf(e) + offset] ?? null;
    };
    Object.defineProperties(e, {
      parentElement: { get: () => e.parentNode },
      nextElementSibling: { get: () => sibling(1) },
      previousElementSibling: { get: () => sibling(-1) },
      label: { get: () => e.getAttribute("label") ?? e.textContent, set: (n: string) => e.setAttribute("label", n) },
      options: { get: () => e.querySelectorAll("option") },
      selectedOptions: { get: () => e.querySelectorAll("option").filter(o => o.chosen) },
      open: { get: () => e.hasAttribute("open"), set: (b: boolean) => b ? e.setAttribute("open", "") : e.removeAttribute("open") },
      name: { get: () => e.getAttribute("name") || "", set: (n: string) => e.setAttribute("name", n) },
    });
    Object.assign(e, {
      matches: (s: string) => e.closest(s) === e,
      contains: (item: MiniNode) => item === e || e.all().includes(item),
      remove: () => e.parentNode?.removeChild(e),
      dispatchEvent: (event: { type: string; detail?: unknown }) => !e.fire(event.type, { ...event, detail: event.detail } as Parameters<MiniNode["fire"]>[1]).defaultPrevented,
      append(...items: (MiniNode | string)[]) {
        for (const item of items) e.appendChild(typeof item === "string" ? document.createTextNode(item) : item);
      },
      insertBefore(child: MiniNode, before: MiniNode | null) {
        if (!before) return e.appendChild(child);
        const rest = e.childNodes.slice(e.childNodes.indexOf(before));
        e.appendChild(child);
        for (const item of rest) if (item !== child) e.appendChild(item);
        return child;
      },
    });
    return e;
  };
  for (const e of document.querySelectorAll("[data-l7-quote], [data-l7-quote] *")) support(e);
  document.createElement = tag => support(create(tag));
  Object.assign(document, {
    dispatchEvent: (event: { type: string; detail?: unknown }) => !document.root.fire(event.type, { ...event, detail: event.detail } as Parameters<MiniNode["fire"]>[1]).defaultPrevented,
  });
  return document;
}

export const popupGlobals = {
  AbortController, setTimeout, clearTimeout, URL, URLSearchParams, Headers, crypto, Event, CustomEvent,
  requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
};

type Container = Pick<MiniDocument, "querySelector" | "querySelectorAll">;
export function ruleRows(scope: Container): MiniNode[] {
  const table = scope.querySelector("[data-l7-rows]") ?? scope;
  return table.querySelectorAll("[data-l7-rule]").filter(e => !e.parentNode?.closest("[data-l7-rule]"));
}
export function ruleDetail(scope: Container, index: number) {
  const find = () => {
    const row = ruleRows(scope)[index]!;
    if (!row) throw new Error("Missing rule " + index);
    const siblings = row.parentNode!.children;
    const below = siblings[siblings.indexOf(row) + 1];
    const details = [row, below].find(e => e && (e === row || !e.hasAttribute("data-l7-rule")) &&
      !e.hidden && e.querySelector('[name="popup"]') && !e.querySelector('[name="popup"]')!.closest("[hidden]"));
    return { row, details };
  };
  let { row, details } = find();
  if (!details) {
    const toggle = row.querySelector('button[aria-expanded],summary,[role="button"],button');
    (toggle ?? row).click();
    details = find().details;
  }
  if (!details) throw new Error("No details after opening rule " + index + " " + row.textContent);
  return details;
}
export function changeRuleField(scope: Container, index: number, name: string, value: string) {
  const row = ruleDetail(scope, index);
  const field = row.querySelector(`[name="${name}"]`);
  if (!field) throw new Error("Missing " + name + " on " + row.textContent);
  field.value = value;
  field.fire("input");
  field.fire("change");
}

