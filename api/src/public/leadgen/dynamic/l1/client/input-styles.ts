// Each split l1 input pack (l1-slider, l1-stepper, l1-phone, l1-text) owns one
// style element, so it can load without the l1-inputs base pack.
export function packStyle(id: string): HTMLElement {
  let style = document.getElementById(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("id", id);
    document.head.appendChild(style);
  }
  return style;
}

export function addPackStyles(id: string, marker: string, rules: string): void {
  const style = packStyle(id);
  if (!style.hasAttribute(marker)) {
    style.appendChild(document.createTextNode(rules));
    style.setAttribute(marker, "");
  }
}
