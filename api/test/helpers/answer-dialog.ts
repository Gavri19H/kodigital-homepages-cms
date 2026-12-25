/** A test page without a browser has no <dialog>: this gives it the parts that a question (studio/messages.ts confirmStep) uses. */
export function dialogs(document: { createElement: (tag: any) => any; body?: any }) {
  const open: any[] = [], create = document.createElement.bind(document);
  document.body ??= { appendChild() {} };
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") {
      let closed = () => {};
      const listen = el.addEventListener?.bind(el);
      Object.assign(el, {
        returnValue: "",
        showModal() { open.push(el); },
        close(value: string) { el.returnValue = value; closed(); },
        remove() { open.splice(open.indexOf(el), 1); el.parentNode?.removeChild?.(el); },
        addEventListener(type: string, run: () => void) { if (type === "close") closed = run; else listen?.(type, run); },
      });
    }
    return el;
  };
  return {
    open,
    /** Answers the question on the page; gives its words. */
    async answer(yes: boolean) {
      const [title, body] = open.at(-1).children.map((el: any) => String(el.textContent));
      open.at(-1).close(yes ? "yes" : "");
      await Promise.resolve();
      return [title, body];
    },
  };
}
