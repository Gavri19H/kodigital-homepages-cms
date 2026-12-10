import type { KeyDef } from "./index";

// Storage keys added by full-editor slice M08: ids "KR6-M08-NN" (01, 02, …), owner = the spec lane that binds them.
export const KEYS_R6_M08: readonly KeyDef[] = [
  {
    id: "KR6-M08-01",
    record: "section",
    path: "finish_then",
    type: "object { part: question_id, then: next / unlock / screen / popup, screen?: section id, popup?: section id }"
      + " (absent = nothing beyond the section's continue timing)",
    owner: "4",
    status: "new",
    backs: [
      "part-highlight/action/when-it-finishes",
      "part-loading-steps/action/when-it-finishes",
      "part-ring-loader/action/when-it-finishes",
      "part-line-chart/action/when-it-finishes",
      "part-bars-chart/action/when-it-finishes",
      "part-cycle/action/when-it-finishes",
      "part-scale/action/when-it-finishes",
      "part-plan-stages/action/when-it-finishes",
      "part-story/action/when-it-finishes",
    ],
  },
];
