import type { KeyDef } from "../keys";

export const AB_KIND_KEY: KeyDef = {
  id: "KR6-P15-06", record: "quote-area:ab_editor", path: "kinds",
  type: "map of experiment public ID to screens | theme | frame (funnel public ID before the first test)",
  owner: "10", status: "new", backs: ["fn-ab/test/test"],
};

export const AB_KINDS = { screens: "Screens or sections", theme: "The theme", frame: "The page frame" } as const;
export type AbKind = keyof typeof AB_KINDS;
