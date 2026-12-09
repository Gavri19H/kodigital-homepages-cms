import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile, WidgetBinding } from "../types";

const entries = [
  "fn-ab",
  "fn-analytics",
  "fn-board",
  "fn-popups",
  "fn-publish",
  "fn-routing",
  "fn-values",
  "fn-values-picker",
  "fn-visits",
] as const;

// For an unlabelled button row, its first button identifies the row in this tab.
function screen(entryId: string) {
  const entry = CATALOGUE.find(item => item.id === entryId)!;
  return (tab: string, ...labels: string[]): ControlId[] => {
    const controls = entry.controls.filter(c => c.tab === tab && c.t !== "note" && c.t !== "group");
    if (!labels.length) return controls.map(c => c.id);
    return labels.map(label => {
      const control = controls.find(c => (c.label || c.options?.[0]?.label) === label);
      if (!control) throw new Error(`Missing catalogue control at ${entryId} › ${tab} › ${label}`);
      return control.id;
    });
  };
}

const picker = screen("fn-values-picker");
const board = screen("fn-board");
const routing = screen("fn-routing");
const ab = screen("fn-ab");
const bindings: Record<ControlId, Binding> = {};
const pendingReasons: Record<ControlId, string> = {};

function bind(widget: WidgetBinding) {
  bindings[widget.covers[0]!] = widget;
}

function defer(ids: readonly ControlId[], reason: string) {
  for (const id of ids) pendingReasons[id] = reason;
}

bind({
  kind: "widget", widget: "values", owns: ["props.dyn.vars"],
  covers: [
    ...picker("Insert", "Values from answers", "Search values", "Answers (only from screens before this one)",
      "Calculations", "Timers", "Ready-made", "Clear value"),
    ...picker("Format", "Show it as", "Unit", "Letters"),
    ...picker("Preview", "Sample visitor", "Shows"),
  ],
});
defer(picker("Format", "Round to", "If there is no answer, show"),
  "NEEDS: L10-43 (per-span Round to and no-answer text in the values editor; today one format select, studio-vars.ts:443)");

// These blocks already save through the quote editor's routes. They own no inspector paths.
bind({
  kind: "widget", widget: "funnel-board", config: { selector: '[data-panel="builder"]' }, owns: [],
  covers: [
    ...board("Funnel", "Funnel name", "Default funnel (for visitors no rule sends elsewhere)", "Arrange", "Look"),
    ...board("Pages and places", "Page", "Section in a page", "This place on the page shows",
      "A/B split for this place", "By rule for this place"),
    ...board("Shared first page", "Use a shared first page for every funnel", "Sections on the shared page", "+ Section"),
  ],
});
bind({
  kind: "widget", widget: "funnel-board", config: { selector: "[data-funnel-settings]" }, owns: [],
  covers: board("Funnel settings", "Auction", "Facebook pixel ID", "Opening lander", "Lander headline",
    "Lander subheadline", "Base visual design"),
});
defer(board("Funnel", "Open in the editor"),
  "NEEDS: Open in the editor alongside the board's Preview and A/B actions (quotes-tabs/funnel.ts:506)");
defer(board("Funnel settings", "Lander picture"),
  "NEEDS: Upload, Library and Create with AI for the lander picture (the dialog edits its URL, quotes-tabs/funnel.ts:612)");
defer(board("Name and activity", "Name", "Activity"),
  "NEEDS: quote header rename and activity editors in the inspector (outside the builder panel, ui-quotes.ts:804)");
defer(board("Name and activity", "Verticals"),
  "NEEDS: editable quote verticals (the header displays chips, ui-quotes.ts:793)");
defer(board("Name and activity", "Reference ID"),
  "NEEDS: the current quote's read-only public ID in the inspector (shown outside the builder in Advanced, ui-quotes.ts:824)");

bind({
  kind: "widget", widget: "funnel-routing", config: { selector: "[data-rules-rail]" }, owns: [],
  covers: [
    ...routing("Rule", "Routing rules", "Rule name", "Checked at", "Priority", "Match", "Conditions", "Rule is on", "Save rule"),
    ...routing("Then", "Send to funnel", "Funnel", "Traffic tag", "Tag", "Facebook value multiplier",
      "Multiply the Facebook value by", "Redirect a share of visitors", "Share", "Redirect to",
      "Present only this offer", "Offer to present"),
  ],
});
defer(routing("Redirect and eligibility"),
  "NEEDS: link that follows the funnel's selected auction (LinkBinding is a static URL, render.ts:295; today's dialog link funnel.ts:596)");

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
defer(ab("Names", "Version names in reports"),
  "NEEDS: version-name widget that preserves quote-area:flow.ab_names rows by variant (dynamic/l12/flow-tab.ts:550)");

defer(allControlsOf(["fn-popups", "fn-values", "fn-visits", "fn-publish", "fn-analytics"]),
  "NEEDS: L10-25 (lanes/EXEC/lanes/prompts/L10-25.txt:2)");

export const spec: SpecFile = {
  lane: "10",
  entries,
  bindings,
  pending: Object.keys(pendingReasons),
  pendingReasons,
};
