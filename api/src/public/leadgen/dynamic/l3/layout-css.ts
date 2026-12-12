// The same sizing rules apply before scripts run and in the script-free canvas.
// A column can contain a placed picture, a choice list or another container.
// Its min-content width must not widen the grid or push the other column away.
const keptGroupSelector = '.lg-stack[data-mobile="keep"]';
const keptRow = ':is(#lg-funnel-root,.lg-preview) .lg-el-row[data-mobile="keep"]';
const columns = ".lg-columns[data-lg-content-columns]";
const narrow = `:is(${columns},${keptGroupSelector})`;
export const layoutFitCss =
  `${keptRow}{flex-flow:row nowrap}` +
  `${keptRow}>.lg-el{flex:1 1 0;min-width:0}` +
  `${keptRow}>.lg-el[data-el-basis]{flex:0 1 var(--lg-el-basis)}` +
  `${keptRow}>.lg-el>.lg-continue{box-sizing:border-box;min-width:0;max-width:100%;overflow-wrap:anywhere}` +
  `@media(max-width:480px){${keptRow}>.lg-el>.lg-continue{padding-inline:8px}}` +
  `${narrow}>*{min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}` +
  `${narrow} :is(.lg-image-block,.lg-image-block-img,.lg-answer-group,.lg-card-grid,[data-lg-choice])` +
    "{min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}" +
  // Keep a short figure like 72% intact while the body alongside it wraps.
  `${keptGroupSelector}>.lg-text-heading{min-width:min-content;overflow-wrap:break-word}` +
  // The container gap, not browser heading margins, separates a row from the next part.
  `${narrow}>:is(.lg-text-heading,.lg-text-body,.lg-helper):not([data-lg-part-space]){margin-block:0}`;

export function usesLayoutFit(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => node && (node.layout?.mobile === "keep" || node.type === "Columns" ||
    (node.type === "Stack" && node.props?.mobile === "keep") || usesLayoutFit(node.children)));
}
