// Leaf module: NO imports. Widget ids of full-editor slice M08, in registration order (widgets/ids.ts appends them).
// Reserved names: "r6-m08", "r6-m08-2", "r6-m08-3". Add an id here in the same commit that registers it in ./m08.ts.
export const EVENTS_WIDGET = "r6-m08";   // Action › Events it sends: this part's Event plan events + links per funnel
export const FINISH_WIDGET = "r6-m08-2"; // Action › When it finishes: the section's finish setting seen from the part
export const IDS: readonly string[] = [EVENTS_WIDGET, FINISH_WIDGET];
