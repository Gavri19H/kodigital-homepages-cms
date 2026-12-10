import type { KeyDef } from "./index";
import type { DynOptionGroupDef } from "../registry";

export const OUTLINE_NAME_MAX_LENGTH = 80;

export const outlineNameOption: DynOptionGroupDef = {
  lane: "f",
  key: "name",
  forTypes: "*",
  validate(value) {
    return typeof value === "string" && value.length > 0 && value.length <= OUTLINE_NAME_MAX_LENGTH && value === value.trim()
      ? []
      : [{ path: "", code: "invalid_outline_name", message: "Use a trimmed outline name of 1 to 80 characters, or clear it." }];
  },
  project: () => undefined,
  packs: [],
};

// Lane 2 keys. No drawn start: the toggle is drawn off and absent already means shown,
// so a new part never stores the key until the author turns it on (L2-41).
export const KEYS_2: readonly KeyDef[] = [
  {
    id: "K2-01",
    record: "part",
    path: "props.dyn.hidden",
    type: "boolean (absent = shown)",
    owner: "2",
    status: "new",
    backs: ["fn-outline/part/hidden-on-this-screen-its-text-is-kept"],
  },
  {
    id: "K2-02",
    record: "part",
    path: "props.dyn.name",
    type: "trimmed string, 1–80 characters (absent = default outline name)",
    owner: "2",
    status: "new",
    backs: ["fn-outline/part/name-in-the-outline"],
  },
];
