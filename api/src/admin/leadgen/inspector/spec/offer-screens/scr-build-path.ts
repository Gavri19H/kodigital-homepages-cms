import { controlId, type EntrySpecPart } from "./shared";

const checklist = controlId("scr-build-path", "Checklist", "Build checklist (in the funnel editor’s top bar; reads the publish check)");
const buttons = controlId("scr-build-path", "Checklist", "Checklist buttons");

export const part: EntrySpecPart = {
  entry: "scr-build-path",
  bindings: {
    [checklist]: { kind: "widget", widget: "build-checklist", covers: [checklist, buttons], owns: [] },
  },
  pendingReasons: {
    // The live checklist supplies statuses and destinations. The separate Steps
    // table also needs the catalogue's location, click budget and completion text.
    [controlId("scr-build-path", "Steps", "The order")]:
      "NEEDS: read-only Steps table showing the five scr-build-path catalogue columns",
  },
};
