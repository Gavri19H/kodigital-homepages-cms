export const DYN_THEME_GROUP_KEYS = ["motion", "popups", "visuals", "checkout", "card_look"] as const;
export type DynThemeGroupKey = (typeof DYN_THEME_GROUP_KEYS)[number];

export const EMPTY_THEME_GROUP_DEFAULTS = {
  motion: {},
  popups: {},
  visuals: {},
  checkout: {},
  card_look: {},
} satisfies Record<DynThemeGroupKey, Record<string, never>>;
