import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "offer-map";

const offerMap = {
  roots: ["[data-studio-inspector-mapping]", "[data-studio-open-mapping-drawer]"],
  populate: "renderInspectorMapping",
  fill: [],
  collect: "",
  direct: true,
} as const;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["answer_maps"],
  source: {
    kind: "legacy-dom",
    selector: offerMap.roots[0],
    populate: offerMap.populate,
    collect: offerMap.collect,
    uses: { [WIDGET_ID]: offerMap },
  },
});
