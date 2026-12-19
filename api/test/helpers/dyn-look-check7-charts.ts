import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { VisualProps } from "../../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";

// makePart clones each Visual tile's own defaultVisualProps, including its data.
function keepDefaults(): void {}

export const parts: Readonly<Record<string, (node: Record<string, unknown>) => void>> = {
  "part-ring-loader": node => {
    // The client only creates the ring's count when the fill shows a value.
    (node.props as VisualProps).fill.show = "number";
  },
  "part-line-chart": keepDefaults,
  "part-bars-chart": keepDefaults,
  "part-cycle": keepDefaults,
  "part-scale": keepDefaults,
};

export const DYN_PATH = "/lg/runtime/dyn/";
const scripts = new Map(Object.values(LG_DYN_PACKS).map(pack => [DYN_PATH + pack.file, pack.js]));
scripts.set(DYN_PATH + LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);

export function runtimeScript(pathname: string): string | undefined {
  return scripts.get(pathname);
}
