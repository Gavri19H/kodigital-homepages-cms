import { controlId, type EntrySpecPart } from "./shared";

const checklist = controlId("scr-build-path", "Checklist", "Build checklist (in the funnel editor’s top bar; reads the publish check)");
const buttons = controlId("scr-build-path", "Checklist", "Checklist buttons");

export const part: EntrySpecPart = {
  entry: "scr-build-path",
  bindings: {
    [checklist]: { kind: "widget", widget: "build-checklist", covers: [checklist, buttons], owns: [] },
    [controlId("scr-build-path", "Steps", "The order")]: {
      kind: "readonly", source: "computed", owner: "section", describe: "Build path steps",
    },
  },
  pendingReasons: {},
};
