import type { KeyDef } from "./index";

export const KEYS_9B: readonly KeyDef[] = [
  {
    id: "K9b-02",
    record: "quote-area:connectors",
    path: "plan[].cells[].rules.popups",
    type: "string[] (pop-up section public ids; absent = any pop-up)",
    owner: "9b",
    status: "new",
    backs: ["scr-event-plan/cell/only-for-these-pop-ups"],
  },
];
