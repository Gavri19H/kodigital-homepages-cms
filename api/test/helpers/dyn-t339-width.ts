// T339.1. Both Title rows address the same Width. Exercise the bound and independent titles.
export const widths = [
  ["1", "U082", "choice"], ["2", "U132", "dropdown"], ["3", "ST-069", "headline"],
  ["4", "U220", "headline"], ["5", "U251", "multi-select"], ["6", "U277", "number"],
  ["7", "U315", "picture"], ["8", "U284", "picture-answers"], ["9", "U375", "slider"],
].map(([n, row, part]) => ({
  name: `T339.1-${n} P03:${row} ${part}`, entry: "part-" + part, id: "part-" + part + "/style/width",
  independent: n === "4", picture: part === "picture",
}));
export type WidthCase = typeof widths[number];
export const preset = { Small: "s", Medium: "m", Large: "l", Full: "full" } as const;
export const pixels = { Small: 300, Medium: 384, Large: 480 };
export const photoPixels = { Small: 64, Medium: 160, Large: 300 };
export const custom = "Custom (drag the edge)", edge = "Edge to edge";
export function prepare(c: WidthCase, part: any) {
  if (c.independent) {
    delete part.bind;
    part.props = { ...part.props, text: "An independent title" };
  }
  // Keep Height as a sibling and give Row width the full slot. A parked column sizing
  // mode or individual card widths would measure a different setting.
  part.layout = { width: "full" };
  part.design_overrides = { size: { height: "large" } };
  if (part.props) delete part.props.dyn;
}
