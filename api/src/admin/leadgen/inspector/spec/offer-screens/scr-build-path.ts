import { controlId, type EntrySpecPart } from "./shared";

const checklist = controlId("scr-build-path", "Checklist", "Build checklist (in the funnel editor’s top bar; reads the publish check)");
const buttons = controlId("scr-build-path", "Checklist", "Checklist buttons");

export const part: EntrySpecPart = {
  entry: "scr-build-path",
  bindings: {
    // FULL-FN (ruling C-27): neither reads a record, so both bind to the screen host's own record and work on the
    // funnel editor that hosts this screen (ui-quotes.ts, ?inspector=2).
    [checklist]: { kind: "widget", widget: "build-checklist", owner: "screen", covers: [checklist, buttons], owns: [] },
    [controlId("scr-build-path", "Steps", "The order")]: {
      kind: "readonly", source: "computed", owner: "screen", describe: "Build path steps",
    },
  },
  pendingReasons: {},
};
