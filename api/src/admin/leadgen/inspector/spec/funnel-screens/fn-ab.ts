import { collector, screen } from "./shared";

export const entry = "fn-ab";
const ab = screen(entry);
const { bindings, pendingReasons, bind, defer } = collector();

bind({
  kind: "widget", widget: "funnel-ab", config: { selector: '[data-panel="ab"]' }, owns: [],
  covers: [
    ...ab("Split", "Share per version", "Save split"),
    ...ab("Test", "Create test", "Status"),
    ...ab("Who gets what", "Sample visit ID", "Show the version", "Result"),
  ],
});
defer(ab("Test", "Test"),
  "NEEDS: a stored discriminator for a screens, theme or page-frame test (quotes-handlers.ts:8765)");
defer(ab("Test", "Version B uses theme"),
  "NEEDS: theme fork picker in the A/B panel (currently in the theme editor, quotes-tabs/themes.ts:441)");
defer(ab("Test", "Version B uses page frame"),
  "NEEDS: page-frame fork picker in the A/B panel (currently in the template editor, quotes-tabs/templates.ts:1198)");
// The Flow tab form keeps its A/B version names with the rest of the Flow record and saves them with
// its own "Save flow settings" (dynamic/l12/flow-tab.ts:179, :483). The block moves whole, Save included.
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:flow", owns: [],
  config: { selector: "[data-l12-flow]" },
  covers: ab("Names", "Version names in reports"),
});

export { bindings, pendingReasons };
