// Where a new part lands when the person named no place at all: before the button that ends the screen, so a person sees it.
// Embedded in the Studio script (embedFn), so it uses nothing outside itself.
export interface EndSlot { list: any[]; index: number; levels: number }

/**
 * `list` is the screen's parts, or the parts of `box` (the group a person picked). `levels` = how many boxes deeper the
 * place may lie: a screen that is one card ends with the button inside that card. 0 = stay in this list.
 */
export function endSlot(list: any[], box: any, levels: number): EndSlot {
  var buttons = ["ContinueButton", "AutoAdvanceButton"];
  // What usually stands under the last button.
  var fine = ["LegalNote", "HelperText", "ReassuranceBadge", "SecureFormBadge", "TrustBar", "LogoStrip", "Spacer"];
  var fineText = ["helper", "legal", "reassurance", "secure_badge"];
  function props(node: any): any { return node && node.props || {}; }
  function dyn(node: any): any { return props(node).dyn || {}; }
  function has(node: any): boolean { return !!node && Array.isArray(node.children) && node.children.length > 0; }
  // "Privacy · Terms": a text that is nothing but links, or that is tapped as a whole.
  function onlyLinks(node: any): boolean {
    if (dyn(node).button_action) return true;
    var links = (dyn(node).linked_words || {}).links, left = String(props(node).text || "");
    if (!Array.isArray(links) || !links.length) return false;
    links.forEach(function (link) { if (link && link.words) left = left.split(link.words).join(""); });
    return !/[^\s.,;:|/&·•–—-]/.test(left);
  }
  function hasButton(node: any): boolean { return buttons.indexOf(node && node.type) !== -1 || (has(node) && node.children.some(hasButton)); }
  // "ends": a button, a bar pinned to the lower edge, or a group of only these. "fine": may stand under them.
  function kind(node: any): "ends" | "fine" | "content" {
    var type = node && node.type, i, one, out: "ends" | "fine" = "fine";
    if (buttons.indexOf(type) !== -1) return "ends";
    var stick = dyn(node).stick;
    if (stick && stick.to && stick.to !== "top") return "ends";
    if (fine.indexOf(type) !== -1 || (type === "TextBlock" && (fineText.indexOf(props(node).role) !== -1 || onlyLinks(node)))) return "fine";
    if (!has(node)) return "content";
    for (i = 0; i < node.children.length; i++) {
      one = kind(node.children[i]);
      if (one === "content") return one;
      if (one === "ends") out = one;
    }
    return out;
  }
  // A group that draws its parts one under the other, all of them visible.
  function plain(node: any): boolean {
    if (node.type !== "Stack" && node.type !== "CardPanel") return false;
    return props(node).direction !== "horizontal" && !dyn(node).show_as && !dyn(node).scratch;
  }
  function row(node: any): string { return node && node.layout && node.layout.row || ""; }

  if (box && !plain(box)) return { list: list, index: list.length, levels: 0 };
  var at = list.length, i = list.length - 1, one;
  while (i >= 0) {
    one = kind(list[i]);
    if (one === "content") break;
    if (one === "ends") at = i;
    i--;
  }
  if (at < list.length) {
    // Never between two parts that stand side by side.
    while (at > 0 && row(list[at]) && row(list[at - 1]) === row(list[at])) at--;
    return { list: list, index: at, levels: 0 };
  }
  var last = list[i];
  // Into the last box only when it is the screen: always shown, on a line of its own, and the only one with a button.
  // Else the part lands after the box.
  if (levels > 0 && has(last) && !last.conditional && !row(last) && !list.some(function (other) { return other !== last && hasButton(other); })) {
    var side = last.type === "Columns" || last.type === "GridContainer";
    var inner = last.children[last.children.length - 1], one_button = !last.children.some(function (other: any) { return other !== inner && hasButton(other); });
    // Beside a column's own button there is no room for a part: it lands above the columns.
    if (side && one_button && kind(inner) === "ends") return { list: list, index: i, levels: 0 };
    if (side && one_button && levels > 1 && has(inner) && !inner.conditional && plain(inner)) { last = inner; levels--; }
    if (plain(last)) {
      var deeper = endSlot(last.children, last, levels - 1);
      if (deeper.index < deeper.list.length || deeper.list !== last.children) {
        return { list: deeper.list, index: deeper.index, levels: deeper.levels + (side ? 2 : 1) };
      }
    } else if (last.type === "Stack" && props(last).direction === "horizontal" && !dyn(last).show_as && kind(inner) === "ends") {
      return { list: list, index: i, levels: 0 };
    }
  }
  return { list: list, index: list.length, levels: 0 };
}

/**
 * The place a mouse points at beside the parts: before the first part that lies lower, or after the last one. `tops` are
 * the drawn parts of the screen in their order, `middle` the height of each one's middle. null = nothing is drawn.
 */
export function placeAtHeight(tops: { ref: string; row?: string; middle: number }[], y: number): { ref: string; where: "before" | "after" } | null {
  if (!tops.length) return null;
  for (var i = 0; i < tops.length; i++) {
    if (y >= tops[i]!.middle) continue;
    // Never between two parts that stand side by side.
    while (i > 0 && tops[i]!.row && tops[i - 1]!.row === tops[i]!.row) i--;
    return { ref: tops[i]!.ref, where: "before" };
  }
  return { ref: tops[tops.length - 1]!.ref, where: "after" };
}
