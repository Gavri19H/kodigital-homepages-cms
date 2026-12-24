// What stands open in a Fold-out: the visitor's page folds a child only when it holds a title and something under it
// (l3/client/collapsible.ts). Embedded in the Studio script (embedFn), so it uses nothing outside itself.
export function looseFoldParts(fold: any): any[] {
  var titles = ["TextBlock", "QuestionHeadline", "Subheadline"];
  var children: any[] = fold.children || [];
  function isTitle(node: any): boolean { return titles.indexOf(node.type) !== -1; }
  function holdsTitle(node: any): boolean { return isTitle(node) || (node.children || []).some(holdsTitle); }
  function folds(item: any): boolean {
    var parts = item.children || [];
    while (parts.length === 1) parts = parts[0].children || [];
    return parts.some(holdsTitle);
  }
  // The first thing put into an empty Fold-out is its title: the text comes next.
  if (children.length === 1 && isTitle(children[0])) return [];
  // A title and its text straight in the Fold-out fold as one item.
  if (children.length > 1 && children.some(isTitle) && !children.some(function (child) { return (child.children || []).some(holdsTitle); })) return [];
  return children.filter(function (child) {
    // An empty group draws nothing yet.
    return !folds(child) && !(Array.isArray(child.children) && !child.children.length) && !(child.type === "Stack" && !child.children);
  });
}
