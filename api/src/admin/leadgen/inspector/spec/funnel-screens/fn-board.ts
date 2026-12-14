import { collector, screen } from "./shared";

export const entry = "fn-board";
const board = screen(entry);
const { bindings, pendingReasons, bind } = collector();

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
  covers: board("Funnel settings", "Auction", "Facebook pixel ID", "Opening lander", "Show lander as a pop-up on dynamic pages", "Lander headline",
    "Lander subheadline", "Base visual design"),
});
bindings[board("Funnel", "Open in the editor")[0]!] = { kind: "action", action: "p15-board-navigation" };
for (const [label, path] of [["Name", "quote_name"], ["Activity", "activity"], ["Verticals", "verticals_json"]] as const) {
  bind({ kind: "widget", widget: "r6-p15-2", owner: "quote-area:p15-board", config: { path },
    owns: [path], covers: board("Name and activity", label) });
}
bindings[board("Name and activity", "Reference ID")[0]!] = {
  kind: "readonly", owner: "quote-area:p15-board", path: "public_id", source: "computed", describe: "Funnel reference ID",
};
bind({ kind: "widget", widget: "r6-p15-2", owner: "quote-area:p15-lander", config: { path: "lander_hero_media_url" },
  owns: ["lander_hero_media_url"], covers: board("Funnel settings", "Lander picture") });

export { bindings, pendingReasons };
