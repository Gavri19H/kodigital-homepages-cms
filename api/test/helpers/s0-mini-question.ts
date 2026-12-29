import type { MiniDocument, MiniNode, MiniParentNode } from "./mini-dom";

// T229 and T343.1: run the served confirmStep, supplying the dialog DOM that mini-dom lacks.
export function supportQuestions(doc: MiniDocument) {
  const create = doc.createElement;
  const questions: MiniNode[] = [];
  doc.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") Object.assign(el, {
      showModal() { el.setAttribute("open", ""); questions.push(el); },
      close(returnValue: string) {
        Object.assign(el, { returnValue });
        el.removeAttribute("open");
        el.fire("close");
      },
      remove() { el.parentNode?.removeChild(el); },
      insertBefore(child: MiniNode, ref: MiniParentNode) { return ref.insertAdjacentElement("beforebegin", child); },
    });
    return el;
  };
  return questions;
}
