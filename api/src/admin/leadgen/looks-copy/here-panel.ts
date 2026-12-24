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
  function mark(): void {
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
