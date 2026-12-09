import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "rules";

const showWhen = {
  roots: ["[data-rules-always-row]", "[data-rules-condition-fields]"],
  populate: "populateConditional",
  collect: "collectConditional",
};

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["conditional", "props.requiredWhen"],
  source: {
    kind: "legacy-dom",
    selector: '[data-studio-panel="rules"]',
    populate: showWhen.populate,
    collect: showWhen.collect,
    uses: {
      "show-when": showWhen,
      "required-when": {
        roots: ["[data-reqcond-wrap]"],
        populate: "populateRequiredWhen",
        collect: "collectRequiredWhen",
      },
    },
  },
});
