import { CATALOGUE } from "../catalogue.generated";
import type { ActionBinding, Binding, ControlId, ReadOnlyBinding, SpecFile } from "../types";

const entries = ["screen-settings", "section-settings", "fn-outline", "fn-add-part", "fn-library", "fn-preview"] as const;

// Button rows without a label are identified by their first button, within their catalogue tab.
function tab(entryId: typeof entries[number], tabName: string) {
  const fields = CATALOGUE.find(entry => entry.id === entryId)!.controls.filter(control =>
    control.tab === tabName && control.t !== "group" && control.t !== "note");
  return (caption: string): ControlId => {
    const matches = fields.filter(control => (control.label || control.options?.[0]?.label) === caption);
    if (matches.length !== 1) throw new Error(`Expected one catalogue control at ${entryId} › ${tabName} › ${caption}`);
    return matches[0]!.id;
  };
}

const look = tab("screen-settings", "Look");
const flow = tab("screen-settings", "Flow");
const timing = tab("section-settings", "Order and timing");
const colours = tab("section-settings", "Colours");
const showWhen = tab("section-settings", "Show when");
const part = tab("fn-outline", "Part");
const screen = tab("fn-outline", "Screen");
const section = tab("fn-outline", "Section");
const keys = tab("fn-outline", "Keys");
const kept = tab("fn-outline", "Kept parts");
const search = tab("fn-add-part", "Search");
const recent = tab("fn-add-part", "Recent");
const library = tab("fn-add-part", "From the library");
const placement = tab("fn-add-part", "Where it goes");
const find = tab("fn-library", "Find");
const row = tab("fn-library", "Row");
const copy = tab("fn-library", "Copy into a funnel");
const create = tab("fn-library", "New section");
const preview = tab("fn-preview", "Preview");
const play = tab("fn-preview", "Play");
const testTools = tab("fn-preview", "Test tools");

function studio(command: string): ActionBinding {
  return { kind: "action", action: "studio:" + command };
}

function computed(describe: string): ReadOnlyBinding {
  return { kind: "readonly", source: "computed", describe };
}

const whenToMove = timing("When to move on");
const newSection = "/admin/leadgen/sections/new";

const bindings: Record<ControlId, Binding> = {
  [look("Show as")]: {
    kind: "scalar", owner: "section", path: "display_mode", key: "existing:display_mode (sections-handlers.ts:855)",
    absentOption: "A screen", valueMap: [{ option: "A pop-up", stored: "popup" }],
  },

  [timing("Parts, in order (drag here or in the outline)")]: studio("outline:arrange"),
  // The existing section timing editor switches the whole discriminated object and uses
  // Studio's guarded writer for last-answer auto-advance (dynamic/l4/timing-inspector.ts:123).
  [whenToMove]: {
    kind: "widget", widget: "dyn-group", owner: "section", config: { groupKey: "continue_timing" },
    owns: ["continue_timing", "continue_mode"], covers: [whenToMove],
  },
  // Section dyn.reveal (K7b-31): one widget writes the whole object so "All at once" removes it,
  // never leaving a gap without "one_by_one" (l5 validateSectionReveal).
  [timing("Parts appear")]: {
    kind: "widget", widget: "section-reveal", owner: "section",
    owns: ["dyn.reveal"], covers: [timing("Parts appear"), timing("Gap between parts")],
  },
  [timing("Screen timeline (read-only)")]: computed("studio:outline:screen-timeline"),

  [part("Arrange")]: studio("outline:arrange"),
  [part("Group as")]: studio("outline:group-as"),
  [part("History")]: studio("outline:history"),
  [part("Next part goes")]: studio("outline:next-part-goes"),
  [part("Hidden on this screen (its text is kept)")]: {
    kind: "scalar", owner: "part", path: "props.dyn.hidden", key: "K2-01",
  },
  [screen("Screen")]: studio("outline:screen"),
  [section("Used in (same usage data as today’s \"Used in N quotes\")")]: {
    kind: "readonly", source: "usage", describe: "usage", owner: "section", // GET /sections/:id/usage (router.ts:320)
  },
  [section("Save")]: studio("outline:save"),
  [keys("Keyboard")]: computed("studio:outline:keyboard"),
  [kept("Read-only types")]: computed("studio:outline:read-only-types"),
  [kept("Show its stored settings")]: { kind: "action", action: "raw-view" },

  [search("Search parts")]: studio("add-part:search"),
  [search("Found")]: computed("studio:add-part:found"),
  [search("Groups open")]: studio("add-part:groups-open"),
  [recent("Recent parts (this editor)")]: computed("studio:add-part:recent"),
  [library("Search sections")]: studio("library-box:search"),
  [library("Vertical")]: studio("library-box:vertical"),
  [library("Sections")]: computed("studio:library-box:sections"),
  [library("Pop-up sections (their own group)")]: computed("studio:library-box:popups"),
  [library("Add it as")]: studio("library-box:add-it-as"),
  [placement("New part lands")]: studio("add-part:placement"),
  [placement("Starters that add several parts")]: computed("studio:add-part:starters"),

  [find("Search")]: studio("sections-list:search"),
  [find("Activity")]: studio("sections-list:filter-activity"),
  [find("Vertical")]: studio("sections-list:filter-vertical"),
  [find("Status")]: studio("sections-list:status"),
  [find("Numbers for")]: studio("sections-list:period"),
  [find("From – to (Custom dates, UTC)")]: studio("sections-list:custom-dates"),
  [find("‹ Previous period")]: studio("sections-list:change-period"),
  [find("Used")]: studio("sections-list:used"),
  [find("Kind")]: studio("sections-list:kind"),
  [row("Actions")]: studio("sections-list:row-actions"),
  [row("Usage · Business start date")]: { kind: "readonly", source: "usage", describe: "studio:sections-list:usage" },
  [copy("Funnel")]: studio("sections-list:copy-funnel"),
  [copy("Put it")]: studio("sections-list:copy-position"),
  [copy("Add it as")]: studio("sections-list:copy-mode"),
  [create("Section name")]: { kind: "link", to: newSection + "#lg-section-name" },
  [create("Activity")]: { kind: "link", to: newSection + "#lg-section-activity" },
  [create("+ New activity")]: studio("sections-list:new-activity"),
  [create("Vertical")]: { kind: "link", to: newSection + "#lg-section-vertical" },
  [create("+ New vertical")]: studio("sections-list:new-vertical"),

  [preview("Preview in")]: studio("preview:theme"),
  [preview("Device")]: studio("preview:device"),
  [preview("Site branding")]: studio("preview:site-branding"),
  [preview("Funnel version")]: studio("preview:funnel-version"),
  [preview("Show the page frame (header, footer)")]: studio("preview:page-frame"),
  [preview("Refresh")]: studio("preview:refresh-or-open"),
  [play("▶ Play this screen")]: studio("play:playback"),
  [play("Jump to screen")]: studio("play:jump-to-screen"),
  [play("Answers while playing")]: studio("play:answers-mode"),
  [testTools("Show the part as")]: studio("preview:part-state"),
  [testTools("Sample answers")]: studio("play:sample-answers"),
  [testTools("Apply sample answers")]: studio("play:apply-sample-answers"),
  [testTools("Show where each answer goes (offer links)")]: studio("preview:offer-links"),
  [testTools("Events that would fire")]: computed("studio:play:events"),
  [testTools("Clear the list")]: studio("play:clear-events"),
};

function flowScreen(id: ControlId, field: string, ...covered: ControlId[]) {
  bindings[id] = {
    kind: "widget", widget: "flow-screen", owner: "quote-area:flow",
    covers: [id, ...covered], owns: ["screens"], config: { field },
  };
}

function progressSteps(id: ControlId, field: string) {
  bindings[id] = {
    kind: "widget", widget: "progress-steps", owner: "quote-area:progress",
    covers: [id], owns: ["sections.segments", "counter.hide_on", "sections.hide_on"], config: { field },
  };
}

flowScreen(look("Header"), "header");
flowScreen(look("Logo"), "logo");
flowScreen(look("Background"), "background");
flowScreen(look('Keep on top while scrolling (this screen overrides the funnel’s "Stays on top")'), "keep_on_top");
flowScreen(flow("Back"), "back", flow("Chosen screen"));
flowScreen(flow("Name in reports"), "report_name");
flowScreen(flow("Address name"), "address");
flowScreen(flow("The quiz ends after this screen"), "quiz_end");
// Both panels edit the same flow.screens[].show_when, keyed by section public ID.
flowScreen(flow("Show this screen only when"), "show_when");
flowScreen(showWhen("Show this section when"), "show_when");
progressSteps(look("Count this screen in the progress (same as this screen being in a progress step)"), "in_steps");
progressSteps(look("Counter"), "counter_hidden");
progressSteps(look("Progress"), "progress_hidden");

const sectionFields = "NEEDS: L1-41";
const pendingReasons: Record<ControlId, string> = {
  [part("Name in the outline")]: "NEEDS: L2-12 part-name field",
  // Rule 4 probes these leaves without the required timer/visual mode. The legacy group
  // reads its own inputs, so merely claiming the neighbouring rows in covers loses edits.
  [timing("Move on after")]: sectionFields,
  [timing("Button fills while it waits; a tap skips the wait")]: sectionFields,
  [timing("When the visual finishes")]: sectionFields,
  [colours("Section colours")]: sectionFields,
  [colours("Answers per row on this section")]: sectionFields,
  [colours("Gap between answers on this section")]: sectionFields,
  // Flow's screen name comes from section_name (dynamic/l12/flow-routes.ts:38).
  [screen("Screen name")]: sectionFields,
  [section("Section name")]: sectionFields,
  [section("Activity")]: sectionFields,
  [section("Vertical")]: sectionFields,
};

export const spec: SpecFile = {
  lane: "2", entries, bindings, pending: Object.keys(pendingReasons), pendingReasons,
};
