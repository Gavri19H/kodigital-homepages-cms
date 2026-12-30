// S6 "different here" panel (CONTRACT F2): the look panel shell's tabs for one part, the theme's values in grey, and a
// dot on each row the part changes; reset (null) removes the dot. It runs in the browser: it is embedded with embedFn,
// so it reads nothing outside itself (the shell's lookTabs is passed in). It stores nothing: the caller saves.

// The DOM is typed loosely on purpose: the Worker build has no DOM types, and the panel test runs a small fake one.
export function hereTabs(host: any, o: {
  role: string;
  model: unknown;
  view: { values: Record<string, unknown>; grey: Record<string, unknown>; dots: string[] };
  onChange(key: string, value: unknown): void;
  onTyping?(active: boolean): void;
  onRedraw?(): void;
  kinds?: unknown;
  rowState?(key: string, colour: boolean): unknown;
}, lookTabs: Function): void {
  var values: Record<string, unknown> = {};
  Object.keys(o.view.values || {}).forEach(function (k) { values[k] = o.view.values[k]; });

  function rows(node: any, out: any[]): any[] {
    if (node.hasAttribute && node.hasAttribute("data-look-key")) out.push(node);
    for (const child of Array.from(node.children || [])) rows(child, out);
    return out;
  }
  function dotOf(row: any): any {
    return Array.from<any>(row.children).find(c => c.hasAttribute("data-here-dot"));
  }
  const fields: any[] = [];
  function hexOf(node: any): any {
    if (node.tagName === "INPUT" && node.getAttribute("aria-label") === "Hex colour") return node;
    for (const child of Array.from<any>(node.children || [])) { const hex = hexOf(child); if (hex) return hex; }
    return null;
  }
  const whole = (text: string) => text === "" || /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(text);
  // The shell takes whole colours only. A half one goes the way of every value: the caller has it refused by name, and keeps it.
  function halfColours(row: any): void {
    const hex = hexOf(row), key = (row.getAttribute("data-look-editing") || row.getAttribute("data-look-key")).split(" ")[0]!;
    if (!hex) return;
    const kept = values[key];
    if (typeof kept === "string" && kept[0] === "#" && !whole(kept) && hex !== host.ownerDocument.activeElement) hex.value = kept;
    if (hex.halfColours) return;
    hex.halfColours = true;
    hex.addEventListener("input", function () { o.onTyping?.(true); });
    hex.addEventListener("blur", function () { o.onTyping?.(false); });
    hex.addEventListener("change", function () {
      const text = String(hex.value).trim();
      if (whole(text)) { o.onTyping?.(false); return; }
      values[key] = text;
      o.onChange(key, text);
    });
  }
  function mark(): void {
    fields.forEach(halfColours);
    fields.forEach(function (row: any) {
      var keys = (row.getAttribute("data-look-editing") || row.getAttribute("data-look-key")).split(" ");
      var dot = dotOf(row);
      if (keys.every(function (key: string) { return values[key] === undefined; })) { if (dot) row.removeChild(dot); return; }
      if (dot) return;
      dot = host.ownerDocument.createElement("span");
      dot.setAttribute("data-here-dot", "");
      dot.setAttribute("title", "Different here");
      dot.textContent = "●";
      row.insertBefore(dot, row.firstChild);
    });
  }

  lookTabs(host, {
    role: o.role, model: o.model, values: o.view.values, grey: o.view.grey, kinds: o.kinds,
    rowState: o.rowState && ((key: string, colour: boolean) => ({ here: values[key], studio: o.rowState!(key, colour) })),
    onTyping: o.onTyping,
    onRedraw: function () { mark(); o.onRedraw?.(); },
    onChange: function (key: string, value: unknown) {
      if (value === null || value === undefined) delete values[key];
      else values[key] = value;
      o.onChange(key, value === undefined ? null : value);
    },
  });
  rows(host, fields).forEach(row => {
    const desktop = Array.from<any>(row.children).find(c => c.hasAttribute("data-look-desktop"));
    desktop?.addEventListener("click", mark);
  });
  mark();
}
