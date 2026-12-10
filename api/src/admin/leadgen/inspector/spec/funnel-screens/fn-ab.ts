import { collector, screen } from "./shared";

export const entry = "fn-ab";
const ab = screen(entry);
const { bindings, pendingReasons, bind } = collector();

bind({
  kind: "widget", widget: "funnel-ab", config: { selector: '[data-panel="ab"]' }, owns: [],
  covers: [
    ...ab("Split", "Share per version", "Save split"),
    ...ab("Test", "Create test", "Status"),
    ...ab("Who gets what", "Sample visit ID", "Show the version", "Result"),
  ],
});
bind({ kind: "widget", widget: "r6-p15-2", owner: "quote-area:p15-test-kind", config: { path: "kind" },
  owns: ["kind"], covers: ab("Test", "Test") });
for (const [label, path] of [["Version B uses theme", "theme_id"], ["Version B uses page frame", "frame_template_id"]] as const) {
  bind({ kind: "widget", widget: "r6-p15-2", owner: "quote-area:p15-arm", config: { path },
    owns: [path], covers: ab("Test", label) });
}
// The Flow tab form keeps its A/B version names with the rest of the Flow record and saves them with
// its own "Save flow settings" (dynamic/l12/flow-tab.ts:179, :483). The block moves whole, Save included.
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:flow", owns: [],
  config: { selector: "[data-l12-flow]" },
  covers: ab("Names", "Version names in reports"),
});

export { bindings, pendingReasons };
