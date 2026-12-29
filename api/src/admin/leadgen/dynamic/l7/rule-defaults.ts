// Only newly authored rules get these defaults. Leave stored omissions alone.
export const NEW_RULE_DEFAULTS = { once: "screen_visit", if_another_open: "wait_then_open" } as const;
export const NEW_RULE_OPTIONS = JSON.stringify(NEW_RULE_DEFAULTS).slice(1, -1);
