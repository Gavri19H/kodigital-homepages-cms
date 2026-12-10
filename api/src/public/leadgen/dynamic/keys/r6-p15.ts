import type { KeyDef } from "./index";
import { AB_KIND_KEY } from "../r6-p15/board-ab-model";
import { CHECK_PREFERENCE_KEY } from "../r6-p15/check-preference-key";

export const KEYS_R6_P15: readonly KeyDef[] = [
  CHECK_PREFERENCE_KEY,
  {
    id: "KR6-P15-05", record: "theme", path: "dyn.button_defaults.radius", type: "sm | md | lg | xl | full",
    owner: "8b", status: "new", backs: ["part-defaults/buttons/corners"],
  },
  AB_KIND_KEY,
  {
    id: "KR6-P15-07", record: "theme", path: "dyn.answer_messages.seconds", type: "integer 2–10 (seconds)",
    owner: "8b", status: "new", backs: ["part-defaults/short-messages/stays-for"],
  },
];
