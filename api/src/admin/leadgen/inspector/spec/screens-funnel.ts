import { CATALOGUE } from "../catalogue.generated";
import type { Binding, CatalogueControl, ControlId, ScalarBinding, SpecFile, WidgetBinding } from "../types";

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
  function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(c => c.t === "group" ? leaves(c.items ?? []) : c.t === "note" ? [] : [c]);
  }
  const rows = leaves(entry.controls);
  return (tab: string, ...labels: string[]): ControlId[] => {
    const controls = rows.filter(c => c.tab === tab);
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
const popups = screen("fn-popups");
const values = screen("fn-values");
const visits = screen("fn-visits");
const publish = screen("fn-publish");
const analytics = screen("fn-analytics");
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
    ...picker("Format", "Show it as", "Round to", "Unit", "Letters", "If there is no answer, show"),
    ...picker("Preview", "Sample visitor", "Shows"),
  ],
});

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
// The Flow tab form keeps its A/B version names with the rest of the Flow record and saves them with
// its own "Save flow settings" (dynamic/l12/flow-tab.ts:179, :483). The block moves whole, Save included.
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:flow", owns: [],
  config: { selector: "[data-l12-flow]" },
  covers: ab("Names", "Version names in reports"),
});

// The Pop-ups tab keeps its rule picker, typed answer choices, screen IDs and Save together.
// Part-opened pop-ups are the computed, read-only rows of this same table (popups-tab-script.ts:344).
// The same panel carries the shared condition editor (#lg-l7-cond, popups-tab.ts:55) behind each rule's
// Set… for trigger.condition (popups-tab-script.ts:211 triggerEditor) and for show_when (:274 showWhen).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:popups", owns: [],
  config: { selector: "[data-l7-quote]" },
  covers: [
    ...popups("Opens", "Pop-ups in this funnel", "Pop-up"),
    ...popups("When", "Opens when", "Timer", "Seconds on the screen", "Question (for “after an answer”)", "Answer value",
      "Condition (for “a condition is true”)", "Only when"),
    ...popups("Where and how often", "On screens", "How often", "+ Add a pop-up rule"),
  ],
});
// Older overlap choices stay visible as Custom (kept) until the operator picks one of these.
export const popupOverlapBinding: ScalarBinding = {
  kind: "scalar", owner: "quote-area:popups", key: "K7b-25", path: "rules.$row.if_another_open",
  valueMap: [
    { option: "Wait, then open", stored: "wait_then_open" },
    { option: "Skip this time", stored: "skip_time" },
  ],
};
bindings[popups("Where and how often", "If another pop-up is open")[0]!] = popupOverlapBinding;

// The Variables editor holds the selected calculation/timer and its revision until Save.
// readTree wraps/unwraps the selected expression for Round to (dynamic/l1/variables-tab.ts:449–473).
// applyTimer combines both inputs into the one stored duration (:557–572).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:variables", owns: [],
  config: { selector: "[data-l1-vars]" },
  covers: [
    ...values("Calculation", "Name", "If", "Then", "Else", "Round to", "Unit follows the question",
      "Example with the sample visitor", "Save calculation"),
    ...values("Timer", "Name", "Timer starts", "Minutes", "Seconds", "Save timer"),
    ...values("Samples", "Sample answers"),
    ...values("Save", "Save values"),
  ],
});
defer(values("Calculation", "Calculations and timers"),
  "NEEDS: Duplicate for a selected calculation or timer (variables-tab.ts:288 provides Edit and Remove)");
defer(values("Calculation", "Kind", "From", "Answer → words shown", "When empty"),
  "NEEDS: K5b-39 calculation editor for answer_words and points_total, including their picked inputs and lookup maps");
defer(values("Timer", "At zero, also"),
  "NEEDS: K5b-36 timer outcome picker that sets or clears at_zero_screen together with at_zero");
bindings[values("Timer", "At zero, set where it lives today (read-only here)")[0]!] = {
  kind: "readonly", owner: "quote-area:variables", source: "computed", describe: "Timer uses in pop-ups and price lists",
  href: "#tab=dyn-popups",
};

function flowScalar(tab: string, label: string, path: string,
  options: Pick<ScalarBinding, "presence" | "number" | "valueMap">) {
  bindings[visits(tab, label)[0]!] = { kind: "scalar", owner: "quote-area:flow", path, key: "existing:" + path, ...options };
}

// flow-tab.ts:150–167 and :517. Switching on an absent setting uses the form's own initial value.
// Presence preserves a saved day count or click-ID list when the switch is already on.
flowScalar("Progress", "Remember progress", "remember", { presence: { on: { days: 30 } } });
flowScalar("Progress", "Keep progress for", "remember.days", { number: { min: 1, max: 365, step: 1 } });
flowScalar("Links to a screen", "Who can open it", "links.$row.who", { valueMap: [
  { option: "Returning visitors", stored: "returning" }, { option: "Anyone", stored: "anyone" },
] });
flowScalar("From the link", "Keep ad details for 90 days", "ads", { presence: { on: {} } });
flowScalar("From the link", "Apply codes from the link (promo, coupon, ref)", "codes", { presence: { on: true } });

// Link rows (screen picker, + Add a link, Remove) and link answers (typed-question picker) are the Flow
// tab's own form; the whole block moves with its "Save flow settings" (flow-tab.ts:92, :396, :483).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:flow", owns: [],
  config: { selector: "[data-l12-flow]" },
  covers: [...visits("Links to a screen", "Screen", "+ Add a link"), ...visits("From the link", "Answers from the link")],
});
defer(visits("Links to a screen", "Link per active site"),
  "NEEDS: Flow link-row widget that shows and copies the selected screen’s URL for each active site (flow-tab.ts:74)");
defer(visits("From the link", "Extra click ID names"),
  "NEEDS: Flow comma-separated text editor for ads.extra_click_ids while ad tracking is enabled (flow-tab.ts:162)");

function publishRow(tab: string, label: string, use: string) {
  bind({ kind: "widget", widget: "publish", config: { use }, owns: [], covers: publish(tab, label) });
}
publishRow("Sites", "insurissimo.com", "sites");
publishRow("Sites", "Address", "address");
publishRow("Sites", "Visitors open", "visitors");
publishRow("Sites", "Save", "actions");
publishRow("Per site", "Analytics ID for this funnel on this site", "analytics");
publishRow("Per site", "Branding read from the site", "branding");
publishRow("Per site", "Open site settings ›", "site-settings");
publishRow("Live funnel", "Then", "then");
publishRow("Status", "Check", "check");
publishRow("Status", "Funnel status", "status");
bindings[analytics("Views", "Open")[0]!] = { kind: "link", to: "#tab=analytics" };
bindings[analytics("Views", "Period")[0]!] = { kind: "link", to: "/admin/leadgen/quotes?range=30d" };
bindings[analytics("Views", "Also")[0]!] = { kind: "link", to: "/admin/reporting" };

export const spec: SpecFile = {
  lane: "10",
  entries,
  bindings,
  pending: Object.keys(pendingReasons),
  pendingReasons,
};
