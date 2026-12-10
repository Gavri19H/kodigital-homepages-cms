// Leaf module: NO imports. Widget ids of full-editor slice P09, in registration order (widgets/ids.ts appends them).
// Reserved names: "r6-p09", "r6-p09-2", "r6-p09-3". Add an id here in the same commit that registers it in ./p09.ts.
/** The pop-up section's content, buttons, after-answer screen, events and raw data (owner: the section). */
export const P09_SECTION_WIDGET = "r6-p09";
/** The pop-up's rule in its funnel's pop-up rules (owner: POPUP_RULE_OWNER). */
export const P09_RULE_WIDGET = "r6-p09-2";
/** The pop-up's look: height, fine-tune, saved looks, look for the whole funnel (owner: the section). */
export const P09_LOOK_WIDGET = "r6-p09-3";
/** Record of the rule whose popup is the open section: { rule, quote, funnel, screens, ... } (widgets/r6/p09.ts). */
export const POPUP_RULE_OWNER = "quote-area:popup-rule";

export const IDS: readonly string[] = [P09_SECTION_WIDGET, P09_RULE_WIDGET, P09_LOOK_WIDGET];
