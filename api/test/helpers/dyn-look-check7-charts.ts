import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { defaultVisualProps, type VisualProps } from "../../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";

// The new line and scale tiles leave their inputs blank. Fill them for the drawing check.
function keepDefaults(): void {}

export const parts: Readonly<Record<string, (node: Record<string, unknown>) => void>> = {
  "part-ring-loader": node => {
    // The client only creates the ring's count when the fill shows a value.
    (node.props as VisualProps).fill.show = "number";
  },
  "part-line-chart": node => {
    const { start, end } = defaultVisualProps("line");
    Object.assign(node.props as VisualProps, { start, end });
  },
  "part-bars-chart": keepDefaults,
  "part-cycle": keepDefaults,
  "part-scale": node => { (node.props as VisualProps).start = defaultVisualProps("scale").start; },
};

// The catalogue keeps its Studio defaults. On the chart_drawing screen the two
// tiles share a baseline distinct from either count sample. Leave gap and radius
// at the Visual defaults so a part override cannot mask the theme's lengths.
export function chartDrawing(barNode: Record<string, unknown>, scaleNode: Record<string, unknown>): void {
  const bars = barNode.props as VisualProps, scale = scaleNode.props as VisualProps;
  bars.fill.seconds = scale.fill.seconds = 0.2;
  bars.bars!.items.push({ label: "Second", value: { num: 75 } }, { label: "Third", value: { num: 100 } });
  Object.assign(bars.bars!, { look: "segments", segments: { count: 4 } });
  Object.assign(scale.scale!, { track: "blocks", blocks: { count: 4 } });
}

export const DYN_PATH = "/lg/runtime/dyn/";
const scripts = new Map(Object.values(LG_DYN_PACKS).map(pack => [DYN_PATH + pack.file, pack.js]));
scripts.set(DYN_PATH + LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);

export function runtimeScript(pathname: string): string | undefined {
  return scripts.get(pathname);
}
