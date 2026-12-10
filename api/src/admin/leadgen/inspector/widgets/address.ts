import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "address";

const boxes = "[data-address-fieldset-block]";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["props.fields", "props.maps"],
  source: {
    kind: "legacy-dom",
    selector: boxes,
    populate: "populateAddressFieldSet",
    collect: "collectAddressFields",
    uses: {
      // Row inputs and reorder buttons already call collectAddressFields (ui-section-studio.ts:16046).
      boxes: { roots: [boxes], populate: "populateAddressFieldSet", collect: "", direct: true },
      maps: {
        // Classic tab selection hides the panel itself. Move its contents together.
        roots: ['[data-studio-panel="maps"] > *'],
        populate: "populateMapsTab",
        // Studio dispatches toggle, job and fill changes with their own arguments (ui-section-studio.ts:18111–18122).
        collect: "",
        direct: true,
      },
    },
  },
});
