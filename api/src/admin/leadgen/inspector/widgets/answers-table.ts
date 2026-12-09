import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "answers-table";

const rows = "[data-inspector-choices]";
const answers = { roots: [rows, "#lg-choice-add"], populate: "renderChoiceEditor", collect: "collectChoices" };

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["choices", "props.other"],
  source: {
    kind: "legacy-dom",
    selector: rows,
    populate: answers.populate,
    collect: answers.collect,
    uses: {
      answers,
      other: { roots: ["[data-other-editor-block]"], populate: "populateOtherEditor", collect: "collectOther" },
    },
  },
});
