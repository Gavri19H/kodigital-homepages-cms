import type { KeyDef } from "./index";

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
];
