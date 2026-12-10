// INT-M19 gate fix: the Studio's screen entry ids live in this import-free leaf so
// ui-section-studio can read them at module load. screen-host.ts (which re-exports
// them) sits on an import cycle (engine -> spec/parts-offers -> rule-fields -> ui-quotes
// -> ui -> ui-sections -> ui-section-studio), so reading them through it found them
// still undefined ("STUDIO_SCREEN_ENTRIES is not iterable") whenever an inspector module
// loaded first.
export const STUDIO_SCREEN_ENTRIES = ["screen-settings", "section-settings", "existing-funnels"] as const;
