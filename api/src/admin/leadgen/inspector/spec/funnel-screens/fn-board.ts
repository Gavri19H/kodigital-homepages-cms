import { collector, screen } from "./shared";

export const entry = "fn-board";
const board = screen(entry);
const { bindings, pendingReasons, bind, defer } = collector();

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

export { bindings, pendingReasons };
